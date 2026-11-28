import { describe, expect, it } from "vitest"

import { RequestCounters } from "../src/counters"

describe("Request counters", () => {
  it("counts each provider and operation independently", () => {
    const counters = new RequestCounters()

    expect(counters.increment("first", "read")).toBe(1)
    expect(counters.increment("first", "read")).toBe(2)
    expect(counters.increment("first", "write")).toBe(1)
    expect(counters.increment("second", "read")).toBe(1)
    expect(counters.snapshot()).toEqual([
      { provider: "first", operation: "read", count: 2 },
      { provider: "first", operation: "write", count: 1 },
      { provider: "second", operation: "read", count: 1 },
    ])
  })

  it("keeps uncalled operations at zero without resetting existing counts", () => {
    const counters = new RequestCounters()

    counters.register("first", "read")
    counters.register("first", "write")
    counters.increment("first", "read")
    counters.register("first", "read")

    expect(counters.snapshot()).toEqual([
      { provider: "first", operation: "read", count: 1 },
      { provider: "first", operation: "write", count: 0 },
    ])
  })

  it("isolates counters and detaches snapshots from future updates", () => {
    const first = new RequestCounters()
    const second = new RequestCounters()

    first.increment("provider", "read")
    const snapshot = first.snapshot()
    first.increment("provider", "read")

    expect(second.increment("provider", "read")).toBe(1)
    expect(snapshot).toEqual([
      { provider: "provider", operation: "read", count: 1 },
    ])
    expect(first.snapshot()).toEqual([
      { provider: "provider", operation: "read", count: 2 },
    ])
  })
})
