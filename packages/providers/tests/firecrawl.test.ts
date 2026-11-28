import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import { firecrawl } from "../src/firecrawl"

describe("Firecrawl scenarios", () => {
  it.each([
    ["network-error", firecrawl.scrape.networkError()],
    ["malformed-response", firecrawl.scrape.malformedResponse()],
    ["incomplete-response", firecrawl.scrape.incompleteResponse()],
  ] as const)(
    "supports %s directly, in sequences, and in random selections",
    (id, direct) => {
      const sequence = firecrawl.scrape.sequence([id])
      const random = firecrawl.scrape.random({ seed: 42, errors: [id] })

      for (const selected of [direct, sequence.step(1), random.step(1)]) {
        expect(selected.id).toBe(id)
        expect(selected.response().type).toBe(
          id === "network-error" ? "error" : "default",
        )
      }
    },
  )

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

  it("rejects invalid random error selections before execution", () => {
    expect(() => firecrawl.scrape.random({ errors: [] })).toThrow(TypeError)
    expect(() =>
      firecrawl.scrape.random({
        // @ts-expect-error Exercise invalid configuration from JavaScript callers.
        errors: ["unknown-error"],
      }),
    ).toThrow(TypeError)
  })

  it("treats repeated error identifiers as one eligible error", () => {
    const scenario = firecrawl.scrape.random({
      seed: 42,
      errors: ["rate-limit", "rate-limit"],
    })

    expect(scenario.errors).toEqual(["rate-limit"])
    expect(scenario.step(1).id).toBe("rate-limit")
  })

  it("loads and snapshots a JSON success fixture at configuration time", async () => {
    const directory = mkdtempSync(join(tmpdir(), "faultkit-fixture-"))
    const path = join(directory, "scrape.json")

    try {
      writeFileSync(
        path,
        JSON.stringify({
          markdown: "# Local JSON",
          metadata: { title: "Local" },
        }),
      )
      const random = firecrawl.scrape.random({
        seed: 42,
        failureRate: 0,
        successFixture: path,
      })
      const sequence = firecrawl.scrape.sequence(["success"], {
        successFixture: path,
      })
      const direct = firecrawl.scrape.success(path)

      writeFileSync(path, JSON.stringify({ markdown: "# Changed" }))

      for (const scenario of [random.step(1), sequence.step(1), direct]) {
        await expect(scenario.response().json()).resolves.toEqual({
          success: true,
          data: { markdown: "# Local JSON", metadata: { title: "Local" } },
        })
      }

      writeFileSync(path, "invalid JSON")
      expect(() => firecrawl.scrape.random({ successFixture: path })).toThrow(
        SyntaxError,
      )

      writeFileSync(path, JSON.stringify({ markdown: 12 }))
      expect(() => firecrawl.scrape.random({ successFixture: path })).toThrow(
        TypeError,
      )
      expect(() =>
        firecrawl.scrape.random({
          successFixture: join(directory, "missing.json"),
        }),
      ).toThrow()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
