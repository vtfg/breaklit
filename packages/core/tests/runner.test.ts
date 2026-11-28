import { describe, expect, expectTypeOf, it } from "vitest"

import { faultkit } from "../src/runner"

describe("Workflow runner", () => {
  it("preserves generic return values without claiming a verified pass", async () => {
    const report = await faultkit.run({ execute: async () => ({ count: 3 }) })
    expect(report.status).toBe("unverified")
    if (report.execution.status !== "returned")
      throw new Error("Expected workflow result.")
    expectTypeOf(report.execution.value).toEqualTypeOf<{ count: number }>()
    expect(report.execution.value.count).toBe(3)
    expect(report.counters).toEqual([])
    expect(report.requests).toEqual([])
  })
})
