import { describe, expect, it } from "vitest"

import { firecrawl } from "../src/firecrawl"

describe("Firecrawl scenarios", () => {
  it.each([-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects an invalid retry delay: %s",
    (retryAfterSeconds) => {
      expect(() => firecrawl.scrape.rateLimit({ retryAfterSeconds })).toThrow(
        TypeError,
      )
    },
  )

  it("rejects unknown sequence identifiers before execution", () => {
    expect(() =>
      firecrawl.scrape.sequence([
        "success",
        // @ts-expect-error Exercise invalid configuration from JavaScript callers.
        "unknown-error",
      ]),
    ).toThrow("Unknown Firecrawl scrape outcome")

    expect(() => firecrawl.scrape.sequence([])).toThrow(TypeError)
  })

  it.each([
    {},
    { markdown: 12 },
    { markdown: "fixture", metadata: null },
    { markdown: "fixture", metadata: { title: 12 } },
    { markdown: "fixture", metadata: { statusCode: 99 } },
    { markdown: "fixture", metadata: { statusCode: 600 } },
  ])("rejects invalid success fixture data: %j", (fixture) => {
    // @ts-expect-error Exercise invalid configuration from JavaScript callers.
    expect(() => firecrawl.scrape.success(fixture)).toThrow(TypeError)
  })

  it("snapshots fixture data and returns a fresh readable response per request", async () => {
    const fixture = { markdown: "# Original", metadata: { title: "Original" } }
    const scenario = firecrawl.scrape.success(fixture)

    fixture.markdown = "# Changed"
    fixture.metadata.title = "Changed"

    for (let request = 0; request < 2; request += 1) {
      await expect(scenario.response().json()).resolves.toEqual({
        success: true,
        data: { markdown: "# Original", metadata: { title: "Original" } },
      })
    }
  })
})
