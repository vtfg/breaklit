import dns from "node:dns"
import { describe, expect, it, vi } from "vitest"

import { faultkit } from "../src/runner"
import { SequenceExhaustedError, SequenceScenario } from "../src/sequence"

const failure = {
  id: "unavailable",
  response: () => Response.json({ error: "Unavailable" }, { status: 503 }),
}
const success = {
  id: "success",
  response: () => Response.json({ message: "Local response" }),
}

describe("Scenario sequences", () => {
  it("selects by request number without retaining a cursor or the input array", () => {
    const steps = [failure, success]
    const sequence = new SequenceScenario(steps)

    steps.reverse()

    expect(sequence.step(1)).toBe(failure)
    expect(sequence.step(2)).toBe(success)
    expect(sequence.step(1)).toBe(failure)
  })

  it("rejects an empty sequence", () => {
    expect(() => new SequenceScenario([])).toThrow(TypeError)
  })

  it.each([0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects an invalid request number: %s",
    (requestNumber) => {
      const sequence = new SequenceScenario([failure])

      expect(() => sequence.step(requestNumber)).toThrow(TypeError)
    },
  )

  it("rejects requests beyond the configured steps", () => {
    const sequence = new SequenceScenario([failure])

    expect(() => sequence.step(2)).toThrow(SequenceExhaustedError)
  })

  it("uses independent operation counters when the same sequence is shared", async () => {
    vi.spyOn(dns, "lookup").mockImplementation(() => {
      throw new Error("Unexpected DNS lookup.")
    })

    const scenario = new SequenceScenario([failure, success])
    const report = await faultkit.run({
      providers: [
        {
          id: "fixture",
          origin: "https://api.example.test",
          operations: [
            { name: "read", method: "GET", path: "/items", scenario },
            { name: "write", method: "POST", path: "/items", scenario },
          ],
        },
      ],
      execute: async () => {
        for (const method of ["GET", "POST", "GET", "POST"]) {
          await fetch("https://api.example.test/items", { method })
        }
      },
    })

    expect(report.counters).toEqual([
      { provider: "fixture", operation: "read", count: 2 },
      { provider: "fixture", operation: "write", count: 2 },
    ])

    expect(
      report.requests.map(({ operation, requestNumber, outcome, status }) => ({
        operation,
        requestNumber,
        outcome,
        status,
      })),
    ).toEqual([
      {
        operation: "read",
        requestNumber: 1,
        outcome: "unavailable",
        status: 503,
      },
      {
        operation: "write",
        requestNumber: 1,
        outcome: "unavailable",
        status: 503,
      },
      { operation: "read", requestNumber: 2, outcome: "success", status: 200 },
      { operation: "write", requestNumber: 2, outcome: "success", status: 200 },
    ])

    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("fails closed after exhaustion even when the workflow catches the request error", async () => {
    vi.spyOn(dns, "lookup").mockImplementation(() => {
      throw new Error("Unexpected DNS lookup.")
    })

    await expect(
      faultkit.run({
        providers: [
          {
            id: "fixture",
            origin: "https://api.example.test",
            operations: [
              {
                name: "read",
                method: "GET",
                path: "/items",
                scenario: new SequenceScenario([success]),
              },
            ],
          },
        ],
        execute: async () => {
          await fetch("https://api.example.test/items")
          await fetch("https://api.example.test/items").catch(() => undefined)

          return "caught"
        },
      }),
    ).rejects.toMatchObject({
      code: "MOCK_RESPONSE_FAILED",
      cause: {
        code: "SEQUENCE_EXHAUSTED",
        requestNumber: 2,
        length: 1,
      },
    })

    expect(dns.lookup).not.toHaveBeenCalled()
  })
})
