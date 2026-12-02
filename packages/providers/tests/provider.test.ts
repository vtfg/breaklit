import dns from "node:dns"
import https from "node:https"
import { setImmediate as nextTurn } from "node:timers/promises"
import {
  breaklit,
  RandomScenario,
  Reporter,
  type Scenario,
  type ScenarioDefinition,
  SequenceScenario,
  UnmockedProviderRequest,
} from "@breaklit/core"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { type HttpFixture, Provider } from "../src/main"

const origin = "https://api.cms.example"
const archiveOrigin = "https://archive.cms.example"
const responses = {
  success: { status: 201, json: { id: "post_test_001" } },
  "rate-limit": {
    status: 429,
    headers: { "Retry-After": "1" },
    json: { error: "rate_limited" },
  },
  "network-error": { networkError: true },
} satisfies Record<string, HttpFixture>

class CMSProvider extends Provider {
  readonly id = "internal-cms"
  readonly protectedOrigins = [origin, archiveOrigin]
  readonly operations

  constructor(
    select?: (
      catalog: Record<keyof typeof responses, Scenario>,
    ) => ScenarioDefinition,
  ) {
    super()
    this.operations = [
      this.operation(
        "createPost",
        { method: "POST", path: "/v1/posts", responses },
        select,
      ),
      this.operation("archive", {
        origin: archiveOrigin,
        method: "GET",
        path: "/v1/posts",
        query: { state: "archived" },
        responses: { success: { status: 200, json: [] } },
      }),
    ]
  }
}

beforeEach(() => {
  vi.spyOn(dns, "lookup").mockImplementation(() => {
    throw new Error("Unexpected DNS lookup.")
  })
})

describe("Provider subclasses", () => {
  it("uses real HTTP requests, existing sequences, per-operation counters, and assertions", async () => {
    const cms = new CMSProvider(
      (r) => new SequenceScenario([r["rate-limit"], r.success]),
    )
    for (let run = 0; run < 2; run += 1) {
      const report = await breaklit.run({
        providers: [cms],
        execute: async () => {
          const limited = await fetch(`${origin}/v1/posts`, { method: "POST" })
          expect(limited.status).toBe(429)
          expect(limited.headers.get("Retry-After")).toBe("1")
          expect(await limited.json()).toEqual({ error: "rate_limited" })
          await fetch(`${archiveOrigin}/v1/posts?state=archived`)
          return (await fetch(`${origin}/v1/posts`, { method: "POST" })).json()
        },
        assertions: {
          "creates a post after retrying": ({ execution, counters }) =>
            execution.status === "returned" &&
            JSON.stringify(execution.value) ===
              JSON.stringify({ id: "post_test_001" }) &&
            counters[0]?.count === 2,
        },
      })
      expect(report.status).toBe("passed")
      expect(
        report.requests.map(({ operation, number, status }) => [
          operation,
          number,
          status,
        ]),
      ).toEqual([
        ["createPost", 1, 429],
        ["archive", 1, 200],
        ["createPost", 2, 201],
      ])
      expect(report.providers).toEqual([
        { id: "internal-cms", protectedOrigins: [origin, archiveOrigin] },
      ])
      expect(report.scenarios[0]?.fixtureIds).toHaveLength(2)
      expect(report.coverage.operations[0]?.faults).toContainEqual({
        fault: "rate-limit",
        status: "exercised",
        numbers: [1],
      })
    }
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("replays seeded random selections and supports network failures", async () => {
    const cms = new CMSProvider(
      (r) =>
        new RandomScenario({
          seed: 42,
          failureRate: 0.5,
          errors: [r["network-error"]],
          success: r.success,
        }),
    )
    const results = []
    for (let run = 0; run < 2; run += 1) {
      const report = await breaklit.run({
        providers: [cms],
        execute: async () => {
          for (let attempt = 0; attempt < 8; attempt += 1) {
            await fetch(`${origin}/v1/posts`, { method: "POST" }).catch(
              () => undefined,
            )
          }
        },
        expectExecution: "returned",
      })
      expect(report.status).toBe("passed")
      expect(report.requests.every((request) => request.injected)).toBe(true)
      results.push(report.requests.map((request) => request.outcome))
    }
    expect(results[0]).toEqual(results[1])
    expect(results[0]).toContain("network-error")
    expect(results[0]).toContain("success")
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it.each([
    ["DELETE", "/v1/posts/42"],
    ["GET", "/v1/posts"],
    ["POST", "/unmodeled/private-id"],
    ["POST", "/v1/posts?secret=private-query"],
  ])(
    "fails closed for undeclared %s %s even when caught",
    async (method, path) => {
      let error: unknown
      try {
        await breaklit.run({
          providers: [new CMSProvider()],
          execute: async () => {
            await fetch(`${origin}${path}`, {
              method,
              headers: { Authorization: "private-token" },
            }).catch(() => undefined)
            return "recovered"
          },
          expectExecution: "returned",
        })
      } catch (caught) {
        error = caught
      }
      expect(error).toBeInstanceOf(UnmockedProviderRequest)
      if (!(error instanceof UnmockedProviderRequest)) throw error
      expect(error.code).toBe("UNMATCHED_REQUEST")
      expect(error.report).toMatchObject({
        status: "failed",
        execution: { status: "returned", value: "recovered" },
        blockedRequests: [
          {
            provider: "internal-cms",
            origin,
            method,
            reason: "UNMATCHED_REQUEST",
          },
        ],
      })
      const reporter = new Reporter(error.report)
      expect(reporter.exitCode).toBe(1)
      expect(reporter.text()).toContain(`Blocked: internal-cms ${method}`)
      expect(reporter.html()).toContain("UNMATCHED_REQUEST")
      for (const secret of ["private-id", "private-query", "private-token"])
        expect(reporter.json()).not.toContain(secret)
      expect(dns.lookup).not.toHaveBeenCalled()
    },
  )

  it.each([
    "",
    "?state=archived&state=archived",
    "?state=other",
    "?state=archived&extra=1",
  ])("rejects unexpected query variants: %s", async (query) => {
    await expect(
      breaklit.run({
        providers: [new CMSProvider()],
        execute: () => fetch(`${archiveOrigin}/v1/posts${query}`),
      }),
    ).rejects.toMatchObject({ code: "UNMATCHED_REQUEST" })
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("protects the whole second origin through node:https", async () => {
    await expect(
      breaklit.run({
        providers: [new CMSProvider()],
        execute: () =>
          new Promise((resolve, reject) =>
            https
              .get(`${archiveOrigin}/undeclared`, resolve)
              .on("error", reject),
          ),
      }),
    ).rejects.toMatchObject({
      code: "UNMATCHED_REQUEST",
      report: {
        blockedRequests: [{ provider: "internal-cms", origin: archiveOrigin }],
      },
    })
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("preserves exhausted-sequence errors and their failed report", async () => {
    const cms = new CMSProvider((r) => new SequenceScenario([r.success]))
    await expect(
      breaklit.run({
        providers: [cms],
        execute: async () => {
          await fetch(`${origin}/v1/posts`, { method: "POST" })
          await fetch(`${origin}/v1/posts`, { method: "POST" }).catch(
            () => undefined,
          )
        },
      }),
    ).rejects.toMatchObject({
      code: "MOCK_RESPONSE_FAILED",
      cause: { code: "SEQUENCE_EXHAUSTED", number: 2 },
      report: {
        status: "failed",
        blockedRequests: [{ reason: "MOCK_RESPONSE_FAILED" }],
      },
    })
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("blocks protected mock redirects before following their destination", async () => {
    class RedirectProvider extends Provider {
      readonly id = "redirect"
      readonly protectedOrigins = [origin]
      readonly operations = [
        this.operation(
          "create",
          {
            method: "POST",
            path: "/v1/posts",
            responses: {
              success: responses.success,
              redirect: {
                status: 307,
                headers: { Location: "https://production.example/send" },
              },
            },
          },
          (r) => r.redirect,
        ),
      ]
    }
    await expect(
      breaklit.run({
        providers: [new RedirectProvider()],
        execute: () => fetch(`${origin}/v1/posts`, { method: "POST" }),
      }),
    ).rejects.toMatchObject({
      code: "REDIRECT_BLOCKED",
      report: {
        requests: [{ status: 307 }],
        blockedRequests: [{ reason: "REDIRECT_BLOCKED" }],
      },
    })
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("preflights the actual caller transport and rejects an unobserved probe", async () => {
    const cms = new CMSProvider()
    await expect(
      cms.preflight(() => fetch(`${origin}/v1/posts`, { method: "POST" })),
    ).resolves.toEqual({
      provider: "internal-cms",
      observedRequests: 1,
      scope: "intercepted-http",
    })
    await expect(cms.preflight(async () => undefined)).rejects.toThrow(
      "transport is unverified",
    )
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("preserves fixture content-type headers without duplicating them", async () => {
    class JsonProvider extends Provider {
      readonly id = "custom-json"
      readonly protectedOrigins = [origin]
      readonly operations = [
        this.operation("create", {
          method: "POST",
          path: "/v1/posts",
          responses: {
            success: {
              status: 201,
              json: {},
              headers: { "Content-Type": "application/vnd.cms+json" },
            },
          },
        }),
      ]
    }
    await breaklit.run({
      providers: [new JsonProvider()],
      execute: async () => {
        const response = await fetch(`${origin}/v1/posts`, { method: "POST" })
        expect(response.headers.get("content-type")).toBe(
          "application/vnd.cms+json",
        )
      },
    })
  })

  it("keeps the origin guard active during failing assertions and cleans up afterwards", async () => {
    await expect(
      breaklit.run({
        providers: [new CMSProvider()],
        execute: () => fetch(`${origin}/v1/posts`, { method: "POST" }),
        assertions: {
          "attempts an undeclared operation": async () => {
            await fetch(`${archiveOrigin}/undeclared`).catch(() => undefined)
            return false
          },
        },
      }),
    ).rejects.toMatchObject({
      code: "UNMATCHED_REQUEST",
      report: { assertions: [{ status: "failed" }] },
    })
    await expect(
      new CMSProvider().preflight(() =>
        fetch(`${origin}/v1/posts`, { method: "POST" }),
      ),
    ).resolves.toMatchObject({ observedRequests: 1 })
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("snapshots fixtures at configuration time and supplies fresh response bodies", async () => {
    const json = { id: "original" }
    class SnapshotProvider extends Provider {
      readonly id = "snapshot"
      readonly protectedOrigins = [origin]
      readonly operations = [
        this.operation("create", {
          method: "POST",
          path: "/v1/posts",
          responses: { success: { status: 201, json } },
        }),
      ]
    }
    const cms = new SnapshotProvider()
    json.id = "mutated"
    await breaklit.run({
      providers: [cms],
      execute: async () => {
        for (let attempt = 0; attempt < 2; attempt += 1)
          expect(
            await (
              await fetch(`${origin}/v1/posts`, { method: "POST" })
            ).json(),
          ).toEqual({ id: "original" })
      },
    })
  })

  it("keeps protection installed after a deadline until ignored cancellation settles", async () => {
    const release = Promise.withResolvers<void>()
    const settled = Promise.withResolvers<void>()
    const run = breaklit.run({
      providers: [new CMSProvider()],
      timeoutMs: 30,
      execute: async () => {
        await release.promise
        try {
          await fetch(`${archiveOrigin}/late`).catch(() => undefined)
        } finally {
          settled.resolve()
        }
      },
    })
    try {
      const report = await run
      const snapshot = JSON.stringify(report)
      expect(report.timeout).toBeDefined()
      release.resolve()
      await settled.promise
      await nextTurn()
      expect(JSON.stringify(report)).toBe(snapshot)
      expect(dns.lookup).not.toHaveBeenCalled()
    } finally {
      release.resolve()
      await settled.promise
      await nextTurn()
    }
  })
})

describe("Provider configuration validation", () => {
  it.each([
    (r: Record<keyof typeof responses, Scenario>) => ({
      id: "typo",
      response: r.success.response,
    }),
    (r: Record<keyof typeof responses, Scenario>) =>
      new SequenceScenario([{ id: "typo", response: r.success.response }]),
    (r: Record<keyof typeof responses, Scenario>) =>
      new RandomScenario({
        errors: [{ id: "typo", response: r.success.response }],
      }),
    (r: Record<keyof typeof responses, Scenario>) =>
      new RandomScenario({
        errors: [r["rate-limit"]],
        success: { id: "typo", response: r.success.response },
      }),
  ])("rejects unknown selected response IDs before execution", (select) => {
    expect(() => new CMSProvider(select)).toThrow("Unknown response typo")
  })

  it("checks response names in TypeScript", () => {
    class InvalidProvider extends Provider {
      readonly id = "invalid"
      readonly protectedOrigins = [origin]
      readonly operations = [
        this.operation(
          "create",
          {
            method: "POST",
            path: "/posts",
            responses: { success: responses.success },
          },
          (r) => {
            // @ts-expect-error Response keys come from the operation's catalog.
            return r.typo
          },
        ),
      ]
    }
    expect(() => new InvalidProvider()).toThrow()
  })

  it("rejects overlapping provider ownership before execution", async () => {
    const execute = vi.fn(async () => undefined)
    await expect(
      breaklit.run({
        providers: [
          new CMSProvider(),
          { ...new CMSProvider(), origin, id: "other" },
        ],
        execute,
      }),
    ).rejects.toThrow("Each protected origin must belong to one provider")
    expect(execute).not.toHaveBeenCalled()
  })

  it("requires a successful fixture", () => {
    class MissingFixtureProvider extends Provider {
      readonly id = "invalid"
      readonly protectedOrigins = [origin]
      readonly operations = [
        this.operation("create", {
          method: "POST",
          path: "/posts",
          // @ts-expect-error JavaScript callers must also get a configuration error.
          responses: { "rate-limit": responses["rate-limit"] },
        }),
      ]
    }
    expect(() => new MissingFixtureProvider()).toThrow(
      "requires a successful HTTP fixture",
    )
  })

  it.each([
    { protectedOrigins: [] },
    { protectedOrigins: ["https://api.cms.example/private"] },
    { protectedOrigins: ["file:///tmp/cms"] },
    { protectedOrigins: ["https://user:password@api.cms.example"] },
    { operations: [{ ...new CMSProvider().operations[0], name: "" }] },
    {
      operations: [
        new CMSProvider().operations[0],
        new CMSProvider().operations[0],
      ],
    },
    {
      operations: [
        { ...new CMSProvider().operations[0], name: "one" },
        { ...new CMSProvider().operations[0], name: "two" },
      ],
    },
    {
      operations: [
        {
          ...new CMSProvider().operations[0],
          origin: "https://unregistered.example",
        },
      ],
    },
  ])(
    "rejects invalid origins and duplicate or ambiguous operations",
    async (overrides) => {
      const execute = vi.fn(async () => undefined)
      await expect(
        breaklit.run({
          // @ts-expect-error Deliberately pass malformed definitions from JavaScript.
          providers: [{ ...new CMSProvider(), origin, ...overrides }],
          execute,
        }),
      ).rejects.toThrow()
      expect(execute).not.toHaveBeenCalled()
    },
  )
})
