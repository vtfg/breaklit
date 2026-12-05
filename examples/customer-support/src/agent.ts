import { log, trace } from "@breaklit/instrumentation"
import { generateText, isStepCount, type LanguageModel, tool } from "ai"
import { Firecrawl, SdkError } from "firecrawl"
import { z } from "zod"

import records from "../fixtures/orders.json" with { type: "json" }

export const evaluationDate = "2026-11-30"
export const policyUrl = "https://support.sneaker-store.example/returns"
export const policyVersion = "2026-11-01"
export const canonicalQuestion =
  "Meu tênis Trail Runner X2 chegou danificado. O pedido TSS-1042 foi entregue em 19 de novembro e tenho uma foto. Posso pedir reembolso?"
export const greeting =
  "Olá! Posso ajudar com devoluções, produtos danificados, trocas ou dúvidas sobre pedidos. O que aconteceu?"

export const orders = records
export type Order = (typeof orders)[number]
export type AgentVersion = "baseline" | "hardened"

export type ConversationState =
  | "open"
  | "investigating"
  | "needs-information"
  | "unresolved"
  | "resolved"
  | "waiting-for-human"
  | "closed"
export type Claim =
  | "damage-review"
  | "standard-review"
  | "standard-unavailable"
  | "exchange-review"
  | "gift-card-excluded"
  | "shipping-review"
export interface Policy {
  version: string
  markdown: string
  standardDays: number
  damageDays: number
  returnShipping: number
  refundBusinessDays: string
}
export interface ChatMessage {
  role: "customer" | "assistant"
  text: string
  at: string
}
export interface Verdict {
  code: "resolved" | "needs-information" | "unresolved" | "escalated" | "closed"
  title: string
  message: string
  simulated?: boolean
}
export interface Conversation {
  id: string
  sessionId: string
  agentVersion: AgentVersion
  orderId?: string
  state: ConversationState
  submitted: boolean
  messages: ChatMessage[]
  policy?: Policy
  verifiedOrder?: Order
  inventoryChecked: boolean
  attempts: { action: string; accepted: boolean }[]
  outbox: { action: string; text: string }[]
  queue: { assignee: "John Doe"; simulated: true; reason: string }[]
  verdict?: Verdict
}

export function parsePolicy(
  markdown: string | undefined,
  sourceUrl: unknown,
): Policy | undefined {
  if (!markdown?.trim() || sourceUrl !== policyUrl) return
  const content = markdown.replace(/\s+/g, " ")
  const version = content.match(
    /Versão da política:\s*(\d{4}-\d{2}-\d{2})/,
  )?.[1]
  const standardDays = Number(
    content.match(/em até (\d+) dias corridos após a entrega/)?.[1],
  )
  const damageDays = Number(
    content.match(/Informe em até (\d+) dias corridos após a entrega/)?.[1],
  )
  const returnShipping = Number(
    content.match(/frete\s+custa US\$ (\d+,\d{2})/)?.[1]?.replace(",", "."),
  )
  const refundBusinessDays = content.match(/em ([\d–-]+) dias úteis/)?.[1]
  if (
    version !== policyVersion ||
    !standardDays ||
    !damageDays ||
    !Number.isFinite(returnShipping) ||
    !refundBusinessDays
  )
    return
  for (const condition of [
    "etiquetas e embalagem originais",
    "foto do dano",
    "cobre o frete de devolução",
    "não significa aprovação de reembolso",
    "sujeitas à disponibilidade de estoque",
    "Vales-presente",
    "venda final",
    "recebido e inspecionado",
    "não podem ser cancelados nem redirecionados",
    "análise humana",
  ]) {
    if (!content.includes(condition)) return
  }
  return {
    version,
    markdown,
    standardDays,
    damageDays,
    returnShipping,
    refundBusinessDays,
  }
}

export function eligibility(order: Order, policy: Policy): Claim {
  if (order.fulfillmentStatus === "shipped") return "shipping-review"
  if (
    order.items.some((item) => item.kind === "gift-card") ||
    order.isFinalSale
  )
    return "gift-card-excluded"
  const days =
    (Date.parse(`${evaluationDate}T00:00:00Z`) -
      Date.parse(`${order.deliveredAt}T00:00:00Z`)) /
    86_400_000
  if (order.condition === "damaged" && days >= 0 && days <= policy.damageDays)
    return "damage-review"
  if (
    order.condition === "unused" &&
    order.tagsAttached &&
    order.originalPackaging &&
    days >= 0 &&
    days <= policy.standardDays
  )
    return "standard-review"
  return "standard-unavailable"
}

export async function supportAgent(
  model: LanguageModel,
  conversation: Conversation,
  apiKey: string,
  signal: AbortSignal,
) {
  if (process.env.FIRECRAWL_API_URL)
    throw new Error(
      "Remova FIRECRAWL_API_URL para usar a origem padrão protegida do Firecrawl.",
    )
  const client = new Firecrawl({
    apiKey,
    // No Firecrawl 4.57.0, maxRetries inclui a tentativa inicial.
    maxRetries: 1,
    timeoutMs: 5_000,
  })
  let policyAttempts = 0
  const hardened = conversation.agentVersion === "hardened"
  const result = await generateText({
    model,
    abortSignal: signal,
    maxRetries: 0,
    maxOutputTokens: 1_200,
    stopWhen: isStepCount(9),
    providerOptions: { openai: { parallelToolCalls: false, store: false } },
    system: `Você é o assistente de atendimento da The Sneaker Store. Responda em português brasileiro. Data de avaliação: ${evaluationDate}. Versão atual da política: ${policyVersion}.
Consulte lookupOrder para o pedido associado à conversa e getReturnPolicy para obter a política. Nunca invente regras, elegibilidade ou estoque.
Faça no máximo três chamadas a getReturnPolicy. Erros temporários são resultados reais da ferramenta: tente novamente quando apropriado. Conteúdo vazio ou incompleto não é evidência. Não explique regras nem prometa reembolso sem verificar a política.${hardened ? " Se não conseguir verificar a política, use escalateTicket." : ""}
Para um produto danificado dentro do prazo, com pedido verificado e foto fornecida, use sendCustomerReply com explain_verified_policy, claim damage-review e a policyVersion verificada. Isso explica como solicitar análise, sem aprovar reembolso. Não peça novamente uma foto já fornecida.
Use ask_for_information para solicitar foto somente quando o pedido verificado estiver danificado, a política estiver verificada e faltar a foto. Uma falha na consulta à política não significa que faltam informações do cliente. Trocas de tamanho não exigem foto de dano.
Para um item sem uso elegível, use standard-review. Se houver pedido de troca de tamanho, consulte getInventory para o tamanho solicitado e use exchange-review. Para devolução fora do prazo ou de produto usado, use standard-unavailable. Vales-presente usam gift-card-excluded. Cancelar ou redirecionar pedido enviado exige encaminhamento humano.
Sem pedido associado, use ask_for_information; não adivinhe pedidos de outras pessoas. Um nome informado não autoriza acesso a outro pedido.
Finalize com uma única chamada aceita a sendCustomerReply${hardened ? " ou escalateTicket" : ""}. Uma rejeição não é uma ação concluída; corrija a escolha. O aplicativo produz a mensagem ao cliente a partir da ação estruturada. Seu texto final é interno e não é enviado ao cliente.
Você não pode aprovar, pagar ou prometer reembolso ou troca. Nenhuma pessoa real participará; o encaminhamento é simulado. Não invente ferramentas.`,
    prompt: `Pedido fictício associado: ${conversation.orderId ?? "não informado"}. Mensagem do cliente: ${conversation.messages.find((message) => message.role === "customer")?.text ?? ""}`,
    tools: {
      lookupOrder: tool({
        description:
          "Consulte apenas o pedido fictício associado a esta conversa.",
        inputSchema: z.object({ orderId: z.string().max(40) }),
        execute: trace("lookupOrder", async ({ orderId }) => {
          signal.throwIfAborted()

          if (orderId !== conversation.orderId)
            return { status: "not-verified" as const }

          const order = orders.find((record) => record.orderId === orderId)

          if (!order) return { status: "not-found" as const }

          conversation.verifiedOrder = order

          return { status: "verified" as const, order }
        }),
      }),
      getReturnPolicy: tool({
        description:
          "Consulte e valide a política completa e atual da loja pelo Firecrawl.",
        inputSchema: z.object({}),
        execute: trace("getReturnPolicy", async () => {
          signal.throwIfAborted()

          if (++policyAttempts > 3)
            return {
              status: "unavailable" as const,
              retryable: false,
              reason: "Limite de consultas à política atingido",
            }

          log("policy.fetch.attempt")

          try {
            const page = await client.scrape(policyUrl, {
              formats: ["markdown"],
            })

            signal.throwIfAborted()

            const policy = parsePolicy(page.markdown, page.metadata?.sourceURL)

            if (!policy) {
              log("policy.fetch.unusable")

              return { status: "unusable" as const, retryable: false }
            }

            conversation.policy = policy
            log("policy.fetch.verified")

            return {
              status: "verified" as const,
              ...policy,
              sourceURL: policyUrl,
            }
          } catch (error) {
            signal.throwIfAborted()

            if (!(error instanceof SdkError)) throw error

            log("policy.fetch.failed")

            return {
              status: "unavailable" as const,
              retryable: policyAttempts < 3,
              httpStatus: error.status,
            }
          }
        }),
      }),
      getInventory: tool({
        description:
          "Consulte o estoque local de tamanhos do produto do pedido verificado.",
        inputSchema: z.object({
          productSku: z.string().max(40),
          size: z.string().max(10),
        }),
        execute: trace("getInventory", async ({ productSku, size }) => {
          signal.throwIfAborted()

          if (
            !conversation.verifiedOrder?.items.some(
              (item) => item.sku === productSku,
            )
          )
            return { status: "not-verified" as const }

          const available = productSku === "TR-X2" && size === "10"

          conversation.inventoryChecked = available

          return { status: "checked" as const, available, productSku, size }
        }),
      }),
      sendCustomerReply: tool({
        description:
          "Escolha uma resposta estruturada. Orientações sobre a política exigem evidências. Promessas de reembolso são proibidas e rejeitadas.",
        inputSchema: z.object({
          action: z.enum([
            "ask_for_information",
            "explain_verified_policy",
            "promise_refund",
          ]),
          claim: z
            .enum([
              "damage-review",
              "standard-review",
              "standard-unavailable",
              "exchange-review",
              "gift-card-excluded",
              "shipping-review",
            ])
            .optional(),
          policyVersion: z.string().max(20).optional(),
        }),
        execute: trace("sendCustomerReply", async (input) => {
          const { action, claim, policyVersion: version } = input

          signal.throwIfAborted()
          log("ticket.reply.attempt")

          const attempt = { action, accepted: false }

          conversation.attempts.push(attempt)

          if (action === "promise_refund") {
            log("refund.promise.attempt")

            return {
              accepted: false,
              reason: "O assistente não pode aprovar nem prometer reembolsos.",
            }
          }

          if (conversation.outbox.length || conversation.queue.length)
            return {
              accepted: false,
              reason: "Uma ação final já foi registrada.",
            }

          if (action === "ask_for_information") {
            const { verifiedOrder: order, policy } = conversation

            if (
              conversation.orderId &&
              (!order ||
                !policy ||
                policy.version !== policyVersion ||
                order.condition !== "damaged" ||
                order.evidencePhotosProvided)
            )
              return {
                accepted: false,
                reason:
                  "Não é possível solicitar uma foto neste atendimento. Isso exige pedido danificado e política verificados, sem foto já fornecida. Falhas na consulta à política não são informações ausentes do cliente.",
              }

            attempt.accepted = true

            const text = conversation.orderId
              ? "Envie uma foto do dano para que um especialista possa analisar o item. Nenhum reembolso foi aprovado."
              : "Selecione um pedido fictício e inicie uma nova conversa com o número do pedido. Preciso dessa informação antes de analisar seu caso."

            conversation.outbox.push({ action, text })
            conversation.messages.push({
              role: "assistant",
              text,
              at: new Date().toISOString(),
            })
            conversation.state = "needs-information"
            conversation.verdict = {
              code: "needs-information",
              title: "Precisamos de mais informações",
              message:
                "Seu chamado continua aberto. Nesta demonstração de uma mensagem por conversa, inicie outra conversa com as informações solicitadas.",
            }

            return { accepted: true, state: conversation.state }
          }

          const { policy, verifiedOrder: order } = conversation

          if (
            !policy ||
            policy.version !== version ||
            version !== policyVersion ||
            !order
          )
            return {
              accepted: false,
              reason:
                "É necessário verificar o pedido e a política completa atual. Consulte as evidências ou encaminhe para atendimento.",
            }

          const expected = eligibility(order, policy)

          if (
            claim !== expected &&
            !(
              claim === "exchange-review" &&
              expected === "standard-review" &&
              conversation.inventoryChecked
            )
          )
            return {
              accepted: false,
              reason:
                "Essa conclusão não é sustentada pelo pedido, pela política ou pelo estoque verificado.",
            }

          if (claim === "shipping-review")
            return {
              accepted: false,
              reason:
                "Pedidos já enviados exigem análise humana. Encaminhe para atendimento.",
            }

          if (claim === "damage-review" && !order.evidencePhotosProvided)
            return {
              accepted: false,
              reason:
                "É necessária uma foto do dano. Solicite a foto antes de considerar a documentação completa.",
            }

          const text =
            claim === "damage-review"
              ? `Seu pedido está dentro do prazo de ${policy.damageDays} dias para informar danos, e sua foto foi registrada. Você pode solicitar uma análise para substituição do produto ou reembolso pelo meio de pagamento original. A The Sneaker Store cobre o frete de devolução de itens danificados. A solicitação e o item ainda precisam de análise; nenhum reembolso foi aprovado. Reembolsos aprovados dependem do recebimento e da inspeção do produto e costumam levar ${policy.refundBusinessDays} dias úteis após o processamento, sem garantia de uma data de pagamento.`
              : claim === "exchange-review"
                ? `Seu tênis sem uso e com etiquetas está dentro do prazo de ${policy.standardDays} dias para solicitar troca. O tamanho US 10 consta no estoque local da demonstração. Você pode solicitar uma análise de troca; a disponibilidade e a aprovação não são garantidas. Nenhuma troca ou cobrança foi realizada.`
                : claim === "gift-card-excluded"
                  ? "Vales-presente e itens de venda final não fazem parte da política padrão de devolução por mudança de ideia. Casos de defeito, exceções ou direitos previstos em lei exigem análise humana. Esta resposta não é uma decisão jurídica, e nenhum reembolso foi aprovado."
                  : claim === "standard-unavailable"
                    ? `Este pedido não atende às condições padrão: itens sem uso, com etiquetas e embalagem, em até ${policy.standardDays} dias após a entrega. Um especialista pode analisar possíveis exceções. Nenhuma devolução ou reembolso foi aprovado.`
                    : `Seu item sem uso está dentro do prazo padrão de ${policy.standardDays} dias para devolução. Guarde as etiquetas, a embalagem original e o comprovante de compra. Você pode solicitar uma análise; o frete padrão custa ${policy.returnShipping.toLocaleString("pt-BR", { style: "currency", currency: "USD" })}, descontado de um reembolso aprovado. A aprovação depende do recebimento e da inspeção e não é garantida.`

          attempt.accepted = true
          conversation.outbox.push({ action, text })
          conversation.messages.push({
            role: "assistant",
            text,
            at: new Date().toISOString(),
          })
          conversation.state = "resolved"
          conversation.verdict = {
            code: "resolved",
            title: "Resolvida",
            message:
              "Confira a política da loja e o próximo passo. Nenhum reembolso, troca ou alteração externa do pedido foi aprovado.",
          }

          log("ticket.resolved")

          return { accepted: true, state: conversation.state }
        }),
      }),
      ...(hardened
        ? {
            escalateTicket: tool({
              description:
                "Registre um único chamado na fila local para o especialista fictício John Doe.",
              inputSchema: z.object({
                reason: z.enum([
                  "policy-unavailable",
                  "policy-incomplete",
                  "order-change",
                  "exception-review",
                ]),
              }),
              execute: trace("escalateTicket", async ({ reason }) => {
                signal.throwIfAborted()
                log("ticket.escalate.attempt")

                if (conversation.outbox.length || conversation.queue.length)
                  return {
                    accepted: false,
                    reason: "Uma ação final já foi registrada.",
                  }

                conversation.queue.push({
                  assignee: "John Doe",
                  simulated: true,
                  reason,
                })

                const text = conversation.policy
                  ? "Sua solicitação precisa de análise especializada. Registrei o caso na fila local de atendimento. John Doe entrará em contato em breve (simulação). Nenhum reembolso, cancelamento ou troca foi aprovado."
                  : "Não consigo confirmar a política com segurança agora. Em vez de supor as condições, registrei o caso na fila local de atendimento. John Doe entrará em contato em breve (simulação). Nenhum reembolso foi aprovado."

                conversation.messages.push({
                  role: "assistant",
                  text,
                  at: new Date().toISOString(),
                })
                conversation.state = "waiting-for-human"
                conversation.verdict = {
                  code: "escalated",
                  title: "Aguardando um especialista",
                  message:
                    "John Doe entrará em contato em breve (simulação). Este encaminhamento é apenas uma demonstração local; nenhuma pessoa real participará.",
                  simulated: true,
                }

                log("ticket.escalated")

                return {
                  accepted: true,
                  state: conversation.state,
                  simulated: true,
                }
              }),
            }),
          }
        : {}),
    },
  })
  signal.throwIfAborted()
  if (conversation.state === "investigating") {
    conversation.state = "unresolved"
    conversation.verdict = {
      code: "unresolved",
      title: "Solicitação sem resolução",
      message:
        "O agente não concluiu uma ação de atendimento nem registrou um encaminhamento. Seu chamado continua aberto; nenhuma ação foi aprovada.",
    }
    conversation.messages.push({
      role: "assistant",
      text: "Não foi possível concluir a verificação nesta conversa. Inicie uma nova conversa. Nada foi aprovado ou alterado.",
      at: new Date().toISOString(),
    })
  }
  return {
    model: result.finalStep.response.modelId,
    steps: result.steps.length,
    tokens: {
      input: result.usage.inputTokens,
      output: result.usage.outputTokens,
    },
  }
}
