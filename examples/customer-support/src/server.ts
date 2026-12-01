import { createOpenAI } from "@ai-sdk/openai"
import { serve } from "@hono/node-server"
import { Hono } from "hono"

import { createApp } from "./support.ts"

const app = new Hono()
let application: ReturnType<typeof createApplication> | undefined

app.all("*", async (c) => {
  application ??= createApplication()
  return (await application).fetch(c.req.raw)
})

export default app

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

async function createApplication() {
  const model = openAIModel()
  const demo =
    process.env.BREAKLIT_DEMO === "1" || process.argv.includes("--demo")
  if (
    demo &&
    (process.env.BREAKLIT_DEMO !== "1" ||
      (process.env.NODE_ENV === "production" && process.env.VERCEL !== "1"))
  )
    throw new Error(
      "O modo de demonstração exige BREAKLIT_DEMO=1 e hospedagem no Vercel ou ambiente local fora de produção.",
    )
  if (!demo && !process.env.FIRECRAWL_API_KEY?.trim())
    throw new Error(
      "Defina FIRECRAWL_API_KEY para o modo normal ou execute npm run demo para usar respostas locais da política.",
    )
  return demo
    ? await (await import("./demo.ts")).createDemoApp(model)
    : createApp({
        model,
        firecrawlApiKey: process.env.FIRECRAWL_API_KEY ?? "",
      })
}

if (import.meta.main) {
  application = createApplication()
  await application
  serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 4174 }, () =>
    console.log("The Sneaker Store: http://127.0.0.1:4174"),
  )
}
