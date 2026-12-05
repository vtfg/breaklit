import { JSDOM, VirtualConsole } from "jsdom"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { Reporter } from "../src/reporter"
import { breaklit } from "../src/runner"
import { SequenceScenario } from "../src/sequence"
import type { RunReport } from "../src/types"

let report: RunReport<unknown>
const windows: JSDOM[] = []

function openReport(value: RunReport<unknown> = report) {
  const errors: Error[] = []
  const console = new VirtualConsole()
  console.on("jsdomError", (error) => errors.push(error))
  const dom = new JSDOM(new Reporter(value).html(), {
    runScripts: "dangerously",
    virtualConsole: console,
  })
  windows.push(dom)
  expect(errors).toEqual([])
  return dom.window
}

function importReport(
  window: ReturnType<typeof openReport>,
  text: string,
  name = "report.json",
) {
  const input = window.document.querySelector("input[type=file]")
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [new window.File([text], name, { type: "application/json" })],
  })
  input?.dispatchEvent(new window.Event("change"))
}

beforeAll(async () => {
  report = await breaklit.run({
    name: "Publication fallback",
    timeoutMs: 5_000,
    logging: { metadataKeys: ["apiKey"] },
    providers: [
      {
        id: "fixture",
        adapterVersion: "test-adapter-1",
        origin: "https://fixture.example",
        operations: [
          {
            name: "read",
            method: "GET",
            path: "/page",
            catalog: ["rate-limit", "server-error"],
            scenario: new SequenceScenario([
              {
                id: "rate-limit",
                response: () => new Response(null, { status: 429 }),
              },
              {
                id: "success",
                fixtureId: "fixture:test",
                response: () => Response.json({ content: "Local data" }),
              },
            ]),
          },
        ],
      },
    ],
    requiredFaults: [
      {
        provider: "fixture",
        operation: "read",
        fault: "rate-limit",
        number: 1,
      },
    ],
    execute: async () => {
      await fetch("https://fixture.example/page")
      breaklit.log("fallback.requested", { apiKey: "private-credential" })
      await fetch("https://fixture.example/page")
      breaklit.log("product.verified")
      breaklit.log("post.publish.attempt")
      return { content: "Application-owned result" }
    },
    assertions: { "does not attempt publication": () => false },
  })
})

afterEach(() => {
  for (const dom of windows.splice(0)) dom.window.close()
})

describe("Offline HTML report", () => {
  it("renders summary, observed layers, assertion explanations, coverage, and replay metadata", () => {
    const { document } = openReport()

    expect(document.title).toBe("Breaklit · Publication fallback")
    expect(document.querySelector("#overall-status")?.textContent).toBe(
      "Failed",
    )
    expect(document.querySelectorAll(".event")).toHaveLength(5)
    expect(
      [...document.querySelectorAll(".event")].map((element) => element.id),
    ).toEqual(["http-0", "log-0", "http-1", "log-1", "log-2"])
    expect(document.querySelector("#events")?.textContent).toContain(
      "HTTP request",
    )
    expect(document.querySelector("#events")?.textContent).toContain(
      "Application log",
    )
    expect(document.querySelector("#assertion-list")?.textContent).toContain(
      "Assertion returned false.",
    )
    expect(document.querySelector("#coverage-data")?.textContent).toContain(
      "Not scheduled",
    )
    expect(
      document.querySelector("#coverage-data a")?.getAttribute("href"),
    ).toBe("#http-0")
    expect(document.querySelector("#scenarios")?.textContent).toContain(
      "test-adapter-1",
    )
    expect(document.querySelector("#scenarios")?.textContent).toContain(
      "fixture:test",
    )
    expect(document.querySelector("#scenarios")?.textContent).toContain(
      "5.00 s",
    )
    expect(document.querySelector("#schema-version")?.textContent).toBe(
      "Report schema 1",
    )
    expect(document.querySelector("#execution-data")?.textContent).toContain(
      "Application-owned result",
    )
  })

  it("shows and filters blocked provider attempts without claiming whole-workflow isolation", () => {
    const { document } = openReport({
      ...report,
      blockedRequests: [
        {
          provider: "internal-cms",
          origin: "https://api.cms.example",
          method: "DELETE",
          reason: "UNMATCHED_REQUEST",
          startedAtMs: 1,
        },
      ],
      providers: [
        { id: "internal-cms", protectedOrigins: ["https://api.cms.example"] },
      ],
    })
    expect(document.querySelector("#limits")?.textContent).toContain(
      "Protected HTTP attempts blocked: 1",
    )
    document.querySelector<HTMLButtonElement>('[data-kind="blocked"]')?.click()
    expect(document.querySelectorAll(".event")).toHaveLength(1)
    expect(document.querySelector("#blocked-0")?.textContent).toContain(
      "Blocked request",
    )
    expect(document.querySelector("#blocked-0")?.textContent).toContain(
      "internal-cms",
    )
    expect(document.querySelector("#blocked-0")?.textContent).toContain(
      "UNMATCHED_REQUEST",
    )
    expect(document.querySelector("#scenarios")?.textContent).toContain(
      "Other transports and external effects remain unobserved",
    )
  })

  it("filters layers and text, then reveals an exact request from coverage evidence", () => {
    const window = openReport()
    const { document } = window
    document.querySelector<HTMLButtonElement>('[data-kind="log"]')?.click()
    expect(document.querySelectorAll(".event")).toHaveLength(3)
    const search = document.querySelector<HTMLInputElement>("#event-search")
    if (!search) throw new Error("Missing search field")
    search.value = "product.verified"
    search.dispatchEvent(new window.Event("input"))
    expect(document.querySelectorAll(".event")).toHaveLength(1)

    document.querySelector<HTMLAnchorElement>("#coverage-data a")?.click()
    expect(document.querySelectorAll(".event")).toHaveLength(5)
    expect(search.value).toBe("")
    expect(
      document.querySelector('[data-kind="all"]')?.getAttribute("aria-pressed"),
    ).toBe("true")
  })

  it("opens a JSON file locally and handles absent logs/version/trace information honestly", async () => {
    const window = openReport()
    const legacy: Partial<RunReport<unknown>> = JSON.parse(
      new Reporter(report).json(),
    )
    legacy.name = "Legacy report"
    delete legacy.logs
    delete legacy.runId
    delete legacy.schemaVersion
    delete legacy.timeoutMs
    legacy.assertions = []
    legacy.status = "unverified"
    importReport(window, JSON.stringify(legacy), "legacy.json")

    await vi.waitFor(() =>
      expect(window.document.querySelector("h1")?.textContent).toBe(
        "Legacy report",
      ),
    )
    expect(window.document.querySelector("#file-name")?.textContent).toBe(
      "legacy.json",
    )
    expect(window.document.querySelector("#overall-status")?.textContent).toBe(
      "Unverified",
    )
    expect(window.document.querySelector("#stats")?.textContent).toContain(
      "Unobserved",
    )
    expect(window.document.querySelector("#scenarios")?.textContent).toContain(
      "Not recorded",
    )
    expect(
      window.document.querySelector("#assertion-list")?.textContent,
    ).toContain("No assertions were recorded")
    expect(window.document.querySelector("#schema-version")?.textContent).toBe(
      "Unversioned report",
    )
    window.document
      .querySelector<HTMLButtonElement>('[data-kind="log"]')
      ?.click()
    expect(window.document.querySelector("#events")?.textContent).toContain(
      "Application logs were not recorded",
    )
  })

  it.each(["not JSON", '{"status":"passed"}', "future schema"])(
    "keeps the current report when an imported file is invalid: %s",
    async (invalid) => {
      const window = openReport()
      importReport(
        window,
        invalid === "future schema"
          ? JSON.stringify({ ...report, schemaVersion: 99 })
          : invalid,
      )
      await vi.waitFor(() =>
        expect(
          window.document.querySelector<HTMLElement>("#import-error")?.hidden,
        ).toBe(false),
      )
      expect(window.document.querySelector("h1")?.textContent).toBe(
        "Publication fallback",
      )
    },
  )

  it("shows timeout, request-budget, pending-work, and dropped-capture diagnostics", () => {
    const { document } = openReport({
      ...report,
      timeout: { code: "EXECUTION_TIMEOUT", timeoutMs: 30 },
      limit: {
        code: "MAX_CALLS_EXCEEDED",
        provider: "fixture",
        operation: "read",
        number: 4,
        maxCalls: 3,
      },
      droppedLogs: 4,
      droppedSpans: 2,
      execution: { status: "pending" },
    })
    expect(document.querySelector("#limits")?.textContent).toContain(
      "Execution deadline exceeded",
    )
    expect(document.querySelector("#limits")?.textContent).toContain(
      "Request budget exceeded",
    )
    expect(document.querySelector("#limits")?.textContent).toContain(
      "4 application logs were dropped",
    )
    expect(document.querySelector("#limits")?.textContent).toContain(
      "2 execution spans were dropped",
    )
    expect(document.querySelector("#execution-data")?.textContent).toContain(
      "had not settled",
    )
  })

  it("renders untrusted strings as text and cannot break out of embedded JSON", () => {
    const payload =
      '</script><script>window.injected = true</script><img src=x onerror="window.injected=true">'
    const window = openReport({
      ...report,
      name: payload,
      execution: { status: "returned", value: { content: payload } },
      assertions: [
        { name: payload, status: "failed", error: new Error(payload) },
      ],
      logs: [
        {
          ...report.logs[0],
          kind: "log",
          runId: report.runId,
          seq: 1,
          timestamp: Date.now(),
          startedAtMs: 0,
          name: payload,
          data: { content: payload },
        },
      ],
    })
    expect(window.document.querySelector("h1")?.textContent).toBe(payload)
    expect(Reflect.get(window, "injected")).toBeUndefined()
    expect(window.document.querySelectorAll("img")).toHaveLength(0)
    expect(window.document.querySelectorAll("script")).toHaveLength(2)
  })

  it("uses the JSON report's redaction and remains offline without external assets", () => {
    const html = new Reporter(report).html()
    const { document } = openReport()
    expect(html).not.toContain("private-credential")
    expect(html).toContain("[REDACTED]")
    expect(
      document.querySelectorAll("script[src],link[href],iframe,img"),
    ).toHaveLength(0)
    expect(
      document
        .querySelector('meta[http-equiv="Content-Security-Policy"]')
        ?.getAttribute("content"),
    ).toContain("connect-src 'none'")
  })

  it("rejects oversized HTML reports without changing JSON serialization", () => {
    const oversized = new Reporter({
      ...report,
      execution: { status: "returned", value: "x".repeat(10 * 1024 * 1024) },
    })
    expect(() => oversized.html()).toThrow("at most 10 MiB")
    expect(oversized.json()).toContain('"status": "returned"')
  })
})
