import { describe, expect, it } from "vitest"

import { Reporter } from "../src/reporter"
import { faultkit } from "../src/runner"
import { SequenceScenario } from "../src/sequence"

const unavailable = {
  id: "unavailable",
  response: () => new Response(null, { status: 503 }),
}
const success = {
  id: "success",
  response: () => Response.json({ message: "fixture" }),
}

describe("Report formatting", () => {
  it("formats verification, actual fault positions, sequence coverage, and the timeline", async () => {
    const report = await faultkit.run({
      name: "Fallback workflow",
      providers: [
        {
          id: "fixture",
          origin: "https://api.example.test",
          operations: [
            {
              name: "read",
              method: "GET",
              path: "/items",
              catalog: ["unavailable"],
              scenario: new SequenceScenario([unavailable, success]),
            },
          ],
        },
      ],
      execute: () =>
        fetch("https://api.example.test/items").then(() => "fallback"),
      assertions: {
        "returns fallback": ({ execution }) =>
          execution.status === "returned" && execution.value === "fallback",
      },
    })
    const reporter = new Reporter(report)
    const text = reporter.text()

    expect(reporter.exitCode).toBe(0)
    expect(text).toContain("FaultKit — Fallback workflow")
    expect(text).toContain("Result: PASSED")
    expect(text).toContain("unavailable: exercised (#1)")
    expect(text).toContain("Step #2 success: not-reached")
    expect(text).toContain("Request timeline:")
    expect(text).toContain("fixture.read #1 unavailable → 503 (injected")
    expect(text).toContain("returns fallback: passed")
    expect(JSON.parse(reporter.json())).toEqual(report)
  })

  it("serializes errors without SDK request details and retains original in-memory errors", async () => {
    const error = Object.assign(new Error("Workflow rejected"), {
      request: { headers: { authorization: "private-credential" } },
    })
    const report = await faultkit.run({
      execute: async () => {
        throw error
      },
      assertions: {
        rejects: () => {
          throw new TypeError("Wrong outcome")
        },
      },
    })
    const reporter = new Reporter(report)
    const json = reporter.json()

    expect(reporter.exitCode).toBe(1)
    expect(JSON.parse(json)).toMatchObject({
      status: "failed",
      execution: {
        status: "threw",
        error: { name: "Error", message: "Workflow rejected" },
      },
      assertions: [{ error: { name: "TypeError", message: "Wrong outcome" } }],
    })
    expect(json).not.toContain("private-credential")
    expect(json).not.toContain('"stack"')
    expect(reporter.text()).toContain("Error: Workflow rejected")
    expect(reporter.text()).toContain("Wrong outcome")
    expect(report.execution.status === "threw" && report.execution.error).toBe(
      error,
    )
  })

  it("keeps unverified workflows distinguishable from passes in both formats", async () => {
    const reporter = new Reporter(
      await faultkit.run({ execute: async () => "finished" }),
    )

    expect(reporter.text()).toContain("Result: UNVERIFIED")
    expect(reporter.exitCode).toBe(2)
    expect(JSON.parse(reporter.json())).toMatchObject({
      status: "unverified",
      assertions: [],
    })
  })
})
