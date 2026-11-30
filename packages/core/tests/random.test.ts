import { describe, expect, it } from "vitest"

import { RequestLimitError } from "../src/limits"
import { RandomScenario, SeededRandom } from "../src/random"
import { breaklit } from "../src/runner"

const failure = { id: "failure", response: () => Response.error() }
const otherFailure = { id: "other-failure", response: () => Response.error() }
const success = {
  id: "success",
  response: () => Response.json({ success: true }),
}

describe("Seeded random selection", () => {
  it("replays values independently of access order and separates seeds and streams", () => {
    const first = new SeededRandom(42)
    const replay = new SeededRandom(42)
    const different = new SeededRandom(43)

    first.at(99)

    expect(first.at(1)).toBe(replay.at(1))
    expect(first.at(1)).not.toBe(different.at(1))
    expect(first.at(1)).not.toBe(first.at(1, 1))

    for (let index = 0; index < 100; index += 1) {
      expect(first.at(index)).toBeGreaterThanOrEqual(0)
      expect(first.at(index)).toBeLessThan(1)
    }
  })

  it.each([-1, 0.5, 0x1_0000_0000, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid seed %s",
    (seed) => {
      expect(() => new SeededRandom(seed)).toThrow(TypeError)
    },
  )

  it("generates a seed that can be recorded and replayed", () => {
    const generated = new SeededRandom()
    const replay = new SeededRandom(generated.seed)

    expect(Number.isInteger(generated.seed)).toBe(true)
    expect(generated.seed).toBeGreaterThanOrEqual(0)
    expect(generated.seed).toBeLessThanOrEqual(0xffff_ffff)
    expect(generated.at(1)).toBe(replay.at(1))
  })
})

describe("Random scenarios", () => {
  it("records generated seed and configuration even when no requests occur", async () => {
    const scenario = new RandomScenario({ errors: [failure, otherFailure] })
    const report = await breaklit.run({
      providers: [
        {
          id: "fixture",
          origin: "https://api.example.test",
          operations: [
            { name: "read", method: "GET", path: "/items", scenario },
          ],
        },
      ],
      execute: async () => "no requests",
    })

    expect(report.scenarios).toEqual([
      {
        provider: "fixture",
        operation: "read",
        scenario: "random",
        seed: scenario.seed,
        failureRate: 1,
        maxCalls: 20,
        errors: ["failure", "other-failure"],
      },
    ])
    expect(report.requests).toEqual([])

    const seed = report.scenarios[0]?.seed

    if (seed === undefined)
      throw new Error("Expected the random seed in the report.")

    const replay = new RandomScenario({ seed, errors: [failure, otherFailure] })

    expect(replay.step(1).id).toBe(scenario.step(1).id)
  })

  it("preserves probability boundaries and restricts errors to the configured set", () => {
    const allFailures = new RandomScenario({ seed: 0, errors: [failure] })
    const allSuccesses = new RandomScenario({
      seed: 0,
      errors: [failure],
      success,
      failureRate: 0,
    })

    for (let number = 1; number <= 20; number += 1) {
      expect(allFailures.step(number)).toBe(failure)
      expect(allSuccesses.step(number)).toBe(success)
    }
  })

  it("approximates the configured failure probability without a fixed failure count", () => {
    const scenario = new RandomScenario({
      seed: 42,
      errors: [failure, otherFailure],
      success,
      failureRate: 0.35,
      maxCalls: 2_000,
    })
    const outcomes = Array.from({ length: 2_000 }, (_, index) =>
      scenario.step(index + 1),
    )
    const failures = outcomes.filter((outcome) => outcome !== success).length

    expect(failures / outcomes.length).toBeGreaterThan(0.32)
    expect(failures / outcomes.length).toBeLessThan(0.38)
    expect(outcomes).toContain(failure)
    expect(outcomes).toContain(otherFailure)
  })

  it("copies the error list and selects the same outcome for repeated request numbers", () => {
    const errors = [failure, otherFailure]
    const scenario = new RandomScenario({ seed: 42, errors })
    const first = scenario.step(1)
    errors.reverse()
    scenario.step(2)

    expect(scenario.step(1)).toBe(first)
    expect(scenario.errors).toEqual(["failure", "other-failure"])
  })

  it("enforces the default finite budget and an explicit budget", () => {
    const defaults = new RandomScenario({ seed: 42, errors: [failure] })
    const bounded = new RandomScenario({
      seed: 42,
      errors: [failure],
      maxCalls: 1,
    })

    expect(defaults.step(20)).toBe(failure)
    expect(() => defaults.step(21)).toThrow(RequestLimitError)
    expect(bounded.step(1)).toBe(failure)
    expect(() => bounded.step(2)).toThrow(RequestLimitError)
  })

  it.each([-0.1, 1.1, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid failureRate %s",
    (failureRate) => {
      expect(
        () => new RandomScenario({ errors: [failure], success, failureRate }),
      ).toThrow(TypeError)
    },
  )

  it.each([0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid maxCalls %s",
    (maxCalls) => {
      expect(() => new RandomScenario({ errors: [failure], maxCalls })).toThrow(
        TypeError,
      )
    },
  )

  it("rejects missing errors and missing required success scenarios", () => {
    expect(() => new RandomScenario({ errors: [] })).toThrow(TypeError)
    expect(
      () => new RandomScenario({ errors: [failure], failureRate: 0.5 }),
    ).toThrow(TypeError)
  })
})
