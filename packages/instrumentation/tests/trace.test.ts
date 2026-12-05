import { setImmediate as nextTurn } from "node:timers/promises"
import { describe, expect, expectTypeOf, it } from "vitest"

import { log, RunLogs, trace } from "../src/main"

describe("Execution tracing", () => {
  it("preserves generic signatures, receiver, values, and promises outside runs", () => {
    const identity = trace("identity", <T>(value: T) => value)

    expectTypeOf(identity("value")).toEqualTypeOf<string>()
    expectTypeOf(identity(3)).toEqualTypeOf<number>()

    const receiver = {
      value: 3,
      add: trace("add", function (this: { value: number }, amount: number) {
        return this.value + amount
      }),
    }

    expect(receiver.add(4)).toBe(7)

    const promise = Promise.resolve({ value: 1 })

    expect(trace("promise", () => promise)()).toBe(promise)
  })

  it("records nested spans and correlates application logs without payloads", async () => {
    const recording = new RunLogs()
    const value = { token: "private-result" }
    const inner = trace("inner", async (_secret: string) => {
      await nextTurn()
      log("inside")

      return value
    })
    const outer = trace("outer", () => inner("private-argument"))

    expect(await recording.run(() => outer())).toBe(value)

    const traces = recording.traceSnapshot()

    expect(traces.map((trace) => [trace.kind, trace.name])).toEqual([
      ["span-start", "outer"],
      ["span-start", "inner"],
      ["span-end", "inner"],
      ["span-end", "outer"],
    ])
    expect(traces[0]).toMatchObject({ runId: recording.id, spanId: "span-1" })
    expect(traces[1]).toMatchObject({
      parentSpanId: "span-1",
      spanId: "span-2",
    })
    expect(traces[0]).not.toHaveProperty("parentSpanId")
    expect(traces[2]).toMatchObject({
      outcome: "returned",
      durationMs: expect.any(Number),
    })
    expect(traces.map((trace) => trace.seq)).toEqual([1, 2, 3, 4])
    expect(recording.snapshot()[0]?.spanId).toBe("span-2")
    expect(JSON.stringify(traces)).not.toContain("private-")
  })

  it("preserves sync and async thrown values and the original promise", async () => {
    const recording = new RunLogs()
    const error = new Error("private-error")
    const fail = trace("fail", () => {
      throw error
    })

    recording.run(() => expect(fail).toThrow(error))

    const promise = Promise.reject(error)
    const reject = trace("reject", () => promise)

    await recording.run(async () => {
      expect(reject()).toBe(promise)
      await expect(promise).rejects.toBe(error)
    })

    expect(
      recording
        .traceSnapshot()
        .filter((trace) => trace.kind === "span-end")
        .map((trace) => trace.outcome),
    ).toEqual(["threw", "threw"])
    expect(JSON.stringify(recording.traceSnapshot())).not.toContain(
      "private-error",
    )
  })

  it("isolates concurrent siblings and restores the parent after child work", async () => {
    const recording = new RunLogs()
    const child = trace("child", async () => {
      await nextTurn()
      log("child.log")
    })
    const parent = trace("parent", async () => {
      await Promise.all([child(), child()])
      log("parent.log")
    })

    await recording.run(() => parent())

    expect(recording.snapshot().map((log) => log.spanId)).toEqual([
      "span-2",
      "span-3",
      "span-1",
    ])
    expect(
      recording
        .traceSnapshot()
        .filter((trace) => trace.kind === "span-start")
        .map((trace) => trace.parentSpanId),
    ).toEqual([undefined, "span-1", "span-1"])
  })

  it("bounds capture without changing execution and closes capture for late work", async () => {
    const recording = new RunLogs({}, undefined, { maxSpans: 1 })
    const execute = trace("work", () => 42)

    recording.run(() => {
      expect(execute()).toBe(42)
      expect(execute()).toBe(42)
    })

    expect(recording.traceSnapshot()).toHaveLength(2)
    expect(recording.droppedSpans).toBe(1)

    recording.close()
    recording.run(() => expect(execute()).toBe(42))
    expect(recording.traceSnapshot()).toHaveLength(2)
    expect(recording.droppedSpans).toBe(1)
  })

  it("validates trace names and capture limits", () => {
    expect(() => trace("invalid name", () => 1)).toThrow(TypeError)

    for (const maxSpans of [0, -1, 1.5, 10_001, Number.NaN]) {
      expect(() => new RunLogs({}, undefined, { maxSpans })).toThrow(TypeError)
    }
  })
})
