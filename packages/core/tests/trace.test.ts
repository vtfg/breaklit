import dns from "node:dns"
import { log, trace } from "@breaklit/instrumentation"
import { describe, expect, it, vi } from "vitest"

import { breaklit, Reporter, UnmockedProviderRequest } from "../src/main"

const origin = "https://tracing.example.test"
const provider = {
  id: "tracing",
  origin,
  operations: [
    {
      name: "read",
      method: "GET",
      path: "/items",
      scenario: {
        id: "success",
        response: () => Response.json({ ok: true }),
      },
    },
  ],
}

describe("Run execution traces", () => {
  it("correlates HTTP attempts and logs while leaving unwrapped calls unobserved", async () => {
    vi.spyOn(dns, "lookup").mockImplementation(() => {
      throw new Error("Unexpected DNS lookup")
    })

    const read = trace("read", async () => {
      await fetch(`${origin}/items`)
      await fetch(`${origin}/items`)
      log("read.finished")
    })

    const report = await breaklit.run({
      providers: [provider],
      execute: async () => {
        await read()
        await read()
        await fetch(`${origin}/items`)
      },
      assertions: {
        "observes two calls and four correlated requests": ({
          traces,
          requests,
        }) =>
          traces?.filter((trace) => trace.kind === "span-start").length === 2 &&
          requests.filter((request) => request.spanId).length === 4,
      },
    })

    expect(report.status).toBe("passed")
    expect(report.requests.map((request) => request.spanId)).toEqual([
      "span-1",
      "span-1",
      "span-2",
      "span-2",
      undefined,
    ])
    expect(report.logs.map((log) => log.spanId)).toEqual(["span-1", "span-2"])
    expect(JSON.parse(new Reporter(report).json()).traces).toEqual(
      report.traces,
    )
    expect(report).not.toHaveProperty("trace")

    const text = new Reporter(report).text()

    expect(text).toContain("Execution trace:")
    expect(text).toMatch(/span-1 read → returned/)
    expect(text).toMatch(/tracing.read #1[^\n]*\[span-1\]/)
    expect(text).toMatch(/read.finished \[span-1\]/)
  })

  it("does not leak span parents between concurrent or nested runs", async () => {
    const work = trace("work", async () => {
      await Promise.resolve()
      log("work.finished")
    })
    const reports = await Promise.all(
      [1, 2].map(() =>
        breaklit.run({
          execute: () => work(),
          expectExecution: "returned",
        }),
      ),
    )

    expect(reports[0]?.runId).not.toBe(reports[1]?.runId)

    for (const report of reports) {
      expect(
        report.traces?.every((trace) => trace.runId === report.runId),
      ).toBe(true)
      expect(report.traces?.[0]).not.toHaveProperty("parentSpanId")
    }

    const outer = trace("outer", async () =>
      breaklit.run({ execute: () => work() }),
    )
    const report = await breaklit.run({ execute: () => outer() })

    expect(report.traces?.[0]?.spanId).toBe("span-1")

    if (report.execution.status !== "returned") {
      throw new Error("Expected inner report")
    }

    expect(report.execution.value.traces?.[0]).not.toHaveProperty(
      "parentSpanId",
    )
  })

  it("freezes pending spans at timeout and ignores assertion-generated traces", async () => {
    const release = Promise.withResolvers<void>()
    const settled = Promise.withResolvers<void>()
    const pending = trace("pending", async () => {
      await release.promise
      log("late")
      settled.resolve()
    })
    const report = await breaklit.run({
      timeoutMs: 20,
      execute: () => pending(),
    })

    expect(report.status).toBe("failed")
    expect(report.traces?.map((trace) => trace.kind)).toEqual(["span-start"])
    expect(new Reporter(report).text()).toContain("span-1 pending → pending")

    const snapshot = JSON.stringify(report)

    release.resolve()
    await settled.promise
    await Promise.resolve()

    expect(JSON.stringify(report)).toBe(snapshot)

    const after = await breaklit.run({
      execute: async () => 1,
      assertions: { check: trace("assertion", () => true) },
    })

    expect(after.traces).toEqual([])
  })

  it("fails incomplete trace capture and detaches each assertion's trace snapshot", async () => {
    const work = trace("work", () => 1)

    const report = await breaklit.run({
      tracing: { maxSpans: 1 },
      execute: async () => {
        work()
        work()
      },
      assertions: {
        mutate: ({ traces }) => {
          if (traces) traces.length = 0
        },
        observe: ({ traces }) => traces?.length === 2,
      },
    })

    expect(report.status).toBe("failed")
    expect(report.droppedSpans).toBe(1)
    expect(new Reporter(report).text()).toContain("Spans dropped: 1")
    expect(report.traces).toHaveLength(2)
    expect(
      report.assertions.every((assertion) => assertion.status === "passed"),
    ).toBe(true)
  })

  it("retains blocked request correlation in failed reports", async () => {
    const blocked = trace("blocked", async () => {
      await fetch(`${origin}/undeclared`).catch(() => undefined)
    })

    try {
      await breaklit.run({ providers: [provider], execute: () => blocked() })
      throw new Error("Expected protected-request failure")
    } catch (error) {
      expect(error).toBeInstanceOf(UnmockedProviderRequest)

      if (!(error instanceof UnmockedProviderRequest)) throw error

      expect(error.report.blockedRequests?.[0]?.spanId).toBe("span-1")
      expect(error.report.traces?.at(-1)).toMatchObject({
        kind: "span-end",
        outcome: "returned",
      })
    }
  })
})
