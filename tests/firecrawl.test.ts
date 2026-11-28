import dns from "node:dns"
import { setImmediate as nextTurn } from "node:timers/promises"
import {
  faultkit,
  Reporter,
  RequestLimitError,
  type RunReport,
} from "@faultkit/core"
import { firecrawl } from "@faultkit/providers"
import { Firecrawl, SdkError } from "firecrawl"
import { beforeEach, describe, expect, it, vi } from "vitest"

const client = new Firecrawl({
  apiKey: "api-key-goes-here",
  apiUrl: "https://api.firecrawl.dev",
  timeoutMs: 1_000,
})

describe("Firecrawl integration", () => {
  beforeEach(() => {
    vi.spyOn(dns, "lookup").mockImplementation(() => {
      throw new Error("Unexpected DNS lookup.")
    })
  })

  it("injects a rate limit using the documented provider syntax", async () => {
    const report = await faultkit.run({
      execute: () => client.scrape("https://example.com"),
      providers: [firecrawl({ scrape: firecrawl.scrape.rateLimit() })],
    })

    expect(report.status).toBe("failed")
    expect(report.execution.status).toBe("threw")

    if (report.execution.status !== "threw")
      throw new Error("Expected SDK failure.")

    expect(report.execution.error).toBeInstanceOf(SdkError)
    expect(report.execution.error).toMatchObject({
      status: 429,
      message: "Rate limit exceeded",
    })

    expect(report.counters).toEqual([
      { provider: "firecrawl", operation: "scrape", count: 1 },
    ])

    expect(report.requests).toEqual([
      {
        provider: "firecrawl",
        operation: "scrape",
        number: 1,
        method: "POST",
        scenario: "rate-limit",
        fault: "rate-limit",
        injected: true,
        status: 429,
        startedAtMs: expect.any(Number),
        durationMs: expect.any(Number),
      },
    ])

    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("accepts named retry options", async () => {
    const report = await faultkit.run({
      providers: [
        firecrawl({
          scrape: firecrawl.scrape.rateLimit({ retryAfterSeconds: 3 }),
        }),
      ],
      execute: async () => {
        const response = await fetch("https://api.firecrawl.dev/v2/scrape", {
          method: "POST",
        })

        return {
          status: response.status,
          retryAfter: response.headers.get("retry-after"),
        }
      },
    })

    expect(report).toMatchObject({
      status: "unverified",
      execution: {
        status: "returned",
        value: { status: 429, retryAfter: "3" },
      },
    })
  })

  it("consumes sequence steps for SDK-generated retries", async () => {
    const retryingClient = new Firecrawl({
      apiKey: "api-key-goes-here",
      apiUrl: "https://api.firecrawl.dev",
      timeoutMs: 1_000,
      backoffFactor: 0,
    })

    const report = await faultkit.run({
      providers: [
        firecrawl({
          scrape: firecrawl.scrape.sequence(["bad-gateway", "success"], {
            successFixture: { markdown: "# Local fixture" },
          }),
        }),
      ],
      execute: () => retryingClient.scrape("https://example.com"),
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
        "retries once": ({ counters }) => counters[0]?.count === 2,
      },
    })

    expect(report).toMatchObject({
      status: "passed",
      execution: {
        status: "returned",
        value: { markdown: "# Local fixture" },
      },
      counters: [{ provider: "firecrawl", operation: "scrape", count: 2 }],
      coverage: {
        requirements: [
          { fault: "bad-gateway", number: 1, status: "exercised" },
        ],
        operations: [
          {
            faults: [
              { fault: "rate-limit", status: "not-scheduled", numbers: [] },
              { fault: "server-error", status: "not-scheduled", numbers: [] },
              { fault: "bad-gateway", status: "exercised", numbers: [1] },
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
              { number: 2, outcome: "success", status: "exercised" },
            ],
          },
        ],
      },
    })

    expect(
      report.requests.map(({ number, outcome, status }) => ({
        number,
        outcome,
        status,
      })),
    ).toEqual([
      { number: 1, outcome: "bad-gateway", status: 502 },
      { number: 2, outcome: "success", status: 200 },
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

    const report = await faultkit.run({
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

  it("shows that a resolved incomplete SDK result can still fail an output assertion", async () => {
    const report = await faultkit.run({
      providers: [firecrawl({ scrape: firecrawl.scrape.incompleteResponse() })],
      execute: () => client.scrape("https://example.com"),
      assertions: {
        "returns markdown": ({ execution }) =>
          execution.status === "returned" &&
          typeof execution.value.markdown === "string",
      },
    })

    expect(report).toMatchObject({
      status: "failed",
      execution: { status: "returned", value: {} },
      assertions: [{ name: "returns markdown", status: "failed" }],
      requests: [{ fault: "incomplete-response", status: 200, injected: true }],
    })
  })

  it("reuses a provider configuration across requests and executions", async () => {
    const provider = firecrawl({ scrape: firecrawl.scrape.rateLimit() })

    for (let execution = 0; execution < 2; execution += 1) {
      const report = await faultkit.run({
        providers: [provider],
        execute: async () => {
          for (let request = 0; request < 2; request += 1) {
            await expect(
              client.scrape("https://example.com"),
            ).rejects.toBeInstanceOf(SdkError)
          }

          return "handled"
        },
      })

      expect(report).toMatchObject({
        status: "unverified",
        execution: { status: "returned", value: "handled" },
        counters: [{ provider: "firecrawl", operation: "scrape", count: 2 }],
      })

      expect(report.requests.map(({ number }) => number)).toEqual([1, 2])
    }

    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("counts concurrent SDK requests in their observed arrival order", async () => {
    const report = await faultkit.run({
      providers: [firecrawl({ scrape: firecrawl.scrape.rateLimit() })],
      execute: () =>
        Promise.allSettled(
          Array.from({ length: 4 }, (_, index) =>
            client.scrape(`https://example.com/${index}`),
          ),
        ),
    })

    expect(report).toMatchObject({
      counters: [{ provider: "firecrawl", operation: "scrape", count: 4 }],
      execution: {
        status: "returned",
        value: Array.from({ length: 4 }, () => ({
          status: "rejected",
          reason: expect.any(SdkError),
        })),
      },
    })

    expect(report.requests.map(({ number }) => number)).toEqual([1, 2, 3, 4])
    expect(report.requests.every(({ status }) => status === 429)).toBe(true)
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("recovers through the configured outcomes and resets a reused sequence per run", async () => {
    const provider = firecrawl({
      scrape: firecrawl.scrape.sequence(
        ["rate-limit", "server-error", "success"],
        {
          successFixture: {
            markdown: "# Recovered",
            metadata: { title: "Local fixture" },
          },
        },
      ),
    })

    for (let run = 0; run < 2; run += 1) {
      const failures: unknown[] = []

      async function agent() {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            return await client.scrape("https://example.com")
          } catch (error) {
            if (!(error instanceof SdkError) || attempt === 2) throw error
            failures.push(error)
          }
        }

        throw new Error("Retry budget exhausted.")
      }

      const report = await faultkit.run({
        providers: [provider],
        execute: () => agent(),
      })

      expect(report).toMatchObject({
        status: "unverified",
        execution: {
          status: "returned",
          value: {
            markdown: "# Recovered",
            metadata: { title: "Local fixture" },
          },
        },
        counters: [{ provider: "firecrawl", operation: "scrape", count: 3 }],
      })
      expect(failures).toEqual([
        expect.objectContaining({
          status: 429,
          message: "Rate limit exceeded",
        }),
        expect.objectContaining({
          status: 500,
          message: "Internal Server Error",
        }),
      ])
      expect(
        report.requests.map(({ scenario, outcome, number, status }) => ({
          scenario,
          outcome,
          number,
          status,
        })),
      ).toEqual([
        {
          scenario: "sequence",
          outcome: "rate-limit",
          number: 1,
          status: 429,
        },
        {
          scenario: "sequence",
          outcome: "server-error",
          number: 2,
          status: 500,
        },
        {
          scenario: "sequence",
          outcome: "success",
          number: 3,
          status: 200,
        },
      ])
    }

    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("returns the bundled success fixture through the SDK", async () => {
    const report = await faultkit.run({
      providers: [firecrawl({ scrape: firecrawl.scrape.success() })],
      execute: () => client.scrape("https://example.com"),
    })

    expect(report).toMatchObject({
      status: "unverified",
      execution: {
        status: "returned",
        value: {
          markdown: expect.stringContaining("# Example Domain"),
          metadata: { sourceURL: "https://example.com", statusCode: 200 },
        },
      },
      counters: [{ provider: "firecrawl", operation: "scrape", count: 1 }],
    })
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("replays seeded random outcomes across executions through the SDK", async () => {
    const provider = firecrawl({
      scrape: firecrawl.scrape.random({
        seed: 42,
        failureRate: 0.5,
        errors: ["rate-limit", "server-error"],
        maxCalls: 8,
        successFixture: { markdown: "# Seeded fixture" },
      }),
    })
    const reports: RunReport<(string | number)[]>[] = []

    async function agent() {
      const results: (string | number)[] = []

      for (let request = 0; request < 8; request += 1) {
        try {
          const page = await client.scrape(`https://example.com/${request}`)
          results.push(page.markdown ?? "")
        } catch (error) {
          if (!(error instanceof SdkError) || error.status === undefined)
            throw error

          results.push(error.status)
        }
      }

      return results
    }

    for (let run = 0; run < 2; run += 1) {
      const report = await faultkit.run({
        providers: [provider],
        execute: () => agent(),
      })
      reports.push(report)

      expect(report).toMatchObject({
        status: "unverified",
        execution: { status: "returned" },
        counters: [{ provider: "firecrawl", operation: "scrape", count: 8 }],
        scenarios: [
          {
            provider: "firecrawl",
            operation: "scrape",
            scenario: "random",
            seed: 42,
            failureRate: 0.5,
            maxCalls: 8,
            errors: ["rate-limit", "server-error"],
          },
        ],
      })
      expect(report.requests.map(({ number }) => number)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8,
      ])
      expect(report.requests.every(({ seed }) => seed === 42)).toBe(true)
      expect(new Set(report.requests.map(({ outcome }) => outcome))).toEqual(
        new Set(["rate-limit", "server-error", "success"]),
      )
    }

    expect(reports[0]?.execution).toEqual(reports[1]?.execution)
    expect(
      reports[0]?.requests.map(({ outcome, status }) => ({ outcome, status })),
    ).toEqual(
      reports[1]?.requests.map(({ outcome, status }) => ({ outcome, status })),
    )
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it.each([true, false])(
    "preserves a failed budget report when the SDK error is caught=%s",
    async (caught) => {
      const originalFetch = globalThis.fetch
      const report = await faultkit.run({
        providers: [
          firecrawl({
            scrape: firecrawl.scrape.random({
              seed: 42,
              errors: ["bad-gateway"],
              maxCalls: 1,
            }),
          }),
        ],
        execute: async () => {
          try {
            return await client.scrape("https://example.com")
          } catch (error) {
            if (!caught) throw error

            return "caught"
          }
        },
      })

      expect(report).toMatchObject({
        status: "failed",
        execution: { status: caught ? "returned" : "threw" },
        counters: [{ provider: "firecrawl", operation: "scrape", count: 2 }],
        limit: {
          code: "MAX_CALLS_EXCEEDED",
          provider: "firecrawl",
          operation: "scrape",
          number: 2,
          maxCalls: 1,
        },
      })
      expect(report.requests).toEqual([
        expect.objectContaining({
          number: 1,
          seed: 42,
          outcome: "bad-gateway",
          status: 502,
        }),
        expect.objectContaining({
          number: 2,
          seed: 42,
          error: "MAX_CALLS_EXCEEDED",
        }),
      ])
      expect(report.requests[1]).not.toHaveProperty("status")
      expect(report.requests[1]).not.toHaveProperty("outcome")
      expect(globalThis.fetch).toBe(originalFetch)
      expect(dns.lookup).not.toHaveBeenCalled()
    },
  )

  it("keeps SDK retries blocked after the run deadline until the SDK call settles", async () => {
    const originalFetch = globalThis.fetch
    const settled = Promise.withResolvers<void>()

    try {
      const report = await faultkit.run({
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

  it("rejects unmatched provider traffic even when the workflow catches it", async () => {
    await expect(
      faultkit.run({
        providers: [firecrawl({ scrape: firecrawl.scrape.rateLimit() })],
        execute: async () => {
          await fetch("https://api.firecrawl.dev/v2/crawl", {
            method: "POST",
          }).catch(() => undefined)
        },
      }),
    ).rejects.toMatchObject({ code: "UNMATCHED_REQUEST" })

    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("preserves the original thrown value and cleans up interception", async () => {
    const originalFetch = globalThis.fetch
    const error = new Error("Workflow failed")

    const report = await faultkit.run({
      providers: [firecrawl({ scrape: firecrawl.scrape.rateLimit() })],
      execute: async () => {
        throw error
      },
    })

    expect(report).toMatchObject({
      status: "failed",
      execution: { status: "threw", error },
      scenarios: [
        {
          provider: "firecrawl",
          operation: "scrape",
          scenario: "rate-limit",
          maxCalls: 20,
        },
      ],
      counters: [{ provider: "firecrawl", operation: "scrape", count: 0 }],
      requests: [],
    })

    if (report.execution.status !== "threw")
      throw new Error("Expected workflow failure.")

    expect(report.execution.error).toBe(error)
    expect(globalThis.fetch).toBe(originalFetch)
  })

  it("demonstrates recovery, seed replay, and request-budget protection", async () => {
    vi.stubEnv("FIRECRAWL_API_URL", undefined)
    const originalFetch = globalThis.fetch
    const reports: RunReport<unknown>[] = []
    const log = vi
      .spyOn(console, "dir")
      .mockImplementation((report: RunReport<unknown>) => {
        reports.push(report)
      })

    await import("../examples/firecrawl")

    expect(log).toHaveBeenCalledTimes(4)

    expect(log).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        name: "Firecrawl without retries",
        status: "failed",
        execution: {
          status: "threw",
          error: expect.any(SdkError),
        },
        assertions: [
          {
            name: "returns the recovered page",
            status: "failed",
            error: expect.any(Error),
          },
          { name: "injects a retryable failure", status: "passed" },
        ],
        counters: [{ provider: "firecrawl", operation: "scrape", count: 1 }],
        requests: [
          expect.objectContaining({
            scenario: "random",
            outcome: "bad-gateway",
            fault: "bad-gateway",
            injected: true,
            seed: 42,
            number: 1,
            status: 502,
          }),
        ],
      }),
      { depth: null, colors: true },
    )

    expect(log).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        name: "Firecrawl with bounded retries",
        status: "passed",
        execution: {
          status: "returned",
          value: { markdown: "# Recovered page" },
        },
        scenarios: [
          expect.objectContaining({
            provider: "firecrawl",
            operation: "scrape",
            scenario: "random",
            seed: 42,
            failureRate: 0.5,
            errors: ["bad-gateway"],
            maxCalls: 4,
          }),
        ],
        assertions: [
          { name: "returns the recovered page", status: "passed" },
          { name: "injects a retryable failure", status: "passed" },
        ],
        counters: [{ provider: "firecrawl", operation: "scrape", count: 2 }],
        requests: [
          expect.objectContaining({
            scenario: "random",
            outcome: "bad-gateway",
            fault: "bad-gateway",
            injected: true,
            seed: 42,
            number: 1,
            status: 502,
          }),
          expect.objectContaining({
            scenario: "random",
            outcome: "success",
            injected: true,
            seed: 42,
            number: 2,
            status: 200,
          }),
        ],
      }),
      { depth: null, colors: true },
    )

    const [, recovered, replayed, budget] = reports

    expect(replayed).toMatchObject({
      name: "Firecrawl replay with seed 42",
      status: "passed",
      execution: {
        status: "returned",
        value: { markdown: "# Recovered page" },
      },
      scenarios: recovered?.scenarios,
      counters: recovered?.counters,
      coverage: recovered?.coverage,
      assertions: recovered?.assertions,
    })
    expect(replayed?.requests).toEqual(
      recovered?.requests.map((request) => ({
        ...request,
        startedAtMs: expect.any(Number),
        durationMs: expect.any(Number),
      })),
    )

    expect(budget).toMatchObject({
      name: "Firecrawl with an unbounded retry policy",
      status: "failed",
      execution: { status: "threw", error: expect.any(RequestLimitError) },
      limit: {
        code: "MAX_CALLS_EXCEEDED",
        provider: "firecrawl",
        operation: "scrape",
        number: 4,
        maxCalls: 3,
      },
      counters: [{ provider: "firecrawl", operation: "scrape", count: 4 }],
      coverage: { operations: [{ status: "budget-exceeded" }] },
    })
    expect(budget?.requests).toEqual([
      ...[1, 2, 3].map((number) =>
        expect.objectContaining({
          number,
          fault: "rate-limit",
          injected: true,
          status: 429,
        }),
      ),
      expect.objectContaining({ number: 4, error: "MAX_CALLS_EXCEEDED" }),
    ])
    expect(budget?.requests[3]).not.toHaveProperty("injected")
    expect(budget?.requests[3]).not.toHaveProperty("status")
    expect(budget).not.toHaveProperty("timeout")
    expect(globalThis.fetch).toBe(originalFetch)
    expect(dns.lookup).not.toHaveBeenCalled()
  })
})
