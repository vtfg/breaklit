import dns from "node:dns"
import { faultkit } from "@faultkit/core"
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
        requestNumber: 1,
        method: "POST",
        scenario: "rate-limit",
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

  it("observes SDK-generated retries before a successful fixture", async () => {
    const retryingClient = new Firecrawl({
      apiKey: "api-key-goes-here",
      apiUrl: "https://api.firecrawl.dev",
      timeoutMs: 1_000,
      backoffFactor: 0,
    })
    const createResponse = vi
      .fn(() =>
        Response.json({
          success: true,
          data: { markdown: "# Local fixture" },
        }),
      )
      .mockImplementationOnce(() =>
        Response.json(
          { success: false, error: "Bad Gateway" },
          { status: 502 },
        ),
      )
    const report = await faultkit.run({
      providers: [
        firecrawl({ scrape: { id: "retry-fixture", createResponse } }),
      ],
      execute: () => retryingClient.scrape("https://example.com"),
    })

    expect(report).toMatchObject({
      execution: {
        status: "returned",
        value: { markdown: "# Local fixture" },
      },
      counters: [{ provider: "firecrawl", operation: "scrape", count: 2 }],
    })
    expect(
      report.requests.map(({ requestNumber, status }) => ({
        requestNumber,
        status,
      })),
    ).toEqual([
      { requestNumber: 1, status: 502 },
      { requestNumber: 2, status: 200 },
    ])
    expect(dns.lookup).not.toHaveBeenCalled()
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
      expect(report.requests.map(({ requestNumber }) => requestNumber)).toEqual(
        [1, 2],
      )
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
    expect(report.requests.map(({ requestNumber }) => requestNumber)).toEqual([
      1, 2, 3, 4,
    ])
    expect(report.requests.every(({ status }) => status === 429)).toBe(true)
    expect(dns.lookup).not.toHaveBeenCalled()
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
    expect(report).toEqual({
      status: "failed",
      execution: { status: "threw", error },
      counters: [{ provider: "firecrawl", operation: "scrape", count: 0 }],
      requests: [],
    })
    if (report.execution.status !== "threw")
      throw new Error("Expected workflow failure.")
    expect(report.execution.error).toBe(error)
    expect(globalThis.fetch).toBe(originalFetch)
  })

  it("runs the example against source without build artifacts", async () => {
    vi.stubEnv("FIRECRAWL_API_URL", undefined)
    const log = vi.spyOn(console, "log").mockImplementation(() => {})

    await import("../examples/firecrawl")

    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        execution: { status: "threw", error: expect.any(SdkError) },
        counters: [{ provider: "firecrawl", operation: "scrape", count: 1 }],
      }),
    )
    expect(dns.lookup).not.toHaveBeenCalled()
  })
})
