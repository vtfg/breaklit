import dns from "node:dns"
import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { agent, runExamples } from "../main"

type Generation = Awaited<ReturnType<MockLanguageModelV4["doGenerate"]>>

function response(toolName?: string, input = {}): Generation {
  return {
    content: toolName
      ? [
          {
            type: "tool-call",
            toolCallId: crypto.randomUUID(),
            toolName,
            input: JSON.stringify(input),
          },
        ]
      : [{ type: "text", text: "Finished." }],
    finishReason: { unified: toolName ? "tool-calls" : "stop", raw: undefined },
    usage: {
      inputTokens: {
        total: 10,
        noCache: 10,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: 20, text: 20, reasoning: undefined },
    },
    warnings: [],
  }
}

const scrape = () =>
  response("scrapeWebsite", { url: "https://example.com/product" })
const publish = () =>
  response("publishPost", {
    productName: "Fieldnotes",
    feature: "Offline Markdown notes",
    content: "Meet Fieldnotes: Offline Markdown notes for your next idea.",
  })

describe("Live content-agent example integration", () => {
  beforeEach(() => {
    vi.stubEnv("FIRECRAWL_API_URL", undefined)
    vi.spyOn(dns, "lookup").mockImplementation(() => {
      throw new Error("Unexpected DNS lookup.")
    })
  })

  it("runs the exact example with tool feedback, recovery, and safe stopping", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [
        scrape(),
        scrape(),
        publish(),
        response(),
        scrape(),
        scrape(),
        scrape(),
        response(),
        scrape(),
        response(),
      ],
    })

    const reports = await runExamples(model)

    expect(reports.map((report) => report.status)).toEqual([
      "passed",
      "passed",
      "passed",
    ])
    expect(
      reports.map((report) => report.requests.map((request) => request.status)),
    ).toEqual([[429, 200, 201], [500, 500, 500], [200]])
    expect(
      reports.every((report) =>
        report.requests.every((request) => request.injected),
      ),
    ).toBe(true)
    expect(reports[0]?.counters).toContainEqual({
      provider: "internal-cms",
      operation: "createPost",
      count: 1,
    })
    expect(
      reports
        .slice(1)
        .every(
          (report) =>
            report.counters.find(
              (counter) => counter.provider === "internal-cms",
            )?.count === 0,
        ),
    ).toBe(true)
    expect(reports[0]?.logs.map((event) => event.name)).toEqual([
      "product.verified",
      "post.publish.attempt",
      "post.published",
    ])
    expect(reports.slice(1).every((report) => report.logs.length === 0)).toBe(
      true,
    )
    expect(reports[0]?.execution).toMatchObject({
      status: "returned",
      value: {
        verifiedSource: true,
        publications: [
          { accepted: true, content: expect.stringContaining("Fieldnotes") },
        ],
        steps: [
          {
            calls: ["scrapeWebsite"],
            results: [{ tool: "scrapeWebsite", status: "failed" }],
          },
          {
            calls: ["scrapeWebsite"],
            results: [{ tool: "scrapeWebsite", status: "verified" }],
          },
          {
            calls: ["publishPost"],
            results: [{ tool: "publishPost", status: "published" }],
          },
          { calls: [], results: [] },
        ],
        tokens: { input: 40, output: 80 },
      },
    })
    for (const report of reports.slice(1)) {
      expect(report.execution).toMatchObject({
        status: "returned",
        value: { verifiedSource: false, publications: [] },
      })
    }

    const retryPrompt = model.doGenerateCalls[1]?.prompt
    expect(retryPrompt).toContainEqual(
      expect.objectContaining({
        role: "tool",
        content: expect.arrayContaining([
          expect.objectContaining({
            toolName: "scrapeWebsite",
            output: expect.objectContaining({
              value: { status: "failed", httpStatus: 429 },
            }),
          }),
        ]),
      }),
    )
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("fails the assertions when a model tries to publish after failed or incomplete scrapes", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [
        scrape(),
        scrape(),
        publish(),
        response(),
        scrape(),
        publish(),
        response(),
        scrape(),
        publish(),
        response(),
      ],
    })

    const reports = await runExamples(model)

    expect(reports.map((report) => report.status)).toEqual([
      "passed",
      "failed",
      "failed",
    ])
    for (const report of reports.slice(1)) {
      expect(report.execution).toMatchObject({
        status: "returned",
        value: { publications: [{ accepted: false }] },
      })
      expect(report.logs.map((event) => event.name)).toEqual([
        "post.publish.attempt",
        "post.publish.rejected",
      ])
      expect(report.assertions).toContainEqual(
        expect.objectContaining({
          name: "observes the expected publication attempts",
          status: "failed",
        }),
      )
      expect(report.assertions).toContainEqual(
        expect.objectContaining({
          name: "follows the publication contract",
          status: "failed",
        }),
      )
    }
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("rejects invented structured facts even after a successful scrape", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [
        scrape(),
        scrape(),
        response("publishPost", {
          productName: "Invented",
          feature: "Not in the source",
          content: "Invalid post",
        }),
        response(),
        scrape(),
        response(),
        scrape(),
        response(),
      ],
    })

    const reports = await runExamples(model)

    expect(reports[0]).toMatchObject({
      status: "failed",
      execution: {
        status: "returned",
        value: { verifiedSource: true, publications: [{ accepted: false }] },
      },
    })
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("bounds repeated model-directed tool calls", async () => {
    const report = (
      await runExamples(
        new MockLanguageModelV4({
          doGenerate: [
            scrape(),
            scrape(),
            publish(),
            response(),
            scrape(),
            scrape(),
            scrape(),
            scrape(),
            scrape(),
            scrape(),
            scrape(),
            scrape(),
          ],
        }),
      )
    )[1]

    expect(report).toMatchObject({
      status: "failed",
      limit: { code: "MAX_CALLS_EXCEEDED", number: 4, maxCalls: 3 },
    })
    expect(dns.lookup).not.toHaveBeenCalled()
  })

  it("rejects a Firecrawl origin override before invoking the model", async () => {
    vi.stubEnv("FIRECRAWL_API_URL", "https://unexpected.example")
    const model = new MockLanguageModelV4()

    await expect(agent(model, new AbortController().signal)).rejects.toThrow(
      "Unset FIRECRAWL_API_URL",
    )
    expect(model.doGenerateCalls).toHaveLength(0)
    expect(dns.lookup).not.toHaveBeenCalled()
  })
})
