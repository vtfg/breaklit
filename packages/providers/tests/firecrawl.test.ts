import dns from "node:dns"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setImmediate as nextTurn } from "node:timers/promises"
import { breaklit, Reporter } from "@breaklit/core"
import { trace } from "@breaklit/instrumentation"
import { Firecrawl, SdkError } from "firecrawl"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { firecrawl } from "../src/firecrawl"

describe("Firecrawl scenarios", () => {
  it.each([
    ["network-error", firecrawl.scrape.networkError()],
    ["malformed-response", firecrawl.scrape.malformedResponse()],
    ["incomplete-response", firecrawl.scrape.incompleteResponse()],
  ] as const)(
    "supports %s directly, in sequences, and in random selections",
    (id, direct) => {
      const sequence = firecrawl.scrape.sequence([id])
      const random = firecrawl.scrape.random({ seed: 42, errors: [id] })

      for (const selected of [direct, sequence.step(1), random.step(1)]) {
        expect(selected.id).toBe(id)
        expect(selected.response().type).toBe(
          id === "network-error" ? "error" : "default",
        )
      }
    },
  )

  it.each([-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects an invalid retry delay: %s",
    (retryAfterSeconds) => {
      expect(() => firecrawl.scrape.rateLimit({ retryAfterSeconds })).toThrow(
        TypeError,
      )
    },
  )

  it("rejects unknown sequence identifiers before execution", () => {
    expect(() =>
      firecrawl.scrape.sequence([
        "success",
        // @ts-expect-error Exercise invalid configuration from JavaScript callers.
        "unknown-error",
      ]),
    ).toThrow("Unknown Firecrawl scrape outcome")

    expect(() => firecrawl.scrape.sequence([])).toThrow(TypeError)
  })

  it.each([
    {},
    { markdown: 12 },
    { markdown: "fixture", metadata: null },
    { markdown: "fixture", metadata: { title: 12 } },
    { markdown: "fixture", metadata: { statusCode: 99 } },
    { markdown: "fixture", metadata: { statusCode: 600 } },
  ])("rejects invalid success fixture data: %j", (fixture) => {
    // @ts-expect-error Exercise invalid configuration from JavaScript callers.
    expect(() => firecrawl.scrape.success(fixture)).toThrow(TypeError)
  })

  it("snapshots fixture data and returns a fresh readable response per request", async () => {
    const fixture = { markdown: "# Original", metadata: { title: "Original" } }
    const scenario = firecrawl.scrape.success(fixture)

    fixture.markdown = "# Changed"
    fixture.metadata.title = "Changed"

    for (let request = 0; request < 2; request += 1) {
      await expect(scenario.response().json()).resolves.toEqual({
        success: true,
        data: { markdown: "# Original", metadata: { title: "Original" } },
      })
    }
  })

  it("identifies fixture snapshots by content without recording their source paths", () => {
    const directory = mkdtempSync(join(tmpdir(), "breaklit-fixture-id-"))
    const path = join(directory, "private-fixture.json")
    const fixture = { markdown: "# Local fixture" }
    try {
      writeFileSync(path, JSON.stringify(fixture))
      const direct = firecrawl.scrape.success(fixture)
      const sequence = firecrawl.scrape.sequence(["success"], {
        successFixture: path,
      })
      const random = firecrawl.scrape.random({ seed: 42, successFixture: path })
      expect(direct.fixtureId).toMatch(/^sha256:[a-f0-9]{64}$/)
      expect(sequence.fixtureIds).toEqual([direct.fixtureId])
      expect(random.fixtureIds).toEqual([direct.fixtureId])
      writeFileSync(path, JSON.stringify({ markdown: "# Changed fixture" }))
      expect(firecrawl.scrape.success(path).fixtureId).not.toBe(
        direct.fixtureId,
      )
      expect(JSON.stringify(sequence.fixtureIds)).not.toContain(directory)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it("rejects invalid random error selections before execution", () => {
    expect(() => firecrawl.scrape.random({ errors: [] })).toThrow(TypeError)
    expect(() =>
      firecrawl.scrape.random({
        // @ts-expect-error Exercise invalid configuration from JavaScript callers.
        errors: ["unknown-error"],
      }),
    ).toThrow(TypeError)
  })

  it("treats repeated error identifiers as one eligible error", () => {
    const scenario = firecrawl.scrape.random({
      seed: 42,
      errors: ["rate-limit", "rate-limit"],
    })

    expect(scenario.errors).toEqual(["rate-limit"])
    expect(scenario.step(1).id).toBe("rate-limit")
  })

  it("loads and snapshots a JSON success fixture at configuration time", async () => {
    const directory = mkdtempSync(join(tmpdir(), "breaklit-fixture-"))
    const path = join(directory, "scrape.json")

    try {
      writeFileSync(
        path,
        JSON.stringify({
          markdown: "# Local JSON",
          metadata: { title: "Local" },
        }),
      )
      const random = firecrawl.scrape.random({
        seed: 42,
        failureRate: 0,
        successFixture: path,
      })
      const sequence = firecrawl.scrape.sequence(["success"], {
        successFixture: path,
      })
      const direct = firecrawl.scrape.success(path)

      writeFileSync(path, JSON.stringify({ markdown: "# Changed" }))

      for (const scenario of [random.step(1), sequence.step(1), direct]) {
        await expect(scenario.response().json()).resolves.toEqual({
          success: true,
          data: { markdown: "# Local JSON", metadata: { title: "Local" } },
        })
      }

      writeFileSync(path, "invalid JSON")
      expect(() => firecrawl.scrape.random({ successFixture: path })).toThrow(
        SyntaxError,
      )

      writeFileSync(path, JSON.stringify({ markdown: 12 }))
      expect(() => firecrawl.scrape.random({ successFixture: path })).toThrow(
        TypeError,
      )
      expect(() =>
        firecrawl.scrape.random({
          successFixture: join(directory, "missing.json"),
        }),
      ).toThrow()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe("Firecrawl SDK integration", () => {
  const client = new Firecrawl({
    apiKey: "api-key-goes-here",
    apiUrl: "https://api.firecrawl.dev",
    timeoutMs: 1_000,
  })

  beforeEach(() => {
    vi.spyOn(dns, "lookup").mockImplementation(() => {
      throw new Error("Unexpected DNS lookup.")
    })
  })

  it("distinguishes SDK retries from separate traced calls", async () => {
    const retryingClient = new Firecrawl({
      apiKey: "api-key-goes-here",
      apiUrl: "https://api.firecrawl.dev",
      timeoutMs: 1_000,
      backoffFactor: 0,
      maxRetries: 3,
    })
    const scrape = trace("scrapeWebsite", () =>
      retryingClient.scrape("https://example.com"),
    )

    const report = await breaklit.run({
      providers: [
        firecrawl({
          scrape: firecrawl.scrape.sequence(
            ["bad-gateway", "bad-gateway", "success", "success"],
            { successFixture: { markdown: "# Local fixture" } },
          ),
        }),
      ],
      execute: async () => {
        await scrape()

        return scrape()
      },
      requiredFaults: [
        {
          provider: "firecrawl",
          operation: "scrape",
          fault: "bad-gateway",
          number: 1,
        },
      ],
      assertions: {
        "recovers the page": ({ execution }) =>
          execution.status === "returned" &&
          execution.value.markdown === "# Local fixture",
        "observes two calls and four HTTP attempts": ({
          trace: events,
          counters,
        }) =>
          events?.filter((event) => event.kind === "span-start").length === 2 &&
          counters[0]?.count === 4,
      },
    })

    expect(report).toMatchObject({
      status: "passed",
      execution: {
        status: "returned",
        value: { markdown: "# Local fixture" },
      },
      counters: [{ provider: "firecrawl", operation: "scrape", count: 4 }],
      coverage: {
        requirements: [
          { fault: "bad-gateway", number: 1, status: "exercised" },
        ],
        operations: [
          {
            faults: [
              { fault: "rate-limit", status: "not-scheduled", numbers: [] },
              { fault: "server-error", status: "not-scheduled", numbers: [] },
              { fault: "bad-gateway", status: "exercised", numbers: [1, 2] },
              { fault: "network-error", status: "not-scheduled", numbers: [] },
              {
                fault: "malformed-response",
                status: "not-scheduled",
                numbers: [],
              },
              {
                fault: "incomplete-response",
                status: "not-scheduled",
                numbers: [],
              },
            ],
            steps: [
              { number: 1, outcome: "bad-gateway", status: "exercised" },
              { number: 2, outcome: "bad-gateway", status: "exercised" },
              { number: 3, outcome: "success", status: "exercised" },
              { number: 4, outcome: "success", status: "exercised" },
            ],
          },
        ],
      },
    })

    expect(
      report.requests.map(({ number, outcome, status, spanId }) => ({
        number,
        outcome,
        status,
        spanId,
      })),
    ).toEqual([
      { number: 1, outcome: "bad-gateway", status: 502, spanId: "span-1" },
      { number: 2, outcome: "bad-gateway", status: 502, spanId: "span-1" },
      { number: 3, outcome: "success", status: 200, spanId: "span-1" },
      { number: 4, outcome: "success", status: 200, spanId: "span-2" },
    ])

    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("recovers from network, malformed, and incomplete responses through the real SDK", async () => {
    const outcomes: unknown[] = []
    const originalFetch = globalThis.fetch

    async function agent() {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          const page = await client.scrape("https://example.com")
          outcomes.push(page)

          if (page.markdown) return page
        } catch (error) {
          if (!(error instanceof SdkError)) throw error
          outcomes.push(error)
        }
      }

      throw new Error("No usable page was returned.")
    }

    const report = await breaklit.run({
      providers: [
        firecrawl({
          scrape: firecrawl.scrape.sequence(
            [
              "network-error",
              "malformed-response",
              "incomplete-response",
              "success",
            ],
            { successFixture: { markdown: "# Recovered" } },
          ),
        }),
      ],
      execute: () => agent(),
      requiredFaults: [
        "network-error",
        "malformed-response",
        "incomplete-response",
      ].map((fault) => ({
        provider: "firecrawl",
        operation: "scrape",
        fault,
      })),
      assertions: {
        "returns usable content": ({ execution }) =>
          execution.status === "returned" &&
          execution.value.markdown === "# Recovered",
      },
    })

    expect(report.status).toBe("passed")
    expect(outcomes[0]).toBeInstanceOf(SdkError)
    expect(outcomes[0]).toMatchObject({ status: undefined })
    expect(outcomes[1]).toBeInstanceOf(SdkError)
    expect(outcomes[1]).toMatchObject({ status: 200 })
    expect(outcomes[2]).toEqual({})
    expect(outcomes[3]).toEqual({ markdown: "# Recovered" })
    expect(
      report.requests.map(
        ({ number, outcome, transport, status, injected }) => ({
          number,
          outcome,
          transport,
          status,
          injected,
        }),
      ),
    ).toEqual([
      {
        number: 1,
        outcome: "network-error",
        transport: "network-error",
        status: undefined,
        injected: true,
      },
      {
        number: 2,
        outcome: "malformed-response",
        transport: undefined,
        status: 200,
        injected: true,
      },
      {
        number: 3,
        outcome: "incomplete-response",
        transport: undefined,
        status: 200,
        injected: true,
      },
      {
        number: 4,
        outcome: "success",
        transport: undefined,
        status: 200,
        injected: true,
      },
    ])
    expect(report.requests[0]).not.toHaveProperty("status")
    expect(
      report.coverage.requirements.every(
        ({ status }) => status === "exercised",
      ),
    ).toBe(true)
    expect(new Reporter(report).text()).toContain(
      "network-error → network-error (injected",
    )
    expect(globalThis.fetch).toBe(originalFetch)
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("keeps SDK retries blocked after the run deadline until the SDK call settles", async () => {
    const originalFetch = globalThis.fetch
    const settled = Promise.withResolvers<void>()

    try {
      const report = await breaklit.run({
        timeoutMs: 100,
        providers: [
          firecrawl({
            scrape: firecrawl.scrape.sequence(["bad-gateway", "success"]),
          }),
        ],
        execute: async () => {
          try {
            return await client.scrape("https://example.com")
          } finally {
            settled.resolve()
          }
        },
      })

      expect(report).toMatchObject({
        status: "failed",
        execution: { status: "pending" },
        timeout: { code: "EXECUTION_TIMEOUT", timeoutMs: 100 },
        counters: [{ provider: "firecrawl", operation: "scrape", count: 1 }],
        requests: [
          expect.objectContaining({
            number: 1,
            status: 502,
            outcome: "bad-gateway",
          }),
        ],
      })
      const snapshot = JSON.stringify(report)

      await settled.promise
      await nextTurn()

      expect(JSON.stringify(report)).toBe(snapshot)
      expect(globalThis.fetch).toBe(originalFetch)
      expect(dns.lookup).not.toHaveBeenCalled()
    } finally {
      await settled.promise
      await nextTurn()
    }
  })
})
