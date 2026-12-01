import { createOpenAI } from "@ai-sdk/openai"
import { serve } from "@hono/node-server"

import { createApp } from "./app.ts"

export function openAIModel() {
  if (!process.env.OPENAI_API_KEY?.trim())
    throw new Error(
      "Defina OPENAI_API_KEY no arquivo .env ignorado pelo Git deste projeto.",
    )
  return createOpenAI({
    baseURL: "https://api.openai.com/v1",
    fetch: (input, init) => fetch(input, { ...init, redirect: "error" }),
  })(process.env.OPENAI_MODEL || "gpt-6.2-sol")
}

if (import.meta.main) {
  const model = openAIModel()
  const demo = process.argv.includes("--demo")
  if (
    demo &&
    (process.env.BREAKLIT_DEMO !== "1" || process.env.NODE_ENV === "production")
  )
    throw new Error(
      "O modo de demonstração exige BREAKLIT_DEMO=1 e não pode ser executado em produção.",
    )
  if (!demo && !process.env.FIRECRAWL_API_KEY?.trim())
    throw new Error(
      "Defina FIRECRAWL_API_KEY para o modo normal ou execute npm run demo para usar respostas locais da política.",
    )
  const app = demo
    ? await (await import("./demo.ts")).createDemoApp(model)
    : createApp({
        model,
        firecrawlApiKey: process.env.FIRECRAWL_API_KEY ?? "",
      })
  serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 4174 }, () =>
    console.log("The Sneaker Store: http://127.0.0.1:4174"),
  )
}
