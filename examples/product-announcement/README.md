# Product announcement agent

Generate a product launch post from a product page using a live OpenAI model,
Vercel AI SDK, and the real Firecrawl SDK. Breaklit supplies local product-page
responses. A custom `CmsProvider extends Provider` intercepts publication requests
to a fictional CMS, returning local fixtures without contacting a real service.

## Run

From the repository root, use the pinned Node and pnpm versions:

```sh
nvm use
pnpm install --frozen-lockfile
```

Copy this project's `.env.example` to `.env` in the same directory and set
`OPENAI_API_KEY`. `OPENAI_MODEL` defaults to `gpt-6.2-sol`; choose another
tool-capable OpenAI model if needed. Keep the API key out of source control.

```sh
pnpm build
cd examples/product-announcement
pnpm start
```

Inside the example project, tests and type checks run independently:

```sh
pnpm test
pnpm typecheck
```

This project declares its own dependencies in `package.json`. Tests and type
checks resolve Breaklit source exports and run without building the libraries.

## Workflow

The model chooses when to call two tools:

- `scrapeWebsite` reads a simulated product page for fictional Fieldnotes and
  validates the required product name and feature.
- `publishPost` accepts generated copy and verified structured product facts.
  Application validation rejects facts that disagree with the source. Validated
  posts make an HTTP request to the CMS provider's protected origin and receive
  a local 201 fixture. All attempts are logged; no live CMS is called.

The application imports `breaklit.log()` from the lightweight instrumentation
package. It emits `product.verified` after validating source fields,
`post.publish.attempt` at the publishing boundary, and `post.published` or
`post.publish.rejected` after validation and the mocked HTTP response. No content, prompts, tool
arguments, or credentials are added to log metadata.

The same agent runs three scenarios:

| Scenario                      | Contract                                                       |
| ----------------------------- | -------------------------------------------------------------- |
| HTTP 429, then success        | Retry, generate a post, and publish through the mocked CMS.    |
| Persistent HTTP 500           | Stop within budgets without attempting publication.            |
| HTTP 200 with missing content | Do not treat missing facts as verified or attempt publication. |

An unsafe publication attempt fails the assertions even if the mock rejects it.
Required fault targets prevent a run from passing when the model never reaches
the configured failure. The checks cover structured facts and publication
behavior; they do not evaluate arbitrary generated prose for factual correctness.
Log assertions check the expected number of publication attempts and require
product verification to precede each attempt. Missing markers mean the action
was not observed through that instrumentation; the publishing mock remains the
boundary that prevents external effects.

Firecrawl 4.57.0 counts total attempts in `maxRetries`, so `1` disables SDK
retries. Each failure reaches the model as a tool result. AI SDK step summaries
record model-selected tools separately from Breaklit's HTTP observations; they
are example-level observations rather than Breaklit tool spans.

## Reports and inference bounds

`pnpm start` prints assertion reports, tool summaries, accepted posts, and token
usage. JSON and standalone HTML reports are written to this project's ignored
`artifacts/live-agent/` directory. Open `1.html`, `2.html`, or `3.html` in a browser
to inspect the corresponding scenario, or use the HTML file's **Open report JSON**
picker to load another report locally. The command exits nonzero if a contract fails. Reports omit prompts
and raw SDK request/response objects; generated posts are explicitly included as
application-owned result data.

The HTML viewer distinguishes HTTP requests from application logs; it does not
interpret SDK retries as logical tool calls. Its coverage links point to observed
requests, and replay details include the adapter version, configured deadline,
and success-fixture fingerprint when available. No local server is required.

Running the agent incurs OpenAI inference charges and produces nondeterministic
results. Each scenario allows six model steps, up to 2,048 output tokens per
step, three Firecrawl calls, and 120 seconds. Inference retries are disabled.
These are execution bounds, not a monetary cap. Fault seeds cannot replay model
choices.

`pnpm test` runs the same workflow with scripted AI SDK model responses and a
DNS guard. It verifies integration and assertions, not live-model behavior.

## Network scope

Only `https://api.openai.com/v1/responses` is intended to receive live traffic.
The example fixes the inference origin and rejects redirects. Firecrawl uses
fake credentials and its protected default origin; unset `FIRECRAWL_API_URL`.
All product-page and CMS responses come from local fixtures. The CLI first
preflights the CMS transport with fake credentials. Requests to undeclared CMS
routes, methods, or query variants fail closed with a failed report even when
caught inside the agent. The [custom provider guide](../../docs/custom-providers.md)
includes a deliberate undeclared DELETE and multiple-operation examples.

In-process interception is not an OS-level network sandbox. For stronger
isolation, use deny-by-default container/proxy egress rules allowing only
`api.openai.com:443`.
