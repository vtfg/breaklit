import {
  type ProviderDefinition,
  type Scenario,
  type ScenarioDefinition,
  SequenceScenario,
} from "@faultkit/core"

import {
  FirecrawlErrorScenario,
  type FirecrawlScrapeError,
  type RateLimitOptions,
  scrapeErrors,
} from "./firecrawl/errors"
import {
  type FirecrawlScrapeFixture,
  FirecrawlSuccessScenario,
} from "./firecrawl/fixtures"

export type { FirecrawlScrapeError, RateLimitOptions } from "./firecrawl/errors"
export type { FirecrawlScrapeFixture } from "./firecrawl/fixtures"

export interface FirecrawlOptions {
  scrape: ScenarioDefinition
}

export type FirecrawlScrapeOutcome = FirecrawlScrapeError | "success"

export interface FirecrawlSequenceOptions {
  successFixture?: FirecrawlScrapeFixture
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
    return new FirecrawlErrorScenario("rate-limit", options)
  },

  serverError(): Scenario {
    return new FirecrawlErrorScenario("server-error")
  },

  success(fixture?: FirecrawlScrapeFixture): Scenario {
    return new FirecrawlSuccessScenario(fixture)
  },

  sequence(
    steps: readonly FirecrawlScrapeOutcome[],
    { successFixture }: FirecrawlSequenceOptions = {},
  ): SequenceScenario {
    return new SequenceScenario(
      steps.map((step) => {
        if (step === "success") {
          return new FirecrawlSuccessScenario(successFixture)
        }

        if (!Object.hasOwn(scrapeErrors, step)) {
          throw new TypeError(`Unknown Firecrawl scrape outcome: ${step}`)
        }

        return new FirecrawlErrorScenario(step)
      }),
    )
  },
}
