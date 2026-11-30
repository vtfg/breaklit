import type { Scenario } from "@breaklit/core"

export interface RateLimitOptions {
  retryAfterSeconds?: number
}

/** https://docs.firecrawl.dev/api-reference/errors — Firecrawl v2 error envelopes and retry guidance. */
export const scrapeErrors = {
  "rate-limit": {
    status: 429,
    message: "Rate limit exceeded",
    category: "rate-limit",
    retryable: true,
  },
  "server-error": {
    status: 500,
    message: "Internal Server Error",
    category: "server",
    retryable: true,
  },
  "bad-gateway": {
    status: 502,
    message: "Bad Gateway",
    category: "server",
    retryable: true,
  },
  // Synthetic wire faults, verified against the SDK rather than API error codes.
  "network-error": {
    category: "network",
    retryable: true,
  },
  "malformed-response": {
    status: 200,
    category: "response",
    retryable: false,
  },
  "incomplete-response": {
    status: 200,
    category: "response",
    retryable: false,
  },
} as const

export type FirecrawlScrapeError = keyof typeof scrapeErrors

export class FirecrawlErrorScenario implements Scenario {
  private readonly retryAfterSeconds: number

  constructor(
    readonly id: FirecrawlScrapeError,
    { retryAfterSeconds = 1 }: RateLimitOptions = {},
  ) {
    if (!Number.isSafeInteger(retryAfterSeconds) || retryAfterSeconds < 0) {
      throw new TypeError("retryAfterSeconds must be a nonnegative integer.")
    }

    this.retryAfterSeconds = retryAfterSeconds
  }

  response(): Response {
    const id = this.id

    if (id === "network-error") return Response.error()

    if (id === "malformed-response") {
      return new Response('{"success":', {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    }

    if (id === "incomplete-response") return Response.json({ success: true })

    const error = scrapeErrors[id]

    return Response.json(
      { success: false, error: error.message },
      {
        status: error.status,
        headers:
          this.id === "rate-limit"
            ? { "Retry-After": String(this.retryAfterSeconds) }
            : {},
      },
    )
  }
}
