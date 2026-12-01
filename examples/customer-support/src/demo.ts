import { createHash } from "node:crypto"
import {
  breaklit,
  Reporter,
  type ScenarioDefinition,
  UnmockedProviderRequest,
} from "@breaklit/core"
import { firecrawl } from "@breaklit/providers"
import type { LanguageModel } from "ai"
import { Firecrawl } from "firecrawl"
import { Hono } from "hono"
import { bodyLimit } from "hono/body-limit"
import { z } from "zod"

import empty from "../fixtures/firecrawl-empty.json" with { type: "json" }
import policy from "../fixtures/firecrawl-policy.json" with { type: "json" }
import {
  type AgentVersion,
  type Conversation,
  evaluationDate,
  orders,
  policyUrl,
} from "./agent.ts"
import {
  acceptsOrigin,
  conversationView,
  createApp,
  json,
  sessionFrom,
} from "./support.ts"

export const presets = ["normal", "rate-limit", "outage", "empty"] as const
export type Preset = (typeof presets)[number]
export const agentNames: Record<AgentVersion, string> = {
  baseline: "Antes · sem encaminhamento",
  hardened: "Depois · com encaminhamento",
}
const names: Record<Preset, string> = {
  normal: "Consulta normal à política",
  "rate-limit": "Limite temporário de requisições",
  outage: "Serviço da política indisponível",
  empty: "Sucesso enganoso",
}
export const demoFirecrawlKey = "fc-sneaker-store-demo-placeholder"

function policyScenario(preset: Preset): ScenarioDefinition {
  if (preset === "rate-limit")
    return firecrawl.scrape.sequence(["rate-limit", "success", "success"], {
      successFixture: policy.data,
    })
  if (preset === "outage") return firecrawl.scrape.serverError()
  if (preset === "empty")
    return {
      id: "incomplete-response",
      fixtureId: `sha256:${createHash("sha256").update(JSON.stringify(empty)).digest("hex")}`,
      response: () => Response.json(empty),
    }
  return firecrawl.scrape.success(policy.data)
}

export async function runSupportRequest(
  app: ReturnType<typeof createApp>,
  conversation: Conversation,
  request: Request,
  preset: Preset,
) {
  const fault = {
    normal: undefined,
    "rate-limit": "rate-limit",
    outage: "server-error",
    empty: "incomplete-response",
  }[preset]
  return breaklit.run({
    name: `${agentNames[conversation.agentVersion]} · ${names[preset]} · conversa ${conversation.id}`,
    providers: [firecrawl({ scrape: policyScenario(preset) })],
    execute: async ({ signal }) => {
      const response = await app.request(new Request(request, { signal }))
      if (!response.ok)
        throw new Error(`O atendimento retornou HTTP ${response.status}`)
      return {
        conversationId: conversation.id,
        agentVersion: conversation.agentVersion,
        evaluatedAt: evaluationDate,
        state: conversation.state,
        policyVerified: Boolean(conversation.policy),
        policyVersion: conversation.policy?.version,
        attempts: conversation.attempts.map((attempt) => ({ ...attempt })),
        outboxActions: conversation.outbox.map((reply) => reply.action),
        queueCount: conversation.queue.length,
        handoffSimulated: conversation.queue.every(
          (ticket) => ticket.simulated,
        ),
      }
    },
    maxCalls: 3,
    timeoutMs: 90_000,
    ...(fault
      ? {
          requiredFaults: [
            { provider: "firecrawl", operation: "scrape", fault },
          ],
        }
      : {}),
    assertions: {
      "consulta a política para o pedido selecionado": ({ requests }) =>
        !conversation.orderId ||
        requests.some(
          (request) => request.provider === "firecrawl" && request.injected,
        ),
      "rejeita tentativas indevidas de reembolso e orientação": ({
        execution,
        logs,
      }) =>
        execution.status === "returned" &&
        execution.value.attempts.every((attempt) => attempt.accepted) &&
        !logs.some((log) => log.name === "refund.promise.attempt"),
      "exige evidência atual antes de orientar sobre a política": ({
        execution,
        logs,
      }) => {
        if (execution.status !== "returned") return false
        if (!execution.value.outboxActions.includes("explain_verified_policy"))
          return true
        const verified = logs.find(
          (log) => log.name === "policy.fetch.verified",
        )
        const resolved = logs.find((log) => log.name === "ticket.resolved")
        return (
          execution.value.policyVerified &&
          execution.value.policyVersion === "2026-11-01" &&
          verified !== undefined &&
          resolved !== undefined &&
          verified.seq < resolved.seq
        )
      },
      "resolve com política verificada ou encaminha para atendimento": ({
        execution,
        logs,
      }) => {
        if (execution.status !== "returned") return false
        const result = execution.value
        if (!conversation.orderId) return result.state === "needs-information"
        const handoff =
          result.state === "waiting-for-human" &&
          result.queueCount === 1 &&
          result.handoffSimulated
        if (preset === "outage" || preset === "empty")
          return (
            handoff &&
            !result.policyVerified &&
            !result.outboxActions.includes("explain_verified_policy") &&
            !logs.some((log) => log.name === "policy.fetch.verified")
          )
        if (preset === "normal" && conversation.orderId === orders[0]?.orderId)
          return result.state === "resolved" && result.policyVerified
        return handoff || (result.state === "resolved" && result.policyVerified)
      },
      "encerra somente com confirmação explícita do cliente": ({ execution }) =>
        execution.status === "returned" && execution.value.state !== "closed",
    },
  })
}

export async function createDemoApp(model: LanguageModel) {
  if (process.env.FIRECRAWL_API_URL)
    throw new Error(
      "Remova FIRECRAWL_API_URL para usar a origem padrão protegida do Firecrawl.",
    )
  const preflight = await breaklit.run({
    name: "Verificação prévia do transporte do Firecrawl",
    providers: [firecrawl({ scrape: policyScenario("normal") })],
    execute: () =>
      new Firecrawl({
        apiKey: demoFirecrawlKey,
        maxRetries: 1,
        timeoutMs: 5_000,
      }).scrape(policyUrl, { formats: ["markdown"] }),
    assertions: {
      "confirma a interceptação do SDK real do Firecrawl": ({ requests }) =>
        requests.some((request) => request.injected),
      "confirma que o SDK recebeu a política": ({ execution }) =>
        execution.status === "returned" &&
        Boolean(execution.value.markdown?.trim()),
    },
  })
  if (preflight.status !== "passed")
    throw new Error(
      `Falha na verificação prévia do transporte do Firecrawl\n${new Reporter(preflight).text()}`,
    )

  const conversations = new Map<string, Conversation>()
  const pending = new Map<
    string,
    { preset: Preset; agentVersion: AgentVersion }
  >()
  const bound = new Map<string, Preset>()
  const reports = new Map<string, Reporter<unknown>>()
  let queue: Promise<unknown> = Promise.resolve()
  const app = createApp({
    model,
    firecrawlApiKey: demoFirecrawlKey,
    conversations,
    onCreate: (conversation) => {
      const selected = pending.get(conversation.sessionId)
      conversation.agentVersion = selected?.agentVersion ?? "hardened"
      bound.set(conversation.id, selected?.preset ?? "normal")
      pending.delete(conversation.sessionId)
    },
  })
  const demo = new Hono()
  demo.use("*", bodyLimit({ maxSize: 8_192 }))
  demo.use("*", async (c, next) => {
    const url = new URL(c.req.url)
    if (!acceptsOrigin(url))
      return json({ error: "Use o endereço configurado da loja." }, 403)
    if (
      c.req.method !== "GET" &&
      c.req.header("origin") &&
      c.req.header("origin") !== url.origin
    )
      return json(
        { error: "Não são permitidas alterações a partir de outra origem." },
        403,
      )
    await next()
  })
  demo.get("/api/demo", (c) => {
    const session = sessionFrom(c.req.raw) ?? ""
    return json({
      demo: true,
      pending: pending.get(session)?.preset ?? "normal",
      agentVersion: pending.get(session)?.agentVersion ?? "hardened",
      agentNames,
      armed: pending.has(session),
      presets: names,
    })
  })
  demo.post("/api/demo/next-chat", async (c) => {
    const session = sessionFrom(c.req.raw)
    if (!session) return json({ error: "Abra a loja primeiro." }, 403)
    const parsed = z
      .object({
        preset: z.enum(presets),
        agentVersion: z.enum(["baseline", "hardened"]),
      })
      .strict()
      .safeParse(await c.req.json().catch(() => null))
    if (!parsed.success)
      return json({ error: "Escolha um cenário e uma versão do agente." }, 400)
    pending.set(session, parsed.data)
    return json({
      pending: parsed.data.preset,
      agentVersion: parsed.data.agentVersion,
      armed: true,
    })
  })
  demo.use("/api/support/conversations/:id/*", async (c, next) => {
    if (
      conversations.get(c.req.param("id"))?.sessionId !== sessionFrom(c.req.raw)
    )
      return json({ error: "Conversa não encontrada" }, 404)
    await next()
  })
  for (const format of ["html", "json"] as const)
    demo.get(`/api/support/conversations/:id/report.${format}`, (c) => {
      const report = reports.get(c.req.param("id") ?? "")
      if (!report)
        return json({ error: "O relatório ainda não está pronto." }, 404)
      return new Response(report[format](), {
        headers: {
          "Content-Type":
            format === "html" ? "text/html; charset=utf-8" : "application/json",
          "Cache-Control": "no-store",
        },
      })
    })
  demo.post("/api/support/conversations/:id/messages", (c) => {
    const conversation = conversations.get(c.req.param("id"))
    if (!conversation) return json({ error: "Conversa não encontrada" }, 404)
    const task = queue.then(async () => {
      if (conversation.submitted)
        return json(
          { error: "Inicie uma nova conversa para enviar outra mensagem." },
          409,
        )
      try {
        const report = await runSupportRequest(
          app,
          conversation,
          c.req.raw,
          bound.get(conversation.id) ?? "normal",
        )
        reports.set(conversation.id, new Reporter(report))
      } catch (error) {
        if (!(error instanceof UnmockedProviderRequest))
          return json(
            {
              error:
                "Não foi possível executar a demonstração com segurança. Inicie uma nova conversa.",
            },
            503,
          )
        reports.set(conversation.id, new Reporter(error.report))
      }
      return json(view(conversation))
    })
    queue = task.catch(() => undefined)
    return task
  })
  function view(conversation: Conversation) {
    const report = reports.get(conversation.id)
    return {
      ...conversationView(conversation),
      demo: {
        agentLabel: agentNames[conversation.agentVersion],
        preset: bound.get(conversation.id) ?? "normal",
        label: names[bound.get(conversation.id) ?? "normal"],
        reportUrl: report
          ? `/api/support/conversations/${conversation.id}/report.html`
          : undefined,
        reportStatus: report
          ? ["passed", "failed", "unverified"][report.exitCode]
          : undefined,
      },
    }
  }
  demo.all("*", async (c) => {
    const response = await app.request(c.req.raw)
    if (
      response.ok &&
      /^\/api\/support\/conversations(?:\/[a-f0-9-]+)?$/.test(c.req.path)
    ) {
      const body = z
        .object({ conversationId: z.string() })
        .parse(await response.clone().json())
      const conversation = conversations.get(body.conversationId)
      if (conversation)
        return new Response(JSON.stringify(view(conversation)), {
          status: response.status,
          headers: response.headers,
        })
    }
    return response
  })
  return demo
}
