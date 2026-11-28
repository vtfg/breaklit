import dns from "node:dns"
import { faultkit } from "@faultkit/core"
import { withHttpInterception } from "@faultkit/http"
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
    const scenario = firecrawl.scrape.rateLimit()
    const respond = vi.spyOn(scenario, "createResponse")
    const report = await faultkit.run({
      execute: () => client.scrape("https://example.com"),
      providers: [firecrawl({ scrape: scenario })],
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
    expect(respond).toHaveBeenCalledTimes(1)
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

    expect(report).toEqual({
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
    let requests = 0
    const result = await withHttpInterception(
      {
        protectedOrigins: ["https://api.firecrawl.dev"],
        mocks: [
          {
            method: "POST",
            url: "https://api.firecrawl.dev/v2/scrape",
            respond: () => {
              requests += 1
              return requests === 1
                ? Response.json(
                    { success: false, error: "Bad Gateway" },
                    { status: 502 },
                  )
                : Response.json({
                    success: true,
                    data: { markdown: "# Local fixture" },
                  })
            },
          },
        ],
      },
      () => retryingClient.scrape("https://example.com"),
    )

    expect(requests).toBe(2)
    expect(result.markdown).toBe("# Local fixture")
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
      expect(report).toEqual({
        status: "unverified",
        execution: { status: "returned", value: "handled" },
      })
    }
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

    expect(log).toHaveBeenCalledWith({
      status: "failed",
      execution: { status: "threw", error: expect.any(SdkError) },
    })
    expect(dns.lookup).not.toHaveBeenCalled()
  })
})
