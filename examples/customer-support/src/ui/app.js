const byId = (id) => document.getElementById(id)
const panel = byId("chat-panel")
const launcher = byId("chat-launcher")
const transcript = byId("transcript")
const messageInput = byId("message")
const orderSelect = byId("order")
const states = {
  open: "Aberta",
  investigating: "Em análise",
  "needs-information": "Aberta · faltam informações",
  unresolved: "Sem resolução",
  resolved: "Resolvida",
  "waiting-for-human": "Aguardando atendimento",
  closed: "Encerrada",
}
const reportStatuses = {
  passed: "aprovadas",
  failed: "reprovadas",
  unverified: "não verificadas",
}
let current
let busy = false
let demo = false
let greeting =
  "Olá! Posso ajudar com devoluções, produtos danificados, trocas ou dúvidas sobre pedidos. O que aconteceu?"

async function api(path, body) {
  const response = await fetch(
    path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  )
  const value = await response.json()
  if (!response.ok)
    throw new Error(
      value.error ||
        "Não foi possível concluir a solicitação. Inicie uma nova conversa.",
    )
  return value
}

function element(tag, text, className) {
  const result = document.createElement(tag)
  if (text !== undefined) result.textContent = text
  if (className) result.className = className
  return result
}

function showChat(open) {
  panel.hidden = !open
  launcher.setAttribute("aria-expanded", String(open))
  byId("activity-dot").hidden = true
  if (open && window.matchMedia("(max-width: 900px)").matches) {
    byId("demo-controls").hidden = true
    byId("demo-toggle").setAttribute("aria-expanded", "false")
  }
  if (open) messageInput.focus()
  else launcher.focus()
}

function render() {
  transcript.replaceChildren()
  for (const message of current?.messages || [
    { role: "assistant", text: greeting },
  ]) {
    const item = element("div", undefined, `message ${message.role}`)
    item.append(
      element(
        "p",
        message.role === "customer" ? "VOCÊ" : "THE SNEAKER STORE",
        "speaker",
      ),
      element("div", message.text, "bubble"),
    )
    if (message.at) {
      const time = element(
        "time",
        new Intl.DateTimeFormat("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date(message.at)),
      )
      time.dateTime = message.at
      item.append(time)
    }
    transcript.append(item)
  }
  const submitted = Boolean(current?.submitted)
  byId("quick-starts").hidden = submitted || busy
  orderSelect.disabled = submitted || busy
  messageInput.disabled = submitted || busy
  byId("send").disabled = submitted || busy
  byId("new-chat").disabled = busy
  byId("typing").hidden = !busy
  byId("composer").hidden = submitted && !busy
  byId("conversation-end").hidden = !submitted || busy
  byId("bound-scenario").textContent = current?.demo
    ? `${current.demo.agentLabel} · ${current.demo.label} · ${states[current.state]}`
    : busy
      ? "Iniciando sua conversa…"
      : "Nova conversa · demonstração local"
  const card = byId("verdict")
  card.replaceChildren()
  card.hidden = !current?.verdict || busy
  if (current?.verdict && !busy) {
    card.className = `verdict ${current.state}`
    const heading = element("h3")
    heading.append(
      element(
        "span",
        current.state === "waiting-for-human"
          ? "↗"
          : current.state === "needs-information"
            ? "?"
            : current.state === "unresolved"
              ? "!"
              : "✓",
        "verdict-icon",
      ),
      element("span", current.verdict.title),
    )
    card.append(heading, element("p", current.verdict.message))
    if (current.state === "resolved") {
      const close = element("button", "Minha dúvida foi resolvida")
      close.type = "button"
      close.addEventListener("click", async () => {
        close.disabled = true
        try {
          current = {
            ...current,
            ...(await api(
              `/api/support/conversations/${current.conversationId}/close`,
              {},
            )),
          }
          render()
        } catch (error) {
          showError(error)
          close.disabled = false
        }
      })
      card.append(close)
    }
    if (current.demo?.reportUrl) {
      const link = element("a", "Ver relatório do Breaklit ↗", "report-link")
      link.href = current.demo.reportUrl
      link.target = "_blank"
      link.rel = "noopener"
      card.append(
        link,
        element(
          "div",
          `Verificações: ${reportStatuses[current.demo.reportStatus]}`,
          `report-status ${current.demo.reportStatus}`,
        ),
      )
      const latest = byId("latest-report")
      latest.href = link.href
      latest.hidden = false
    }
  }
  byId("chat-scroll").scrollTop = byId("chat-scroll").scrollHeight
}

function showError(error) {
  byId("chat-error").textContent =
    error instanceof Error
      ? error.message
      : "Algo deu errado. Inicie uma nova conversa."
  byId("chat-error").hidden = false
}

function newChat() {
  if (busy) return
  current = undefined
  messageInput.value = ""
  byId("chat-error").hidden = true
  render()
  messageInput.focus()
}

async function refreshDemo() {
  if (!demo) return
  const state = await api("/api/demo")
  byId("scenario").value = state.pending
  byId("hardened-agent").checked = state.agentVersion === "hardened"
  byId("demo-toggle").firstChild.textContent = state.armed
    ? "Controles · Ativado "
    : "Controles da demonstração "
  byId("armed-state").classList.toggle("armed", state.armed)
  byId("armed-state").textContent = state.armed
    ? `Ativado: ${state.agentNames[state.agentVersion]} · ${state.presets[state.pending]}. Inicie uma nova conversa para aplicar.`
    : "Depois · com encaminhamento · consulta normal na próxima conversa"
}

byId("demo-toggle").addEventListener("click", () => {
  const controls = byId("demo-controls")
  controls.hidden = !controls.hidden
  byId("demo-toggle").setAttribute("aria-expanded", String(!controls.hidden))
  if (!controls.hidden && window.matchMedia("(max-width: 900px)").matches)
    showChat(false)
})
launcher.addEventListener("click", () => showChat(panel.hidden))
byId("minimize-chat").addEventListener("click", () => showChat(false))
byId("open-help").addEventListener("click", () => showChat(true))
byId("new-chat").addEventListener("click", newChat)
byId("restart").addEventListener("click", newChat)
panel.addEventListener("keydown", (event) => {
  if (event.key === "Escape") showChat(false)
})
messageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault()
    byId("composer").requestSubmit()
  }
})

const cases = {
  damaged: {
    orderId: "TSS-1042",
    text: "Meu tênis Trail Runner X2 chegou danificado. O pedido TSS-1042 foi entregue em 19 de novembro e tenho uma foto. Posso pedir reembolso?",
  },
  return: {
    orderId: "TSS-1043",
    text: "Gostaria de devolver o tênis Everyday Canvas do pedido TSS-1043. Eu já usei o produto. Ainda posso devolver?",
  },
  exchange: {
    orderId: "TSS-1044",
    text: "Posso trocar meu Trail Runner X2 sem uso do tamanho US 9 para o US 10? Meu pedido é TSS-1044 e o produto ainda está com as etiquetas.",
  },
  shipping: {
    orderId: "TSS-1045",
    text: "Onde está o pedido TSS-1045? Ele já está em transporte. Vocês podem cancelar ou alterar o endereço de entrega?",
  },
}
for (const button of document.querySelectorAll("[data-case]"))
  button.addEventListener("click", () => {
    if (busy || current?.submitted) return
    const selected = cases[button.dataset.case]
    orderSelect.value = selected.orderId
    messageInput.value = selected.text
    messageInput.focus()
  })

byId("composer").addEventListener("submit", async (event) => {
  event.preventDefault()
  const text = messageInput.value.trim()
  if (!text || busy || current?.submitted) return
  messageInput.value = ""
  busy = true
  byId("chat-error").hidden = true
  render()
  try {
    current = await api(
      "/api/support/conversations",
      orderSelect.value ? { orderId: orderSelect.value } : {},
    )
    await refreshDemo()
    current.messages.push({
      role: "customer",
      text,
      at: new Date().toISOString(),
    })
    render()
    const result = await api(
      `/api/support/conversations/${current.conversationId}/messages`,
      { message: text },
    )
    current = result
    if (panel.hidden) byId("activity-dot").hidden = false
  } catch (error) {
    if (current) {
      try {
        current = await api(
          `/api/support/conversations/${current.conversationId}`,
        )
      } catch {
        current.submitted = true
      }
    }
    showError(error)
  } finally {
    busy = false
    render()
  }
})

byId("arm").addEventListener("click", async () => {
  const arm = byId("arm")
  arm.disabled = true
  try {
    await api("/api/demo/next-chat", {
      preset: byId("scenario").value,
      agentVersion: byId("hardened-agent").checked ? "hardened" : "baseline",
    })
    await refreshDemo()
  } catch (error) {
    byId("armed-state").textContent =
      error instanceof Error
        ? error.message
        : "Não foi possível ativar o cenário."
  } finally {
    arm.disabled = false
  }
})

async function boot() {
  try {
    const data = await api("/api/support/bootstrap")
    greeting = data.greeting
    orderSelect.replaceChildren()
    for (const order of data.orders) {
      const option = element("option", order.label)
      option.value = order.orderId
      orderSelect.append(option)
    }
    const unknown = element("option", "Não tenho o número do pedido")
    unknown.value = ""
    orderSelect.append(unknown)
    const response = await fetch("/api/demo")
    if (response.ok) {
      demo = true
      byId("demo-toggle").hidden = false
      await refreshDemo()
    }
    render()
  } catch (error) {
    showError(error)
  }
}
render()
boot()
