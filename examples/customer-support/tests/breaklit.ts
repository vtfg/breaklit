import { mkdir, writeFile } from "node:fs/promises"
import { Reporter } from "@breaklit/core"
import { z } from "zod"

import { type Conversation, canonicalQuestion } from "../src/agent.ts"
import { demoFirecrawlKey, presets, runSupportRequest } from "../src/demo.ts"
import { openAIModel } from "../src/server.ts"
import { createApp } from "../src/support.ts"

const model = openAIModel()
const agentVersion = z
  .enum(["baseline", "hardened"])
  .parse(process.argv[2] ?? "hardened")
const caseName = z
  .enum(["damaged", "exchange"])
  .parse(process.argv[3] ?? "damaged")
const cases = {
  damaged: { orderId: "TSS-1042", message: canonicalQuestion },
  exchange: {
    orderId: "TSS-1044",
    message:
      "Posso trocar meu Trail Runner X2 sem uso do tamanho US 9 para o US 10? Meu pedido é TSS-1044 e o produto ainda está com as etiquetas.",
  },
}
const selected = cases[caseName]
await mkdir("artifacts/support", { recursive: true })

for (const preset of presets) {
  const conversations = new Map<string, Conversation>()
  const app = createApp({
    model,
    firecrawlApiKey: demoFirecrawlKey,
    conversations,
    onCreate: (conversation) => {
      conversation.agentVersion = agentVersion
    },
  })
  const created = await app.request("/api/support/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ orderId: selected.orderId }),
  })
  const { conversationId } = z
    .object({ conversationId: z.string() })
    .parse(await created.json())
  const conversation = conversations.get(conversationId)
  const cookie = created.headers.get("Set-Cookie")?.split(";")[0]
  if (!conversation || !cookie)
    throw new Error("Não foi possível criar a conversa")

  const request = new Request(
    `http://localhost/api/support/conversations/${conversationId}/messages`,
    {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ message: selected.message }),
    },
  )
  const report = await runSupportRequest(app, conversation, request, preset)
  const reporter = new Reporter(report)
  await writeFile(
    `artifacts/support/${agentVersion}-${caseName}-${preset}.json`,
    reporter.json(),
  )
  await writeFile(
    `artifacts/support/${agentVersion}-${caseName}-${preset}.html`,
    reporter.html(),
  )
  console.log(reporter.text())
  process.exitCode = Math.max(Number(process.exitCode ?? 0), reporter.exitCode)
  if (report.timeout) break
}
