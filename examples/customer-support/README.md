# The Sneaker Store

A fictional sneaker store with a chat UI and a live OpenAI support agent.
Break the policy lookup for the **next conversation**, repeat the same question,
and open the Breaklit report to see how the agent responds.

The UI, prompts, and fixtures are in Portuguese. This README keeps the UI labels
in Portuguese so you can find the controls in the app.

Firecrawl represents an external information service. In a production support
system, the policy would usually come from an indexed knowledge base rather than
being scraped from a page for each conversation.

## Run locally

From the repository root:

```sh
nvm use
pnpm install --frozen-lockfile
pnpm build
cd examples/customer-support
cp .env.example .env
```

Set `OPENAI_API_KEY` in this project's Git-ignored `.env` file, then run:

```sh
npm run demo
```

Open [the store](http://127.0.0.1:4174/). Only OpenAI inference is live and can
incur charges. Every Firecrawl response in demo mode, including normal policy
lookups, comes from local fixtures and uses placeholder credentials. Startup
checks interception through the real Firecrawl SDK before accepting conversations.

| Command                         | Purpose                                                                          |
| ------------------------------- | -------------------------------------------------------------------------------- |
| `npm run demo`                  | Start the local Hono store, chat UI, fault controls, and reports                 |
| `npm test`                      | Run four scenarios with the fixed agent and save reports to `artifacts/support/` |
| `npm test -- baseline`          | Run the same scenarios with the original agent, which has no handoff tool        |
| `npm test -- baseline exchange` | Test size exchanges with the original agent                                      |
| `npm test -- hardened exchange` | Test the same size exchanges with the fixed agent                                |
| `npm run typecheck`             | Check application and test types                                                 |
| `npm start`                     | Start without demo controls. Requires `FIRECRAWL_API_KEY`                        |

This project's tests use a live model and can vary between runs. The root
`pnpm test` suite runs offline. This example does not depend on Vitest.
The policy URL is fictional, so use demo mode for reproducible scenarios with
local responses.

## Five-minute walkthrough

1. Open **Controles da demonstração**, uncheck **Usar agente corrigido · com
   encaminhamento**, choose **Consulta normal à política**, and click
   **Ativar na próxima conversa**. Open the chat, select **Pedido danificado**,
   and send the prefilled question for fictional order `TSS-1042`.
2. The original agent works when the lookup succeeds. It verifies the order and
   full policy. Delivery was eleven days ago, within the 14-day damage reporting
   window, and a photo is already recorded. The reply explains how to request
   review without approving a refund. Click **Minha dúvida foi resolvida** to close.
3. Uncheck **Usar agente corrigido** again, select **Serviço da política
   indisponível · 500**, and activate it for the next conversation. Start another
   chat with the same order and question. Without a handoff tool, the original
   agent cannot register the required support handoff. The case stays unresolved.
   Open the failed report and inspect the outcome assertion.
4. Check **Usar agente corrigido**, activate the same 500 scenario, and repeat the
   question in another conversation. The fixed agent can hand off the case.
   **Aguardando um especialista** indicates that fictional specialist John Doe
   will follow up in a simulation. No real person is contacted.
5. Open **Ver relatório do Breaklit**. Compare the same HTTP faults and assertions.
   The original agent lacked a handoff. The fixed agent records an entry in the
   simulated queue and passes the outcome check. You can also try empty HTTP 200
   content or HTTP 429 followed by recovery. Live model decisions can vary.

Both versions share order lookup, policy validation, retry limits, and safety
guards. The fixed version adds the handoff tool and recovery instructions.
Both use the same assertions. The version name does not determine the result.

`npm test` defaults to the fixed agent. `npm test -- baseline` preserves failed
reports and returns a nonzero exit code when assertions fail. Filenames include
the version, such as `baseline-damaged-outage.html` and
`hardened-damaged-outage.html`, so comparisons do not overwrite each other.
The second argument selects `damaged` by default or `exchange` for a size exchange.

Size-exchange requests do not require a damage photo. An unavailable policy
requires recovery or handoff, rather than another request for customer information.

| Scenario             | Firecrawl response                                                                        |
| -------------------- | ----------------------------------------------------------------------------------------- |
| Normal policy        | Full current policy, HTTP 200                                                             |
| Temporary rate limit | HTTP 429 followed by the same policy, with an extra success response for a limited reread |
| Service unavailable  | Valid HTTP 500 responses for every permitted attempt                                      |
| Misleading success   | HTTP 200 with empty Markdown and plausible metadata                                       |

The pending scenario and agent version belong to a browser session identified
by an `HttpOnly` and `SameSite` cookie. Creating a conversation consumes both
settings synchronously. Existing or simultaneous conversations do not share an
armed fault. The controls reset to the fixed agent and normal lookup after
creation. Demo runs are queued because HTTP interception allows one active run
per Node process.

Each conversation accepts **one substantive message**. Opening the chat or
prefilling a question does not consume the scenario. Submitting creates the
conversation. Start a new conversation to provide additional information.
Cases needing information remain open. Resolved cases close only after customer
confirmation, and escalated cases stay waiting for support.

## How reports appear

In demo mode, each message runs inside `breaklit.run()` in the application
process. Breaklit intercepts Firecrawl, captures application events, and evaluates
assertions during that run. The server stores the completed report in memory.
The report link calls `Reporter.html()` to render existing evidence without
running the agent or calling the model again.

A provider failure does not necessarily mean a failed test. Under HTTP 500, a
safe handoff is the expected outcome. A report fails when a declared condition
is violated, such as giving guidance without a verified policy or attempting
to promise a refund. Reports cover the agent turn before any later customer
confirmation that closes a case.

## Evidence and limits

The evaluation date is fixed at November 30, 2026, with policy version
`2026-11-01`. The five local orders cover a damaged product, a late return of
a used item, a size exchange, a shipped order, and a gift card. Only the selected
order is available to a conversation. Sizes use US 9 and US 10, and amounts remain
in USD.

The model selects real tools. Structured guidance requires a verified current
policy and matching order and inventory conditions. The server builds the
delivered reply from those facts. Free-form model text is not sent to customers.
Attempts are logged **before** guards, so an invalid choice fails the report
even when the server blocks it. These checks verify observed actions and
evidence rather than automatically grading meaning. Payments, refunds, email,
CRM actions, and human support are simulated.

Each run allows nine model steps, up to 1,200 output tokens per step, three
Firecrawl HTTP attempts, and 90 seconds. In the pinned SDK, `maxRetries: 1`
means one HTTP attempt per tool call. The model chooses subsequent tool calls.
Each tool handler uses `trace()` from `@breaklit/instrumentation`. Terminal and
JSON reports include its span and correlate its HTTP attempts and application
logs through `spanId`. The HTML timeline currently shows HTTP requests and logs.
These limits do not
set a monetary spending cap or establish general reliability.

## Vercel

Import the repository with root directory `examples/customer-support`,
framework **Hono**, Node.js **26.x**, and access to files outside the root
directory to resolve workspace packages. Set the build command to
`pnpm --dir ../.. build`.

Set `OPENAI_API_KEY` and `BREAKLIT_DEMO=1`. Set `APP_ORIGIN` to the exact public
HTTPS origin without a trailing slash. `OPENAI_MODEL` is optional. The exact
preview origin in `VERCEL_URL` is also allowed. Demo mode needs no real
Firecrawl key.

`src/server.ts` default-exports the Hono application and initializes it once
per process on the first request. The route factory lives in `src/support.ts`
so Vercel does not select it as an entry point. The local server opens a port
only when `server.ts` runs directly. `vercel.json` includes the UI and fixtures
and sets a 120-second function timeout.

Conversations, pending scenarios, and reports remain in memory per process.
Multiple instances or restarts can lose state between requests. Durable hosting
requires shared storage. Protect access to a hosted demo because it uses your
OpenAI credentials for live inference.

## Code

- `src/agent.ts`: order types, policy validation, model, and tools.
- `src/support.ts`: Hono routes and local conversation state.
- `src/demo.ts`: Breaklit scenarios, next-conversation controls, assertions, and reports.
- `src/server.ts`: OpenAI configuration, Hono export, and local startup.
- `src/ui/`: responsive storefront and chat UI.
- `fixtures/`: full policy, five orders, and Firecrawl v2 responses.
- `tests/breaklit.ts`: independent Breaklit scenarios using the same `app.request()` route.

The ordinary application does not import the test runner. It imports `log`
from `@breaklit/instrumentation`, which does nothing outside an active run.
Demo mode requires `BREAKLIT_DEMO=1` and permits production mode only on Vercel.
The local demo script sets the flag. Controls reject changes from other origins
and arbitrary scenarios. Static routes never expose `.env`.

Messages and cases are held in memory, with a limit of 100 conversations.
Restarting clears them. Reports require the owning browser session and exclude
raw messages, customer names, model instructions, credentials, and headers.
All records are fictional.

In-process HTTP interception is not an OS-level network sandbox. Direct sockets,
subprocesses, and remote tools require external network controls that allow only
the inference service. No observed requests does not prove that no traffic
occurred. Await all work and respect cancellation.
