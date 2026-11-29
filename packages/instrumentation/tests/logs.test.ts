import { describe, expect, it, vi } from "vitest"

import { faultkit, RunLogs } from "../src/main"

describe("Application instrumentation", () => {
  it("is a synchronous no-op outside a run without inspecting metadata", () => {
    const inspect = vi.fn(() => {
      throw new Error("Do not inspect")
    })
    const data = new Proxy({}, { getOwnPropertyDescriptor: inspect })

    expect(faultkit.log("post.publish.attempt", data)).toBeUndefined()
    expect(faultkit.log("invalid name", data)).toBeUndefined()
    expect(inspect).not.toHaveBeenCalled()
  })

  it("captures ordered named events without retaining metadata by default", async () => {
    const logs = new RunLogs()
    const inspect = vi.fn(() => {
      throw new Error("Do not inspect")
    })

    await logs.run(async () => {
      faultkit.log(
        "started",
        new Proxy({}, { getOwnPropertyDescriptor: inspect }),
      )
      await Promise.resolve()
      faultkit.log("finished", { apiKey: "private-key" })
    })

    expect(logs.snapshot()).toEqual([
      expect.objectContaining({
        kind: "log",
        runId: logs.id,
        seq: 1,
        name: "started",
        timestamp: expect.any(Number),
        startedAtMs: expect.any(Number),
      }),
      expect.objectContaining({
        kind: "log",
        runId: logs.id,
        seq: 2,
        name: "finished",
      }),
    ])
    expect(logs.snapshot().every((event) => event.data === undefined)).toBe(
      true,
    )
    expect(inspect).not.toHaveBeenCalled()
  })

  it("captures only permitted primitive fields and redacts sensitive or custom keys", () => {
    const logs = new RunLogs({
      metadataKeys: [
        "postId",
        "count",
        "valid",
        "optional",
        "api_key",
        "email",
        "details",
        "headers",
        "infinite",
      ],
      redactKeys: ["email"],
    })

    logs.run(() =>
      faultkit.log("post.validated", {
        postId: "post_test_001",
        count: 2,
        valid: true,
        optional: null,
        api_key: "private-api-key",
        email: "private-email",
        details: { secret: "private-nested" },
        headers: { authorization: "private-token" },
        infinite: Infinity,
        ignored: "private-ignored",
      }),
    )

    expect(logs.snapshot()[0]?.data).toEqual({
      postId: "post_test_001",
      count: 2,
      valid: true,
      optional: null,
      api_key: "[REDACTED]",
      email: "[REDACTED]",
      headers: "[REDACTED]",
    })
    expect(JSON.stringify(logs.snapshot())).not.toContain("private-")
  })

  it("never invokes getters or toJSON and tolerates hostile metadata", () => {
    const inspect = vi.fn(() => {
      throw new Error("Do not inspect")
    })
    const logs = new RunLogs({ metadataKeys: ["value"] })
    const data = Object.defineProperty({ toJSON: inspect }, "value", {
      get: inspect,
    })

    logs.run(() => {
      expect(() => faultkit.log("getter", data)).not.toThrow()
      expect(() =>
        faultkit.log(
          "proxy",
          new Proxy(
            {},
            {
              getOwnPropertyDescriptor: () => {
                throw new Error("Hostile metadata")
              },
            },
          ),
        ),
      ).not.toThrow()
    })

    expect(inspect).not.toHaveBeenCalled()
    expect(logs.snapshot()[0]).not.toHaveProperty("data")
    expect(logs.snapshot()[1]).toMatchObject({ dataOmitted: true })
  })

  it("omits oversized metadata using the serialized UTF-8 byte size", () => {
    const logs = new RunLogs({ metadataKeys: ["value"], maxDataBytes: 20 })
    logs.run(() => {
      faultkit.log("large", { value: "x".repeat(100) })
      faultkit.log("unicode", { value: "😀😀😀" })
      faultkit.log("small", { value: 1 })
    })

    expect(logs.snapshot().map((event) => event.dataOmitted)).toEqual([
      true,
      true,
      undefined,
    ])
    expect(logs.snapshot()[2]?.data).toEqual({ value: 1 })
  })

  it("detaches captured data from caller mutations and snapshots", () => {
    const logs = new RunLogs({ metadataKeys: ["postId"] })
    const data = { postId: "original" }
    logs.run(() => faultkit.log("post.validated", data))
    data.postId = "changed"
    const first = logs.snapshot()[0]
    if (first?.data) first.data.postId = "mutated snapshot"

    expect(logs.snapshot()[0]?.data).toEqual({ postId: "original" })
  })

  it("bounds retained events and counts invalid or excess entries", () => {
    const logs = new RunLogs({ maxEvents: 1 })
    logs.run(() => {
      faultkit.log("started")
      faultkit.log("finished")
      faultkit.log("invalid name")
    })
    expect(logs.snapshot()).toHaveLength(1)
    expect(logs.dropped).toBe(2)
  })

  it.each([
    { maxEvents: 0 },
    { maxEvents: 10_001 },
    { maxEvents: NaN },
    { maxDataBytes: 0 },
    { maxDataBytes: 65_537 },
    { metadataKeys: ["invalid name"] },
    { redactKeys: Array(33).fill("key") },
  ])("rejects invalid recording configuration: %j", (options) => {
    expect(() => new RunLogs(options)).toThrow(TypeError)
  })
})
