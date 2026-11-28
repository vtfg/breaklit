import type { ProviderDefinition, Scenario } from "@faultkit/core"

export interface RateLimitOptions {
  retryAfterSeconds?: number
}

export interface FirecrawlOptions {
  scrape: Scenario
}

/** https://docs.firecrawl.dev/api-reference/errors — HTTP 429 and Retry-After. */
class FirecrawlRateLimitScenario implements Scenario {
  readonly id = "rate-limit"
  private readonly retryAfterSeconds: number

  constructor({ retryAfterSeconds = 1 }: RateLimitOptions = {}) {
    if (!Number.isSafeInteger(retryAfterSeconds) || retryAfterSeconds < 0) {
      throw new TypeError("retryAfterSeconds must be a nonnegative integer.")
    }

    this.retryAfterSeconds = retryAfterSeconds
  }

  response(): Response {
    return Response.json(
      { success: false, error: "Rate limit exceeded" },
      {
        status: 429,
        headers: { "Retry-After": String(this.retryAfterSeconds) },
      },
    )
  }
}

export function firecrawl({ scrape }: FirecrawlOptions): ProviderDefinition {
  return {
    id: "firecrawl",
    origin: "https://api.firecrawl.dev",
    operations: [
      { name: "scrape", method: "POST", path: "/v2/scrape", scenario: scrape },
    ],
  }
}

firecrawl.scrape = {
  rateLimit(options: RateLimitOptions = {}): Scenario {
    return new FirecrawlRateLimitScenario(options)
  },
}
