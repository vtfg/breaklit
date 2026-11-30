import {
  type ProviderDefinition,
  type RandomOptions,
  RandomScenario,
  type Scenario,
  type ScenarioDefinition,
  SequenceScenario,
} from "@breaklit/core"

import packageInfo from "../package.json" with { type: "json" }
import {
  FirecrawlErrorScenario,
  type FirecrawlScrapeError,
  type RateLimitOptions,
  scrapeErrors,
} from "./firecrawl/errors"
import {
  type FirecrawlScrapeFixtureSource,
  FirecrawlSuccessScenario,
} from "./firecrawl/fixtures"

export type { FirecrawlScrapeError, RateLimitOptions } from "./firecrawl/errors"
export type {
  FirecrawlScrapeFixture,
  FirecrawlScrapeFixtureSource,
} from "./firecrawl/fixtures"

export interface FirecrawlOptions {
  scrape: ScenarioDefinition
}

export type FirecrawlScrapeOutcome = FirecrawlScrapeError | "success"

export interface FirecrawlSequenceOptions {
  successFixture?: FirecrawlScrapeFixtureSource
}

export interface FirecrawlRandomOptions extends RandomOptions {
  errors?: readonly FirecrawlScrapeError[]
  successFixture?: FirecrawlScrapeFixtureSource
}

export function firecrawl({ scrape }: FirecrawlOptions): ProviderDefinition {
  return {
    id: "firecrawl",
    adapterVersion: packageInfo.version,
    origin: "https://api.firecrawl.dev",
    operations: [
      {
        name: "scrape",
        method: "POST",
        path: "/v2/scrape",
        scenario: scrape,
        catalog: Object.keys(scrapeErrors),
      },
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

  networkError(): Scenario {
    return new FirecrawlErrorScenario("network-error")
  },

  malformedResponse(): Scenario {
    return new FirecrawlErrorScenario("malformed-response")
  },

  incompleteResponse(): Scenario {
    return new FirecrawlErrorScenario("incomplete-response")
  },

  success(fixture?: FirecrawlScrapeFixtureSource): Scenario {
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

  random({
    errors = Object.keys(scrapeErrors) as FirecrawlScrapeError[],
    successFixture,
    ...options
  }: FirecrawlRandomOptions = {}): RandomScenario {
    const failures = [...new Set(errors)].map((error) => {
      if (!Object.hasOwn(scrapeErrors, error)) {
        throw new TypeError(`Unknown Firecrawl scrape error: ${error}`)
      }

      return new FirecrawlErrorScenario(error)
    })

    return new RandomScenario({
      ...options,
      errors: failures,
      success: new FirecrawlSuccessScenario(successFixture),
    })
  },
}
