import type { ProviderDefinition, Scenario } from "@faultkit/core"

export interface RateLimitOptions {
  retryAfterSeconds?: number
}

export interface FirecrawlOptions {
  scrape: Scenario
}

/** https://docs.firecrawl.dev/api-reference/errors — HTTP 429 and Retry-After. */
function rateLimit({ retryAfterSeconds = 1 }: RateLimitOptions = {}): Scenario {
  if (!Number.isSafeInteger(retryAfterSeconds) || retryAfterSeconds < 0) {
    throw new TypeError("retryAfterSeconds must be a nonnegative integer.")
  }

  return {
    id: "rate-limit",
    createResponse: () =>
      Response.json(
        { success: false, error: "Rate limit exceeded" },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfterSeconds) },
        },
      ),
  }
}

function createFirecrawl({ scrape }: FirecrawlOptions): ProviderDefinition {
  return {
    id: "firecrawl",
    origin: "https://api.firecrawl.dev",
    operations: [
      { name: "scrape", method: "POST", path: "/v2/scrape", scenario: scrape },
    ],
  }
}

export const firecrawl = Object.assign(createFirecrawl, {
  scrape: { rateLimit },
})
