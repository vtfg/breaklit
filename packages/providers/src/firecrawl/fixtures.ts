import type { Scenario } from "@faultkit/core"

export interface FirecrawlScrapeFixture {
  markdown: string
  metadata?: {
    title?: string
    description?: string
    sourceURL?: string
    statusCode?: number
  }
}

const scrapeSuccessFixture: FirecrawlScrapeFixture = {
  markdown:
    "# Example Domain\n\nThis domain is for use in illustrative examples in documents.",
  metadata: {
    title: "Example Domain",
    sourceURL: "https://example.com",
    statusCode: 200,
  },
}

/** https://docs.firecrawl.dev/api-reference/endpoint/scrape — v2 markdown response data. */
export class FirecrawlSuccessScenario implements Scenario {
  readonly id = "success"
  private readonly body: string

  constructor(fixture: FirecrawlScrapeFixture = scrapeSuccessFixture) {
    if (!fixture || typeof fixture.markdown !== "string") {
      throw new TypeError(
        "A Firecrawl scrape fixture must contain a markdown string.",
      )
    }

    const { metadata } = fixture

    if (metadata !== undefined) {
      if (
        !metadata ||
        typeof metadata !== "object" ||
        Array.isArray(metadata)
      ) {
        throw new TypeError("Fixture metadata must be an object.")
      }

      for (const field of ["title", "description", "sourceURL"] as const) {
        if (
          metadata[field] !== undefined &&
          typeof metadata[field] !== "string"
        ) {
          throw new TypeError(`Fixture metadata ${field} must be a string.`)
        }
      }

      if (
        metadata.statusCode !== undefined &&
        (!Number.isInteger(metadata.statusCode) ||
          metadata.statusCode < 100 ||
          metadata.statusCode > 599)
      ) {
        throw new TypeError(
          "Fixture metadata statusCode must be a valid HTTP status.",
        )
      }
    }

    this.body = JSON.stringify({ success: true, data: fixture })
  }

  response(): Response {
    return new Response(this.body, {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
  }
}
