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
})
