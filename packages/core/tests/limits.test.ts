import dns from "node:dns"
import {
  setTimeout as delay,
  setImmediate as nextTurn,
} from "node:timers/promises"
import { describe, expect, it, vi } from "vitest"

import { RequestLimitError, RunTimeoutError } from "../src/limits"
import { RandomScenario } from "../src/random"
import { breaklit } from "../src/runner"
import { SequenceScenario } from "../src/sequence"

const endpoint = "https://api.example.test/items"
const success = {
  id: "success",
  response: () => Response.json({ message: "Local fixture" }),
}

describe("Execution limits", () => {
  it.each([0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 0x8000_0000])(
    "rejects invalid timeoutMs %s before executing",
    async (timeoutMs) => {
      const execute = vi.fn(async () => undefined)

      await expect(breaklit.run({ timeoutMs, execute })).rejects.toThrow(
        TypeError,
      )
      expect(execute).not.toHaveBeenCalled()
    },
  )

  it.each([0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid maxCalls %s before executing",
    async (maxCalls) => {
      const execute = vi.fn(async () => undefined)

      await expect(breaklit.run({ maxCalls, execute })).rejects.toThrow(
        TypeError,
      )
      expect(execute).not.toHaveBeenCalled()
    },
  )

  it("aborts cooperative work at the deadline with a controlled reason", async () => {
    let signal: AbortSignal | undefined
    const settled = Promise.withResolvers<void>()
    const report = await breaklit.run({
      timeoutMs: 20,
      execute: async (context) => {
        signal = context.signal

        try {
          await delay(10_000, undefined, { signal })
        } finally {
          settled.resolve()
        }
      },
    })

    await settled.promise

    expect(report).toMatchObject({
      status: "failed",
      timeout: { code: "EXECUTION_TIMEOUT", timeoutMs: 20 },
      requests: [],
    })
    expect(signal?.aborted).toBe(true)
    expect(signal?.reason).toBeInstanceOf(RunTimeoutError)
  })

  it("uses fresh signals and clears deadlines when runs finish normally", async () => {
    const signals: AbortSignal[] = []

    for (let run = 0; run < 2; run += 1) {
      const report = await breaklit.run({
        timeoutMs: 20,
        execute: async ({ signal }) => {
          signals.push(signal)
          return "finished"
        },
      })

      expect(report.status).toBe("unverified")
    }

    await delay(30)

    expect(signals[0]).not.toBe(signals[1])
    expect(signals.every((signal) => !signal.aborted)).toBe(true)
  })

  it("detects a deadline exceeded by synchronous work before the timer can run", async () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(0)

    const report = await breaklit.run({
      timeoutMs: 10,
      execute: async () => {
        now.mockReturnValue(50)
        return "finished late"
      },
    })

    expect(report).toMatchObject({
      status: "failed",
      timeout: { code: "EXECUTION_TIMEOUT", timeoutMs: 10 },
      execution: { status: "returned", value: "finished late" },
    })
  })

  it("keeps timed-out work guarded until it settles and freezes the collected report", async () => {
    vi.spyOn(dns, "lookup").mockImplementation(() => {
      throw new Error("Unexpected DNS lookup.")
    })

    const originalFetch = globalThis.fetch
    const release = Promise.withResolvers<void>()
    const settled = Promise.withResolvers<void>()
    let lateRequest: string | undefined
    const providers = [
      {
        id: "fixture",
        origin: "https://api.example.test",
        operations: [
          { name: "read", method: "GET", path: "/items", scenario: success },
        ],
      },
    ]

    try {
      const report = await breaklit.run({
        timeoutMs: 100,
        providers,
        execute: async () => {
          try {
            await fetch(endpoint)
            await release.promise
            lateRequest = await fetch(endpoint).then(
              () => "received",
              () => "blocked",
            )
            return "finished late"
          } finally {
            settled.resolve()
          }
        },
      })

      expect(report).toMatchObject({
        status: "failed",
        execution: { status: "pending" },
        timeout: { code: "EXECUTION_TIMEOUT", timeoutMs: 100 },
        counters: [{ provider: "fixture", operation: "read", count: 1 }],
      })
      const snapshot = JSON.stringify(report)

      await expect(
        breaklit.run({ providers, execute: async () => undefined }),
      ).rejects.toThrow("sequentially")

      release.resolve()
      await settled.promise
      await nextTurn()

      expect(lateRequest).toBe("blocked")
      expect(JSON.stringify(report)).toBe(snapshot)
      expect(globalThis.fetch).toBe(originalFetch)
      expect(dns.lookup).not.toHaveBeenCalled()

      const next = await breaklit.run({
        providers,
        execute: async () => (await fetch(endpoint)).status,
      })

      expect(next).toMatchObject({
        status: "unverified",
        execution: { status: "returned", value: 200 },
      })
    } finally {
      release.resolve()
      await settled.promise
      await nextTurn()
    }
  })

  it.each(["single", "sequence", "random"])(
    "enforces run request limits for %s scenarios",
    async (mode) => {
      vi.spyOn(dns, "lookup").mockImplementation(() => {
        throw new Error("Unexpected DNS lookup.")
      })

      const scenario =
        mode === "sequence"
          ? new SequenceScenario([success, success])
          : mode === "random"
            ? new RandomScenario({ seed: 42, errors: [success], maxCalls: 3 })
            : success
      let signal: AbortSignal | undefined
      const report = await breaklit.run({
        maxCalls: 1,
        providers: [
          {
            id: "fixture",
            origin: "https://api.example.test",
            operations: [
              { name: "read", method: "GET", path: "/items", scenario },
            ],
          },
        ],
        execute: async (context) => {
          signal = context.signal
          await fetch(endpoint)
          await fetch(endpoint).catch(() => undefined)
          return "caught"
        },
      })

      expect(report).toMatchObject({
        status: "failed",
        execution: { status: "returned", value: "caught" },
        limit: {
          code: "MAX_CALLS_EXCEEDED",
          provider: "fixture",
          operation: "read",
          number: 2,
          maxCalls: 1,
        },
        scenarios: [{ maxCalls: 1 }],
      })
      expect(signal?.aborted).toBe(true)
      expect(signal?.reason).toBeInstanceOf(RequestLimitError)
      expect(report.requests).toHaveLength(2)
      expect(report.requests[1]).toMatchObject({
        number: 2,
        error: "MAX_CALLS_EXCEEDED",
      })
      expect(dns.lookup).not.toHaveBeenCalled()
    },
  )

  it("uses the default finite budget for a constant scenario", async () => {
    const report = await breaklit.run({
      providers: [
        {
          id: "fixture",
          origin: "https://api.example.test",
          operations: [
            { name: "read", method: "GET", path: "/items", scenario: success },
          ],
        },
      ],
      execute: async () => {
        for (let request = 0; request < 21; request += 1) {
          await fetch(endpoint).catch(() => undefined)
        }
      },
    })

    expect(report.limit).toMatchObject({ number: 21, maxCalls: 20 })
    expect(report.status).toBe("failed")
  })

  it.each(["single", "random"])(
    "allows an explicitly larger budget for %s scenarios",
    async (mode) => {
      const scenario =
        mode === "random"
          ? new RandomScenario({ seed: 42, errors: [success], maxCalls: 30 })
          : success
      const report = await breaklit.run({
        ...(mode === "single" ? { maxCalls: 30 } : {}),
        providers: [
          {
            id: "fixture",
            origin: "https://api.example.test",
            operations: [
              { name: "read", method: "GET", path: "/items", scenario },
            ],
          },
        ],
        execute: async () => {
          for (let request = 0; request < 21; request += 1) {
            await fetch(endpoint)
          }
        },
      })

      expect(report).toMatchObject({
        status: "unverified",
        counters: [{ provider: "fixture", operation: "read", count: 21 }],
        scenarios: [{ maxCalls: 30 }],
      })
      expect(report.limit).toBeUndefined()
    },
  )

  it("returns at the deadline when a workflow repeatedly catches request-limit errors", async () => {
    vi.spyOn(dns, "lookup").mockImplementation(() => {
      throw new Error("Unexpected DNS lookup.")
    })

    let stop = false
    const settled = Promise.withResolvers<void>()

    try {
      const report = await breaklit.run({
        maxCalls: 1,
        timeoutMs: 50,
        providers: [
          {
            id: "fixture",
            origin: "https://api.example.test",
            operations: [
              {
                name: "read",
                method: "GET",
                path: "/items",
                scenario: success,
              },
            ],
          },
        ],
        execute: async () => {
          try {
            while (!stop) {
              await fetch(endpoint).catch(() => undefined)
            }
          } finally {
            settled.resolve()
          }
        },
      })

      expect(report).toMatchObject({
        status: "failed",
        execution: { status: "pending" },
        timeout: { code: "EXECUTION_TIMEOUT", timeoutMs: 50 },
        limit: { code: "MAX_CALLS_EXCEEDED", number: 2, maxCalls: 1 },
        counters: [{ provider: "fixture", operation: "read", count: 2 }],
      })
      expect(report.requests).toHaveLength(2)
      expect(dns.lookup).not.toHaveBeenCalled()
    } finally {
      stop = true
      await settled.promise
      await nextTurn()
    }
  })
})
