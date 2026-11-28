import assert from "node:assert/strict"
import { setImmediate as nextTurn } from "node:timers/promises"
import { describe, expect, expectTypeOf, it, vi } from "vitest"

import { faultkit } from "../src/runner"
import type { RunObservation } from "../src/types"

const providers = [
  {
    id: "fixture",
    origin: "https://api.example.test",
    operations: [
      {
        name: "read",
        method: "GET",
        path: "/items",
        catalog: ["unavailable"],
        scenario: {
          id: "unavailable",
          response: () => new Response(null, { status: 503 }),
        },
      },
    ],
  },
]
const requiredFaults = [
  { provider: "fixture", operation: "read", fault: "unavailable" },
]
const endpoint = "https://api.example.test/items"

describe("Workflow assertions", () => {
  it("verifies recovered output, request counts, and confirmed fault injection", async () => {
    const report = await faultkit.run({
      name: "Recovery",
      providers,
      requiredFaults,
      execute: async () => {
        const response = await fetch(endpoint)
        return { message: response.ok ? "live" : "fallback" }
      },
      assertions: {
        "uses fallback": ({ execution }) => {
          assert.equal(execution.status, "returned")
          expectTypeOf(execution.value).toEqualTypeOf<{ message: string }>()
          assert.equal(execution.value.message, "fallback")
        },
        "makes one attempt": async ({ counters, requests, coverage }) => {
          return (
            counters[0]?.count === 1 &&
            requests[0]?.injected === true &&
            coverage.requirements[0]?.status === "exercised"
          )
        },
      },
    })

    expect(report).toMatchObject({
      name: "Recovery",
      status: "passed",
      durationMs: expect.any(Number),
      assertions: [
        { name: "uses fallback", status: "passed" },
        { name: "makes one attempt", status: "passed" },
      ],
      requests: [{ fault: "unavailable", injected: true }],
    })
  })

  it("records false, thrown, and rejected assertions and evaluates later checks", async () => {
    const error = new Error("Output is incorrect")
    const report = await faultkit.run({
      execute: async () => "output",
      assertions: {
        false: () => false,
        throws: () => {
          throw error
        },
        rejects: async () => {
          throw error
        },
        completes: async () => {},
      },
    })

    expect(report.status).toBe("failed")
    expect(report.assertions.map(({ status }) => status)).toEqual([
      "failed",
      "failed",
      "failed",
      "passed",
    ])
    expect(report.assertions[1]?.error).toBe(error)
    expect(report.assertions[2]?.error).toBe(error)
    expect(report.execution).toEqual({ status: "returned", value: "output" })
  })

  it("protects recorded metrics and subsequent assertions from assertion mutations", async () => {
    const report = await faultkit.run({
      providers,
      execute: () => fetch(endpoint).then(() => "handled"),
      assertions: {
        modifies: (context) => {
          context.requests.length = 0
          if (context.counters[0]) context.counters[0].count = 100
          context.coverage.operations.length = 0
          context.scenarios.length = 0
          context.execution.status = "pending"
        },
        observes: ({ requests, counters, coverage, scenarios, execution }) =>
          requests.length === 1 &&
          counters[0]?.count === 1 &&
          coverage.operations.length === 1 &&
          scenarios.length === 1 &&
          execution.status === "returned",
      },
    })

    expect(report.status).toBe("passed")
    expect(report.requests).toHaveLength(1)
    expect(report.counters[0]?.count).toBe(1)
    expect(report.coverage.operations).toHaveLength(1)
    expect(report.execution.status).toBe("returned")
  })

  it("requires an explicit exception expectation to pass a throwing workflow", async () => {
    const error = new Error("Expected application rejection")
    const execute = async () => {
      throw error
    }
    const assertions = {
      "recognizes exception": ({ execution }: RunObservation<never>) =>
        execution.status === "threw" && execution.error === error,
    }

    const unexpected = await faultkit.run({ execute, assertions })
    const expected = await faultkit.run({
      execute,
      assertions,
      expectExecution: "threw",
    })
    const mismatch = await faultkit.run({
      execute: async () => "returned",
      expectExecution: "threw",
    })

    expect(unexpected.status).toBe("failed")
    expect(expected.status).toBe("passed")
    expect(expected.assertions[0]).toEqual({
      name: "Workflow execution",
      expected: "threw",
      status: "passed",
    })
    expect(mismatch.status).toBe("failed")
  })

  it("does not infer workflow correctness from required injection alone", async () => {
    const report = await faultkit.run({
      providers,
      requiredFaults,
      execute: () => fetch(endpoint).then(() => "handled"),
    })

    expect(report.status).toBe("unverified")
    expect(report.coverage.requirements[0]?.status).toBe("exercised")
    expect(report.assertions).toEqual([])
  })

  it("fails an unmet injection requirement even when output assertions pass", async () => {
    const report = await faultkit.run({
      providers,
      requiredFaults,
      execute: async () => "skipped API call",
      assertions: { output: () => true },
    })

    expect(report.status).toBe("failed")
    expect(report.assertions[0]?.status).toBe("passed")
    expect(report.coverage.requirements[0]?.status).toBe("not-reached")
  })

  it.each([
    { assertions: { " ": () => true } },
    { expectExecution: "invalid" as never },
    { name: " " },
    {
      requiredFaults: [
        { provider: "other", operation: "read", fault: "unavailable" },
      ],
    },
    {
      requiredFaults: [
        { provider: "fixture", operation: "read", fault: "unsupported" },
      ],
    },
    {
      requiredFaults: [
        {
          provider: "fixture",
          operation: "read",
          fault: "unavailable",
          number: 0,
        },
      ],
    },
  ])(
    "rejects invalid verification configuration before executing",
    async (options) => {
      const execute = vi.fn(async () => "unused")
      await expect(
        faultkit.run({ providers, execute, ...options }),
      ).rejects.toThrow(TypeError)
      expect(execute).not.toHaveBeenCalled()
    },
  )

  it("bounds asynchronous assertions and keeps cancelled checks inside the HTTP guard", async () => {
    const release = Promise.withResolvers<void>()
    const settled = Promise.withResolvers<void>()
    let lateRequest: string | undefined
    const skipped = vi.fn(() => true)
    const originalFetch = globalThis.fetch

    try {
      const report = await faultkit.run({
        timeoutMs: 100,
        providers,
        execute: async () => "finished",
        assertions: {
          waits: async ({ signal }) => {
            try {
              await release.promise
              expect(signal.aborted).toBe(true)
              lateRequest = await fetch(endpoint).then(
                () => "received",
                () => "blocked",
              )
            } finally {
              settled.resolve()
            }
          },
          skipped,
        },
      })

      expect(report).toMatchObject({
        status: "failed",
        execution: { status: "returned", value: "finished" },
        timeout: { code: "EXECUTION_TIMEOUT", timeoutMs: 100 },
        assertions: [
          { name: "waits", status: "pending" },
          { name: "skipped", status: "not-evaluated" },
        ],
      })
      const snapshot = JSON.stringify(report)
      await expect(
        faultkit.run({ providers, execute: async () => undefined }),
      ).rejects.toThrow("sequentially")

      release.resolve()
      await settled.promise
      await nextTurn()

      expect(lateRequest).toBe("blocked")
      expect(skipped).not.toHaveBeenCalled()
      expect(JSON.stringify(report)).toBe(snapshot)
      expect(globalThis.fetch).toBe(originalFetch)
    } finally {
      release.resolve()
      await settled.promise
      await nextTurn()
    }
  })
})
