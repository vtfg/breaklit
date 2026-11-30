import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import type { Scenario } from "@breaklit/core"

export interface FirecrawlScrapeFixture {
  markdown: string
  metadata?: {
    title?: string
    description?: string
    sourceURL?: string
    statusCode?: number
  }
}

export type FirecrawlScrapeFixtureSource = FirecrawlScrapeFixture | string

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
  readonly fixtureId: string
  private readonly body: string

  constructor(fixture: FirecrawlScrapeFixtureSource = scrapeSuccessFixture) {
    const data: unknown =
      typeof fixture === "string"
        ? JSON.parse(readFileSync(fixture, "utf8"))
        : fixture

    if (
      !data ||
      typeof data !== "object" ||
      !("markdown" in data) ||
      typeof data.markdown !== "string"
    ) {
      throw new TypeError(
        "A Firecrawl scrape fixture must contain a markdown string.",
      )
    }

    const metadata = "metadata" in data ? data.metadata : undefined

    if (metadata !== undefined) {
      if (
        !metadata ||
        typeof metadata !== "object" ||
        Array.isArray(metadata)
      ) {
        throw new TypeError("Fixture metadata must be an object.")
      }

      const values = metadata as Record<string, unknown>

      for (const field of ["title", "description", "sourceURL"] as const) {
        const value = values[field]

        if (value !== undefined && typeof value !== "string") {
          throw new TypeError(`Fixture metadata ${field} must be a string.`)
        }
      }

      const { statusCode } = values

      if (
        statusCode !== undefined &&
        (typeof statusCode !== "number" ||
          !Number.isInteger(statusCode) ||
          statusCode < 100 ||
          statusCode > 599)
      ) {
        throw new TypeError(
          "Fixture metadata statusCode must be a valid HTTP status.",
        )
      }
    }

    this.body = JSON.stringify({ success: true, data })
    this.fixtureId = `sha256:${createHash("sha256").update(this.body).digest("hex")}`
  }

  response(): Response {
    return new Response(this.body, {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
  }
}
