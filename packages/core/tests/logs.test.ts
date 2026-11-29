import { setImmediate as nextTurn } from "node:timers/promises"
import { faultkit as instrumentation } from "@faultkit/instrumentation"
import { describe, expect, it } from "vitest"

import { faultkit, Reporter } from "../src/main"

describe("Run-scoped application logs", () => {
  it("exposes workflow logs to assertions and JSON/console reports", async () => {
    const report = await faultkit.run({
      logging: { metadataKeys: ["count", "apiKey"] },
      execute: async () => {
        instrumentation.log("product.verified", {
          count: 2,
          apiKey: "private-key",
        })
        await nextTurn()
        faultkit.log("post.publish.attempt")
        return "published"
      },
      assertions: {
        "validates before publishing": ({ logs }) =>
          logs[0]?.name === "product.verified" &&
          logs[1]?.name === "post.publish.attempt" &&
          logs[0].seq < logs[1].seq,
      },
    })

    expect(report.status).toBe("passed")
    expect(report.logs.every((event) => event.runId === report.runId)).toBe(
      true,
    )
    expect(report.logs[0]?.data).toEqual({ count: 2, apiKey: "[REDACTED]" })
    const reporter = new Reporter(report)
    expect(reporter.text()).toContain("Application logs:")
    expect(reporter.text()).toContain("#2 post.publish.attempt")
    expect(reporter.json()).not.toContain("private-key")
    expect(JSON.parse(reporter.json()).logs).toEqual(report.logs)
  })

  it("isolates interleaved runs and gives each run its own sequence", async () => {
    const reports = await Promise.all(
      ["first", "second"].map((name) =>
        faultkit.run({
          execute: async () => {
            instrumentation.log(`${name}.started`)
            await nextTurn()
            instrumentation.log(`${name}.finished`)
          },
        }),
      ),
    )

    expect(reports[0]?.runId).not.toBe(reports[1]?.runId)
    expect(
      reports.map((report) => report.logs.map((event) => event.name)),
    ).toEqual([
      ["first.started", "first.finished"],
      ["second.started", "second.finished"],
    ])
    expect(
      reports.every(
        (report) => report.logs.map((event) => event.seq).join() === "1,2",
      ),
    ).toBe(true)
  })

  it("restores the parent context after a nested run", async () => {
    const outer = await faultkit.run({
      execute: async () => {
        instrumentation.log("outer.started")
        const inner = await faultkit.run({
          execute: async () => instrumentation.log("inner"),
          assertions: {
            "assertion logging cannot leak to parent": () =>
              instrumentation.log("assertion.generated"),
          },
        })
        instrumentation.log("outer.finished")
        return inner
      },
    })

    expect(outer.logs.map((event) => event.name)).toEqual([
      "outer.started",
      "outer.finished",
    ])
    expect(
      outer.execution.status === "returned" &&
        outer.execution.value.logs[0]?.name,
    ).toBe("inner")
  })

  it("preserves logs and original errors when workflow execution fails", async () => {
    const error = new Error("Workflow rejected")
    const report = await faultkit.run({
      execute: async () => {
        instrumentation.log("post.publish.attempt")
        throw error
      },
    })

    expect(report.execution).toEqual({ status: "threw", error })
    expect(report.logs[0]?.name).toBe("post.publish.attempt")
    instrumentation.log("outside")
    expect(report.logs).toHaveLength(1)
  })

  it("keeps assertions from changing later checks or the report's logs", async () => {
    const report = await faultkit.run({
      logging: { metadataKeys: ["count"] },
      execute: async () =>
        instrumentation.log("product.verified", { count: 2 }),
      assertions: {
        modifies: ({ logs }) => {
          if (logs[0]?.data) logs[0].data.count = 100
          logs.length = 0
          instrumentation.log("assertion.generated")
        },
        observes: ({ logs }) => logs.length === 1 && logs[0]?.data?.count === 2,
      },
    })
    expect(report.status).toBe("passed")
    expect(report.logs).toHaveLength(1)
    expect(report.logs[0]?.data).toEqual({ count: 2 })
  })

  it("ignores detached logs after execution has settled", async () => {
    const release = Promise.withResolvers<void>()
    let late: Promise<void> | undefined
    const report = await faultkit.run({
      execute: async () => {
        instrumentation.log("started")
        late = release.promise.then(() => instrumentation.log("late"))
      },
    })
    release.resolve()
    await late

    expect(report.logs.map((event) => event.name)).toEqual(["started"])
  })

  it("freezes logs at timeout even if the callback ignores cancellation", async () => {
    const release = Promise.withResolvers<void>()
    const settled = Promise.withResolvers<void>()
    const report = await faultkit.run({
      timeoutMs: 30,
      execute: async () => {
        instrumentation.log("started")
        await release.promise
        instrumentation.log("late")
        settled.resolve()
      },
    })
    const snapshot = JSON.stringify(report)
    release.resolve()
    await settled.promise

    expect(report.status).toBe("failed")
    expect(report.logs.map((event) => event.name)).toEqual(["started"])
    expect(JSON.stringify(report)).toBe(snapshot)
  })

  it("fails a run with dropped logs even if an absence assertion passes", async () => {
    const report = await faultkit.run({
      logging: { maxEvents: 1 },
      execute: async () => {
        instrumentation.log("product.verified")
        instrumentation.log("post.publish.attempt")
      },
      assertions: {
        "no publication observed": ({ logs }) =>
          !logs.some((event) => event.name === "post.publish.attempt"),
      },
    })

    expect(report.status).toBe("failed")
    expect(report.droppedLogs).toBe(1)
    expect(report.assertions[0]?.status).toBe("passed")
    expect(new Reporter(report).text()).toContain("Application logs dropped: 1")
  })
})
