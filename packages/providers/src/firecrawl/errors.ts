import type { Scenario } from "@faultkit/core"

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
    const error = scrapeErrors[this.id]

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
