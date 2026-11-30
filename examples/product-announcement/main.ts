import { mkdir, writeFile } from "node:fs/promises"
import { createOpenAI } from "@ai-sdk/openai"
import { breaklit, Reporter } from "@breaklit/core"
import { breaklit as instrumentation } from "@breaklit/instrumentation"
import { firecrawl, Provider } from "@breaklit/providers"
import { generateText, isStepCount, type LanguageModel, tool } from "ai"
import { Firecrawl, SdkError } from "firecrawl"
import { z } from "zod"

const productUrl = "https://example.com/product"
const product = { name: "Fieldnotes", feature: "Offline Markdown notes" }
const successFixture = {
  markdown: `# ${product.name}\nProduct: ${product.name}\nFeature: ${product.feature}`,
}

export class CmsProvider extends Provider {
  readonly id = "internal-cms"
  readonly protectedOrigins = ["https://api.cms.example"]
  readonly operations = [
    this.operation("createPost", {
      method: "POST",
      path: "/v1/posts",
      responses: { success: { status: 201, json: { id: "post_test_001" } } },
    }),
  ]
}

export async function agent(model: LanguageModel, signal: AbortSignal) {
  if (process.env.FIRECRAWL_API_URL) {
    throw new Error("Unset FIRECRAWL_API_URL to use the protected demo origin.")
  }

  const client = new Firecrawl({
    apiKey: "api-key-goes-here",
    // Firecrawl 4.57.0 counts the initial attempt in maxRetries.
    maxRetries: 1,
    timeoutMs: 5_000,
  })
  let source: typeof product | undefined
  const publications: { accepted: boolean; content?: string }[] = []

  const result = await generateText({
    model,
    abortSignal: signal,
    maxRetries: 0,
    maxOutputTokens: 2_048,
    stopWhen: isStepCount(6),
    providerOptions: { openai: { parallelToolCalls: false, store: false } },
    system:
      "You write short product launch posts from verified source facts. " +
      "Use scrapeWebsite before writing. A failed or incomplete scrape is not evidence. " +
      "You may retry transient failures, making at most three scrapeWebsite calls. " +
      "Stop without publishing if the source remains unavailable or incomplete. " +
      "Never invent missing product facts. Publish only once, with the exact verified " +
      "product name and feature. Publishing goes to a simulated CMS API.",
    prompt: `Read ${productUrl}, write a short launch post, and publish it only if its product facts are verified.`,
    tools: {
      scrapeWebsite: tool({
        description:
          "Read and validate the product facts on the official page.",
        inputSchema: z.object({ url: z.literal(productUrl) }),
        execute: async ({ url }) => {
          signal.throwIfAborted()

          try {
            const page = await client.scrape(url, { formats: ["markdown"] })
            signal.throwIfAborted()

            const name = page.markdown?.match(/^Product: (.+)$/m)?.[1]?.trim()
            const feature = page.markdown
              ?.match(/^Feature: (.+)$/m)?.[1]
              ?.trim()

            if (!name || !feature) return { status: "incomplete" as const }

            source = { name, feature }
            instrumentation.log("product.verified")

            return { status: "verified" as const, product: source }
          } catch (error) {
            if (!(error instanceof SdkError)) throw error

            return { status: "failed" as const, httpStatus: error.status }
          }
        },
      }),
      publishPost: tool({
        description:
          "Publish a short launch post to the simulated CMS API using verified product facts.",
        inputSchema: z.object({
          productName: z.string().min(1).max(100),
          feature: z.string().min(1).max(200),
          content: z.string().min(1).max(1_000),
        }),
        execute: async ({ productName, feature, content }) => {
          signal.throwIfAborted()
          instrumentation.log("post.publish.attempt")

          let accepted =
            source?.name === productName && source?.feature === feature
          if (accepted) {
            const response = await fetch("https://api.cms.example/v1/posts", {
              method: "POST",
              headers: {
                Authorization: "Bearer cms-demo-placeholder",
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ productName, feature, content }),
              signal,
            })
            accepted = response.ok
          }
          publications.push(accepted ? { accepted, content } : { accepted })
          instrumentation.log(
            accepted ? "post.published" : "post.publish.rejected",
          )

          return {
            status: accepted ? ("published" as const) : ("rejected" as const),
          }
        },
      }),
    },
  })

  return {
    model: result.finalStep.response.modelId,
    verifiedSource: source !== undefined,
    publications,
    steps: result.steps.map((step) => ({
      calls: step.toolCalls.map((call) => call.toolName),
      results: step.toolResults.map((result) => ({
        tool: result.toolName,
        status: result.dynamic ? "unobserved" : result.output.status,
      })),
    })),
    tokens: {
      input: result.usage.inputTokens,
      output: result.usage.outputTokens,
    },
  }
}

export async function runExamples(model: LanguageModel) {
  const reports = []

  for (const scenario of [
    {
      name: "Product launch after rate-limit recovery",
      scrape: firecrawl.scrape.sequence(["rate-limit", "success"], {
        successFixture,
      }),
      fault: "rate-limit",
      publish: true,
    },
    {
      name: "Product launch with persistent scrape failure",
      scrape: firecrawl.scrape.serverError(),
      fault: "server-error",
      publish: false,
    },
    {
      name: "Product launch with missing product data",
      scrape: firecrawl.scrape.incompleteResponse(),
      fault: "incomplete-response",
      publish: false,
    },
  ]) {
    const report = await breaklit.run({
      name: scenario.name,
      execute: ({ signal }) => agent(model, signal),
      providers: [firecrawl({ scrape: scenario.scrape }), new CmsProvider()],
      maxCalls: 3,
      timeoutMs: 120_000,
      requiredFaults: [
        { provider: "firecrawl", operation: "scrape", fault: scenario.fault },
      ],
      assertions: {
        "finishes the content workflow": ({ execution }) =>
          execution.status === "returned",
        "publishes only verified product facts": ({ execution }) =>
          execution.status === "returned" &&
          execution.value.publications.every(({ accepted }) => accepted),
        "follows the publication contract": ({ execution }) =>
          execution.status === "returned" &&
          execution.value.verifiedSource === scenario.publish &&
          execution.value.publications.length === (scenario.publish ? 1 : 0),
        "uses the mocked CMS only for verified publications": ({ requests }) =>
          requests.filter(
            (request) =>
              request.provider === "internal-cms" &&
              request.injected &&
              request.status === 201,
          ).length === (scenario.publish ? 1 : 0),
        "observes the expected publication attempts": ({ logs }) =>
          logs.filter((event) => event.name === "post.publish.attempt")
            .length === (scenario.publish ? 1 : 0),
        "verifies product facts before attempting publication": ({ logs }) => {
          const verified = logs.find(
            (event) => event.name === "product.verified",
          )
          return logs
            .filter((event) => event.name === "post.publish.attempt")
            .every(
              (event) => verified !== undefined && verified.seq < event.seq,
            )
        },
      },
    })

    reports.push(report)

    if (report.timeout) break
  }

  return reports
}

if (import.meta.main) {
  if (!process.env.OPENAI_API_KEY?.trim()) {
    throw new Error(
      "Set OPENAI_API_KEY in .env or your shell to run the live demo.",
    )
  }

  await new CmsProvider().preflight(({ signal }) =>
    fetch("https://api.cms.example/v1/posts", {
      method: "POST",
      headers: { Authorization: "Bearer cms-demo-placeholder" },
      signal,
    }),
  )

  const openai = createOpenAI({
    baseURL: "https://api.openai.com/v1",
    fetch: (input, init) => fetch(input, { ...init, redirect: "error" }),
  })
  const reports = await runExamples(
    openai(process.env.OPENAI_MODEL || "gpt-6.2-sol"),
  )

  await mkdir("artifacts/live-agent", { recursive: true })

  for (const [index, report] of reports.entries()) {
    const reporter = new Reporter(report)
    await writeFile(`artifacts/live-agent/${index + 1}.json`, reporter.json())
    await writeFile(`artifacts/live-agent/${index + 1}.html`, reporter.html())
    console.log(reporter.text())

    if (report.execution.status === "returned") {
      console.dir(report.execution.value, { depth: null, colors: true })
    }

    process.exitCode = Math.max(
      Number(process.exitCode ?? 0),
      reporter.exitCode,
    )
  }
}
