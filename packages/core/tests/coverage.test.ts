import { describe, expect, it } from "vitest"

import { RandomScenario } from "../src/random"
import { faultkit } from "../src/runner"
import { SequenceScenario } from "../src/sequence"
import type { ScenarioDefinition } from "../src/types"

const endpoint = "https://api.example.test/items"
const unavailable = {
  id: "unavailable",
  response: () => new Response(null, { status: 503 }),
}
const rateLimit = {
  id: "rate-limit",
  response: () => new Response(null, { status: 429 }),
}
const success = {
  id: "success",
  response: () => Response.json({ message: "fixture" }),
}

function provider(scenario: ScenarioDefinition) {
  return {
    id: "fixture",
    origin: "https://api.example.test",
    operations: [
      {
        name: "read",
        method: "GET",
        path: "/items",
        catalog: ["unavailable", "rate-limit"],
        scenario,
      },
    ],
  }
}

describe("Observed coverage", () => {
  it("distinguishes injected faults, unreached sequence steps, and unscheduled catalog errors", async () => {
    const report = await faultkit.run({
      providers: [provider(new SequenceScenario([unavailable, success]))],
      execute: () => fetch(endpoint),
    })

    expect(report.coverage.operations).toEqual([
      {
        provider: "fixture",
        operation: "read",
        status: "exercised",
        faults: [
          { fault: "unavailable", status: "exercised", numbers: [1] },
          { fault: "rate-limit", status: "not-scheduled", numbers: [] },
        ],
        steps: [
          { number: 1, outcome: "unavailable", status: "exercised" },
          { number: 2, outcome: "success", status: "not-reached" },
        ],
      },
    ])
  })

  it("evaluates required faults at their operation request positions", async () => {
    const report = await faultkit.run({
      providers: [
        provider(new SequenceScenario([unavailable, rateLimit, success])),
      ],
      requiredFaults: [
        {
          provider: "fixture",
          operation: "read",
          fault: "unavailable",
          number: 1,
        },
        {
          provider: "fixture",
          operation: "read",
          fault: "rate-limit",
          number: 1,
        },
        {
          provider: "fixture",
          operation: "read",
          fault: "rate-limit",
          number: 2,
        },
      ],
      execute: async () => {
        await fetch(endpoint)
      },
    })

    expect(report.status).toBe("failed")
    expect(report.coverage.requirements.map(({ status }) => status)).toEqual([
      "exercised",
      "not-scheduled",
      "not-reached",
    ])
  })

  it("reports selected random outcomes rather than claiming eligible errors were injected", async () => {
    const report = await faultkit.run({
      providers: [
        provider(
          new RandomScenario({
            seed: 42,
            errors: [unavailable, rateLimit],
            failureRate: 0,
            success,
          }),
        ),
      ],
      execute: async () => {
        await fetch(endpoint)
      },
    })

    expect(report.coverage.operations[0]?.faults).toEqual([
      { fault: "unavailable", status: "not-scheduled", numbers: [] },
      { fault: "rate-limit", status: "not-scheduled", numbers: [] },
    ])
    expect(report.requests[0]).not.toHaveProperty("fault")
    expect(report.requests[0]?.injected).toBe(true)
  })

  it("reports an eligible random fault as unreached when no operation was called", async () => {
    const report = await faultkit.run({
      providers: [
        provider(new RandomScenario({ seed: 42, errors: [unavailable] })),
      ],
      execute: async () => undefined,
    })

    expect(report.coverage.operations[0]).toMatchObject({
      status: "not-reached",
      faults: [
        { fault: "unavailable", status: "not-reached", numbers: [] },
        { fault: "rate-limit", status: "not-scheduled", numbers: [] },
      ],
    })
  })

  it("marks sequence steps blocked by the request budget without claiming their faults were injected", async () => {
    const report = await faultkit.run({
      maxCalls: 1,
      providers: [provider(new SequenceScenario([success, unavailable]))],
      execute: async () => {
        await fetch(endpoint)
        await fetch(endpoint).catch(() => undefined)
      },
      assertions: { output: () => true },
    })

    expect(report.status).toBe("failed")
    expect(report.requests[1]).not.toHaveProperty("injected")
    expect(report.coverage.operations[0]).toMatchObject({
      status: "budget-exceeded",
      faults: [
        { fault: "unavailable", status: "budget-exceeded", numbers: [] },
        { fault: "rate-limit", status: "not-scheduled", numbers: [] },
      ],
      steps: [
        { number: 1, outcome: "success", status: "exercised" },
        { number: 2, outcome: "unavailable", status: "budget-exceeded" },
      ],
    })
    expect(report.assertions[0]?.status).toBe("not-evaluated")
  })
})
