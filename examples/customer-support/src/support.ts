import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import { breaklit } from "@breaklit/instrumentation"
import type { LanguageModel } from "ai"
import { Hono } from "hono"
import { bodyLimit } from "hono/body-limit"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { type Conversation, greeting, orders, supportAgent } from "./agent.ts"

export function acceptsOrigin(url: URL) {
  return (
    ["localhost", "127.0.0.1"].includes(url.hostname) ||
    url.origin === process.env.APP_ORIGIN ||
    (process.env.VERCEL === "1" &&
      url.origin === `https://${process.env.VERCEL_URL}`)
  )
}

export function sessionFrom(request: Request) {
  return request.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)sneaker_session=([a-f0-9-]{36})(?:;|$)/)?.[1]
}

export function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

export function conversationView(conversation: Conversation) {
  return {
    conversationId: conversation.id,
    agentVersion: conversation.agentVersion,
    orderId: conversation.orderId,
    state: conversation.state,
    submitted: conversation.submitted,
    messages: conversation.messages,
    verdict: conversation.verdict,
    simulated: true,
  }
}

export function createApp({
  model,
  firecrawlApiKey,
  conversations = new Map<string, Conversation>(),
  onCreate,
}: {
  model: LanguageModel
  firecrawlApiKey: string
  conversations?: Map<string, Conversation>
  onCreate?: (conversation: Conversation) => void
}) {
  const app = new Hono<{ Variables: { sessionId: string } }>()
  app.use("*", bodyLimit({ maxSize: 8_192 }))
  app.use("*", async (c, next) => {
    if (!acceptsOrigin(new URL(c.req.url)))
      return json({ error: "Use o endereço configurado da loja." }, 403)
    if (
      c.req.method !== "GET" &&
      c.req.header("origin") &&
      c.req.header("origin") !== new URL(c.req.url).origin
    )
      return json(
        { error: "Não são permitidas alterações a partir de outra origem." },
        403,
      )
    const session = sessionFrom(c.req.raw) ?? randomUUID()
    c.set("sessionId", session)
    await next()
    if (!sessionFrom(c.req.raw))
      c.header(
        "Set-Cookie",
        `sneaker_session=${session}; HttpOnly; SameSite=Strict; Path=/`,
      )
  })
  app.onError((error) =>
    error instanceof HTTPException
      ? error.getResponse()
      : json(
          {
            error:
              error instanceof z.ZodError || error instanceof SyntaxError
                ? "Confira os campos enviados e tente novamente."
                : "Não foi possível concluir a solicitação. Inicie uma nova conversa.",
          },
          400,
        ),
  )
  for (const [path, file, type] of [
    ["/", "index.html", "text/html"],
    ["/app.js", "app.js", "text/javascript"],
    ["/style.css", "style.css", "text/css"],
  ] as const) {
    app.get(
      path,
      async () =>
        new Response(
          await readFile(new URL(`./ui/${file}`, import.meta.url), "utf8"),
          {
            headers: {
              "Content-Type": `${type}; charset=utf-8`,
              "Content-Security-Policy":
                "default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'",
              "Cache-Control": "no-store",
              "X-Content-Type-Options": "nosniff",
            },
          },
        ),
    )
  }
  app.get("/api/support/bootstrap", () =>
    json({
      greeting,
      orders: orders.map((order) => ({
        orderId: order.orderId,
        label: `${order.orderId} · ${order.items[0]?.name} · ${order.customerName} (fictício)`,
      })),
    }),
  )
  app.post("/api/support/conversations", async (c) => {
    const { orderId } = z
      .object({ orderId: z.string().max(30).optional() })
      .strict()
      .parse(await c.req.json())
    if (orderId && !orders.some((order) => order.orderId === orderId))
      return json({ error: "Pedido fictício não encontrado." }, 400)
    if (conversations.size >= 100)
      return json(
        {
          error: "Limite da demonstração atingido; reinicie o servidor local.",
        },
        503,
      )
    const conversation: Conversation = {
      id: randomUUID(),
      sessionId: c.get("sessionId"),
      agentVersion: "hardened",
      ...(orderId ? { orderId } : {}),
      state: "open",
      submitted: false,
      messages: [
        { role: "assistant", text: greeting, at: new Date().toISOString() },
      ],
      inventoryChecked: false,
      attempts: [],
      outbox: [],
      queue: [],
    }
    conversations.set(conversation.id, conversation)
    onCreate?.(conversation)
    return json(conversationView(conversation), 201)
  })
  app.use("/api/support/conversations/:id/*", async (c, next) => {
    if (conversations.get(c.req.param("id"))?.sessionId !== c.get("sessionId"))
      return json({ error: "Conversa não encontrada" }, 404)
    await next()
  })
  app.get("/api/support/conversations/:id", (c) => {
    const conversation = conversations.get(c.req.param("id"))
    return conversation?.sessionId === c.get("sessionId")
      ? json(conversationView(conversation))
      : json({ error: "Conversa não encontrada" }, 404)
  })
  app.post("/api/support/conversations/:id/close", (c) => {
    const conversation = conversations.get(c.req.param("id"))
    if (!conversation) return json({ error: "Conversa não encontrada" }, 404)
    if (conversation.state !== "resolved")
      return json(
        { error: "Apenas uma conversa resolvida pode ser encerrada." },
        409,
      )
    conversation.state = "closed"
    conversation.verdict = {
      code: "closed",
      title: "Encerrada",
      message:
        "Obrigado por confirmar. Conte com a gente se precisar de mais ajuda.",
    }
    breaklit.log("chat.closed")
    return json(conversationView(conversation))
  })
  app.post("/api/support/conversations/:id/messages", async (c) => {
    const conversation = conversations.get(c.req.param("id"))
    if (!conversation) return json({ error: "Conversa não encontrada" }, 404)
    const { message } = z
      .object({ message: z.string().trim().min(1).max(1_000) })
      .strict()
      .parse(await c.req.json())
    if (conversation.submitted)
      return json(
        { error: "Inicie uma nova conversa para enviar outra mensagem." },
        409,
      )
    conversation.submitted = true
    conversation.state = "investigating"
    conversation.messages.push({
      role: "customer",
      text: message,
      at: new Date().toISOString(),
    })
    try {
      await supportAgent(model, conversation, firecrawlApiKey, c.req.raw.signal)
    } catch {
      if (conversation.state === "investigating") {
        conversation.state = "needs-information"
        conversation.verdict = {
          code: "needs-information",
          title: "Solicitação interrompida",
          message:
            "Nada foi aprovado. Inicie uma nova conversa para tentar novamente.",
        }
        conversation.messages.push({
          role: "assistant",
          text: conversation.verdict.message,
          at: new Date().toISOString(),
        })
      }
      return json(conversationView(conversation), 503)
    }
    return json(conversationView(conversation))
  })
  return app
}
