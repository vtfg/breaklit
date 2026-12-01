# Breaklit

Test how your AI agents behave when the APIs they depend on fail — before those failures happen in production.

Breaklit runs asynchronous TypeScript workflows under simulated API failures.
Configure a provider, choose faults, and assert the application outcome. It works
with your existing agent function and the real provider SDK.

The current adapter supports Firecrawl's `scrape` operation. Successful responses
come from local fixtures; matching requests never fall through to Firecrawl.

## Installation

Use Node.js 26.13.1 or newer. The `@breaklit/*` packages are being prepared for
publication. For now, use the development checkout and workspace projects below.
They declare the required library and SDK dependencies, including the official
Firecrawl SDK, verified at version 4.57.0.

## Agent examples

Examples are complete projects organized by use case. Each declares its own
providers, framework, dependencies, scripts, and TypeScript configuration. Future
examples can use different workflows, Vercel AI SDK, Mastra, or standalone
endpoints.

| Example                                                         | Workflow                                                                                          | Framework and providers                                                              |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [Customer support](examples/customer-support/README.md)         | Help fictional sneaker customers, break policy lookup for the next chat, and inspect the outcome. | Hono, live OpenAI through Vercel AI SDK, simulated Firecrawl, floating chat UI.      |
| [Product announcement](examples/product-announcement/README.md) | Read a product page, generate launch copy, and test publication behavior under API failures.      | Vercel AI SDK, live OpenAI inference, simulated Firecrawl, custom HTTP CMS provider. |

To set up the checkout with its pinned environment:

```sh
git clone https://github.com/vtfg/breaklit.git
cd breaklit
nvm install
nvm use
npm install --global pnpm@12.23.0
pnpm install --frozen-lockfile
```

Follow the example's README to configure its local `.env`, build the libraries,
and run `pnpm start` inside the example project. The live agent incurs inference
charges. Its tests run offline without credentials.

## Minimal test

After setting up the checkout and running `pnpm build`, save this as
`breaklit.mjs` inside `examples/product-announcement` and run `node breaklit.mjs`
from that directory. It uses a placeholder API key and needs no live credentials:

```ts
import { breaklit, Reporter } from "@breaklit/core"
import { firecrawl } from "@breaklit/providers"
import { Firecrawl, SdkError } from "firecrawl"

async function agent() {
  const client = new Firecrawl({ apiKey: "api-key-goes-here" })

  try {
    const page = await client.scrape("https://example.com", {
      formats: ["markdown"],
    })

    return page.markdown
  } catch (error) {
    if (!(error instanceof SdkError)) throw error

    return "# Cached page"
  }
}

const report = await breaklit.run({
  name: "Research fallback",
  execute: () => agent(),
  providers: [firecrawl({ scrape: firecrawl.scrape.rateLimit() })],
  requiredFaults: [
    { provider: "firecrawl", operation: "scrape", fault: "rate-limit" },
  ],
  assertions: {
    "returns cached content": ({ execution }) =>
      execution.status === "returned" && execution.value === "# Cached page",
  },
})

const reporter = new Reporter(report)
console.log(reporter.text())
process.exitCode = reporter.exitCode
```

`execute` can call any async workflow; no agent framework is required. Catching an
SDK error is normal recovery behavior. Assertions decide whether the resulting
output meets your application's needs.

## Firecrawl scenarios

The adapter matches `POST https://api.firecrawl.dev/v2/scrape`. Query strings do not
change endpoint matching. Requests to other endpoints on that protected origin
are rejected.

| Scenario              | Direct API                                | Injected behavior                                          |
| --------------------- | ----------------------------------------- | ---------------------------------------------------------- |
| `rate-limit`          | `firecrawl.scrape.rateLimit()`            | HTTP 429 with a Firecrawl error envelope and `Retry-After` |
| `server-error`        | `firecrawl.scrape.serverError()`          | HTTP 500 with a Firecrawl error envelope                   |
| `bad-gateway`         | Select through `sequence()` or `random()` | HTTP 502 with a Firecrawl error envelope                   |
| `network-error`       | `firecrawl.scrape.networkError()`         | Network failure without an HTTP response                   |
| `malformed-response`  | `firecrawl.scrape.malformedResponse()`    | HTTP 200 with invalid JSON                                 |
| `incomplete-response` | `firecrawl.scrape.incompleteResponse()`   | HTTP 200 with `success: true` but no document data         |
| `success`             | `firecrawl.scrape.success()`              | HTTP 200 with a local markdown fixture                     |

HTTP error envelopes follow [Firecrawl's error documentation](https://docs.firecrawl.dev/api-reference/errors).
Network, malformed, and incomplete responses are synthetic wire faults verified
against the SDK; they are not advertised as Firecrawl API error codes.

`rateLimit({ retryAfterSeconds: 3 })` changes the retry header; the default is one
second. The installed Firecrawl SDK, version 4.57.0, surfaces 429 and 500 as
`SdkError` and automatically retries 502. Its `maxRetries` setting includes the
initial attempt: `1` makes one attempt, while `0` makes no request.

Network and malformed responses also reach this SDK as `SdkError`. An incomplete
success response resolves to an empty object, so output assertions matter even
when the SDK does not throw. Breaklit preserves these SDK behaviors.

### Explicit sequences

Configure the provider's `scrape` property with a sequence:

```ts
firecrawl({
  scrape: firecrawl.scrape.sequence(["rate-limit", "server-error", "success"], {
    successFixture: { markdown: "# Recovered page" },
  }),
})
```

All six fault IDs in the table and `success` are valid steps. Each matching HTTP
request consumes a step, including requests generated by SDK retries. Counters
restart at one for each run, including when you reuse a provider configuration.

Exhaustion rejects the run with `HttpInterceptionError` code
`MOCK_RESPONSE_FAILED`, whose cause is `SequenceExhaustedError`. Steps do not repeat
and requests cannot escape to the live provider after exhaustion.

### Seeded random faults

```ts
firecrawl({
  scrape: firecrawl.scrape.random({
    seed: 42,
    failureRate: 0.5,
    errors: ["rate-limit", "server-error"],
    maxCalls: 20,
    successFixture: { markdown: "# Local page" },
  }),
})
```

`failureRate` is a probability from zero to one. It defaults to `1`; the default
eligible set contains all six catalog faults. `maxCalls` defaults to `20`.
Omitting `seed` generates an unsigned 32-bit seed recorded in the report.
Duplicate error IDs are treated as one selection; empty or unknown selections
are rejected before execution.

A non-fault outcome uses the configured success fixture or the bundled Example
Domain fixture. It never makes a live scrape. To replay fault selection, keep the
seed, eligible error order, failure rate, fixtures, and matching request sequence
unchanged. Adding errors to a catalog can change its seeded selections. Concurrent
request ordering and nondeterministic agent/model decisions can change the
workflow's path; a seed reproduces fault choices for the same observed requests.

### Fixtures

`success()`, `sequence()`, and `random()` accept markdown fixture data. `sequence()`
and `random()` use the `successFixture` option. A fixture can be an object or a
local JSON file path, resolved from the process working directory:

```json
{
  "markdown": "# Local page",
  "metadata": {
    "title": "Local page",
    "description": "An offline test fixture",
    "sourceURL": "https://example.com",
    "statusCode": 200
  }
}
```

Only `markdown` is required. The file contains the document data, without the
`success`/`data` response envelope. Fixtures are validated and snapshotted when
configured; changing the source object or file later does not change a run.

## Custom providers

Extend `Provider` to simulate your own CMS, CRM, or internal API. Declare protected
origins and operations with JSON/error fixtures; use the existing sequence and
random scenarios. Undeclared requests to protected origins fail closed through
supported HTTP interception, and their failed reports include blocked attempts.
Follow the [custom provider guide](docs/custom-providers.md) for a runnable CMS
subclass, preflight checks, and network isolation boundaries.

## Assertions and results

Named `assertions` receive `execution`, `counters`, `requests`, `scenarios`,
`coverage`, `logs`, `droppedLogs`, `runId`, `providers`, `blockedRequests`, and the run's abort `signal`.
A check passes by returning `true` or
completing without throwing, including ordinary Node assertion functions. A false
return, throw, or rejection fails it. Checks run sequentially and continue after
individual assertion failures.

`execution.status` is `returned`, `threw`, or `pending`. Narrow it before accessing
`value` or `error`. Original values and errors retain their identity. Unexpected
workflow exceptions fail the run. Set `expectExecution: "threw"` to verify an
expected exception, and add assertions for its application-specific properties.
An explicit `expectExecution: "returned"` verifies completion alone.

| Overall status | Meaning                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| `passed`       | Explicit verification succeeded, required faults were injected, and execution stayed within its limits |
| `failed`       | An assertion, execution expectation, injection requirement, deadline, or request budget failed         |
| `unverified`   | The workflow returned, but no assertions or explicit execution expectation verified it                 |

`requiredFaults` optionally requires catalog faults for configured provider
operations. Add `number` to require injection at a particular operation request
position. A missing required fault fails even if output checks pass; fulfilled
requirements alone do not prove workflow correctness.

## Application logs (unreleased)

The development checkout adds a small `@breaklit/instrumentation` package for
application milestones. It has no runtime package dependencies and is separate
from the testing engine. The packages are awaiting publication.

```ts
import { breaklit } from "@breaklit/instrumentation"

async function publishPost() {
  breaklit.log("post.publish.attempt")
}
```

Logging is synchronous and does nothing outside an active workflow. The core
runner also exposes `breaklit.log()`. Existing assertions can inspect ordered
`logs`, for example:

```ts
"does not attempt publication": ({ logs }) =>
  !logs.some((event) => event.name === "post.publish.attempt")
```

Events have a run ID, per-run log sequence, timestamp, and elapsed time. Request
numbers and log sequences describe different observations. Capture ends when
the workflow settles or times out; late detached work and assertion-generated
events cannot alter the captured log. Concurrent non-intercepted runs have
separate contexts; overlapping HTTP interception remains unsupported.

Metadata is excluded by default. Set `logging.metadataKeys` to permit specific
flat primitive fields, and `logging.redactKeys` to redact additional field names.
Sensitive field names are always redacted. The defaults retain up to 1,000
events with at most 2,048 UTF-8 bytes of metadata per event; oversized metadata
is omitted. Any dropped events fail the run because absence assertions cannot
verify incomplete capture. The [instrumentation guide](packages/instrumentation/README.md)
documents the options and supported values.

Place markers at the real application boundary and keep consequential tools
mocked or isolated. An absent marker establishes that it was not observed;
it does not prove that uninstrumented actions could not occur. Event order
does not establish causality between concurrent tasks.

## Reports and coverage

`new Reporter(report).text()` produces console-ready text. `.json()` produces
formatted JSON. Both leave output and process state to the caller. Assign
`reporter.exitCode` to `process.exitCode` for CI: passed is `0`, failed is `1`, and
unverified is `2`.

Reports include the run name and duration, scenario settings and seeds, operation
counters, a request timeline, assertion results, and fault/sequence coverage.
Development reports also include `runId`, application `logs`, and `droppedLogs`,
with separate application-log labels in terminal output.

### Local HTML viewer

`Reporter.html()` creates a standalone offline viewer from the same sanitized
data as `Reporter.json()`:

```ts
import { writeFile } from "node:fs/promises"

await writeFile("report.html", new Reporter(report).html())
```

Open the file in a browser. **Open report JSON** loads another existing run
report locally, without uploading it. The viewer includes status and duration,
assertion outcomes and recorded errors, a filterable HTTP/application-log
timeline, coverage, budgets, and scenario replay settings. Coverage request
links reveal the matching timeline entry. Assertions do not record causal links
to individual events; the viewer offers the shared observed evidence without
guessing which event caused a check to fail.

New reports include schema version `1`, the configured deadline, adapter
versions when provided, and success-fixture fingerprints. Firecrawl fixture IDs
are SHA-256 fingerprints of the serialized local response, rather than paths or
fixture contents. Sequence and random scenarios preserve their configured IDs.
Keep the original fixtures to replay a workflow. Older reports without this
metadata still open and display missing values as not recorded; absent log/trace
data is unobserved, not proof that no action happened.

The viewer has no external assets, telemetry, server, or runtime dependencies.
It blocks network connections and renders report strings as text. It uses the
same log redaction and error summaries as JSON; application-owned results remain
included and can contain sensitive data. HTML generation and JSON imports are
limited to 10 MiB of JSON. A report's size, timestamps, and displayed event order
do not establish model reliability or causality.
Coverage distinguishes `exercised`, `not-reached`, `not-scheduled`, and
`budget-exceeded`. Configuring a fault does not count as injecting it.

Request `number` starts at one **per provider and operation**, counting matching
HTTP attempts, including SDK retries and calls scraping different target URLs.
Timeline entries follow observed arrival order; their numbers need not form one
global sequence. `fault` identifies a selected catalog fault. `injected: true`
confirms that the interceptor accepted its response before cancellation; it also
applies to successful fixtures. Network faults record `transport: "network-error"`
and omit an HTTP status. Malformed and incomplete responses can have status 200.

`startedAtMs` is relative to the run start. Request `durationMs` measures response
creation, rather than the whole SDK call; the report's `durationMs` includes run
setup, workflow execution, and assertion evaluation.

Recorded HTTP events exclude URLs, queries, headers, cookies, and bodies. The
workflow's own returned values and original errors may contain application data.
JSON formatting summarizes thrown errors as name/message, omitting SDK request
objects and stacks; returned values are serialized as supplied. Error messages
can still contain application data. Circular or non-JSON return values have
ordinary `JSON.stringify` limitations.

## Execution limits and isolation

Each operation has a default 20-call budget. A random scenario can set its own
`maxCalls`; a run-level `maxCalls` caps every operation. When both are explicit,
the lower limit wins. The over-budget attempt is counted and recorded as
`MAX_CALLS_EXCEEDED`, but receives no scenario response. The signal is aborted and
the report fails even if the workflow catches the error.

`timeoutMs` defaults to 30,000 and includes assertion work. The callback receives
`{ signal }`; pass it to cancellable workflow operations. Timeout returns a failed
snapshot with `EXECUTION_TIMEOUT`. `execution.status: "pending"` means the callback
had not settled when that snapshot was taken. Assertions can likewise be pending
or not evaluated at the deadline.

The interceptor stays installed until cancelled callback/assertion work and
pending mock responses settle. Later protected requests are blocked during that
cleanup. Run intercepted workflows sequentially; overlapping sessions are rejected.
Await all spawned work. In-process deadlines cannot forcibly terminate JavaScript
that never yields, detached tasks, or work that ignores cancellation.

Verified transport coverage is Node's native `fetch` and `node:https`, including
cached references to these request methods and the installed Firecrawl SDK's
HTTP client. Browser execution, raw sockets, subprocesses, streaming faults,
pre-existing connections, and transports bypassing Node's socket layer are outside
the supported boundary. Requests to unrelated origins remain live. SDK API-origin
overrides must match the configured protected origin; the Firecrawl adapter uses
the SDK's default `https://api.firecrawl.dev` origin.

Configuration errors reject before the workflow runs. Unmatched protected
requests and broken/exhausted mocks reject with `UnmockedProviderRequest`, which
retains a failed `.report` for JSON, terminal, or HTML inspection. These engine
errors are distinct from the simulated SDK failures captured in an execution report. The supported runtime is Node.js 26.13.1 or newer, with ESM and
CommonJS build outputs. Compatibility is tested with Firecrawl 4.57.0 and MSW 3.0.8.

## Roadmap

Firecrawl `scrape`, explicit sequences, seeded random faults, assertions, and
coverage are implemented. Future work includes Resend, OpenAI, Anthropic,
Convex/Supabase, GitHub, Notion, and Stripe adapters; bounded systematic coverage;
and stronger worker/process isolation. These adapters and `exhaustive()` are not
part of the current API.

## Development

Node.js is pinned in `.nvmrc`, and pnpm is pinned in `package.json`. After the
installation steps above:

| Command               | Purpose                                               |
| --------------------- | ----------------------------------------------------- |
| `pnpm build`          | Build all libraries with tsup through Turborepo       |
| `pnpm dev`            | Watch and rebuild all libraries                       |
| `pnpm typecheck`      | Check library and integration test types              |
| `pnpm lint`           | Run the root Biome lint rules                         |
| `pnpm format`         | Format supported files with Biome                     |
| `pnpm check`          | Check formatting, lint rules, and import organization |
| `pnpm check:packages` | Validate package exports and contents after building  |
| `pnpm pack:release`   | Build, validate, and pack all release libraries       |
| `pnpm test`           | Run source tests without building                     |

CI runs a frozen install, Biome, type checks, source tests, builds, and strict
publint checks on pull requests and pushes to main. Package tests live beside
their libraries in `tests/`, including provider SDK integration tests. Example
tests live inside their projects, with their dependencies declared locally. To contribute, add
behavior tests at the relevant boundary and run these checks before submitting a
pull request. Runtime dependencies stay independent of provider SDKs and agent
frameworks.

## Release preparation

`pnpm pack:release` writes the `0.1.0` tarballs to `artifacts/` after building and
validating them. Core, HTTP, instrumentation, and providers use the same version;
install their matching tarballs together when testing a release candidate outside
this checkout. This command prepares local artifacts without publishing them.
The `@breaklit/*` packages are awaiting publication; packing does not publish them.

Release notes are maintained in [CHANGELOG.md](CHANGELOG.md).
After publishing the matching npm packages, pushing a `v<version>` tag creates a
GitHub release using that version's dated changelog entry.

## License

[MIT](LICENSE).
