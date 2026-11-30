# Custom providers

Extend `Provider` from `@breaklit/providers` to simulate an API without writing
interceptors. The class uses the same runner, sequence and random scenarios,
counters, assertions, and reports as the built-in Firecrawl adapter.

The packages are awaiting publication. In a development checkout, run the root
installation steps and `pnpm build`, then save the following as `cms.ts` inside
`examples/product-announcement` and run `node cms.ts`. That project already
declares both library dependencies. These examples use fictional hosts, fake
credentials, and local fixtures; they require no live API keys.

## Five-minute CMS provider

Declare `id`, `protectedOrigins`, and an array of `operations`. The protected
`operation(name, options, select?)` helper defaults to the operation's `success`
fixture. Every operation needs a 2xx success fixture. Other response keys form its
error catalog and are available to the optional scenario selector with autocomplete.

```ts
import { breaklit, Reporter, UnmockedProviderRequest } from "@breaklit/core"
import { Provider } from "@breaklit/providers"

class CmsProvider extends Provider {
  readonly id = "internal-cms"
  readonly protectedOrigins = ["https://api.cms.example"]
  readonly operations = [
    this.operation("createPost", {
      method: "POST",
      path: "/v1/posts",
      responses: {
        success: { status: 201, json: { id: "post_test_001" } },
        "rate-limit": {
          status: 429,
          headers: { "Retry-After": "1" },
          json: { error: "rate_limited" },
        },
      },
    }),
  ]
}

async function publishPost(signal: AbortSignal) {
  const response = await fetch("https://api.cms.example/v1/posts", {
    method: "POST",
    headers: {
      Authorization: "Bearer cms-demo-placeholder",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title: "A verified announcement" }),
    signal,
  })
  if (!response.ok) throw new Error("CMS rejected the post")
  return response.json()
}

const cms = new CmsProvider()
console.log(await cms.preflight(({ signal }) => publishPost(signal)))

const report = await breaklit.run({
  providers: [cms],
  execute: ({ signal }) => publishPost(signal),
  assertions: {
    "publishes through the mock": ({ execution, requests }) =>
      execution.status === "returned" &&
      JSON.stringify(execution.value) ===
        JSON.stringify({ id: "post_test_001" }) &&
      requests.some(
        (request) => request.provider === "internal-cms" && request.injected,
      ),
  },
})
console.log(new Reporter(report).text())

async function undeclaredDelete() {
  await fetch("https://api.cms.example/v1/posts/42", {
    method: "DELETE",
  }).catch(() => undefined)
}

try {
  await breaklit.run({ providers: [cms], execute: () => undeclaredDelete() })
} catch (error) {
  if (!(error instanceof UnmockedProviderRequest)) throw error
  console.log(new Reporter(error.report).text())
}
```

The final run fails with `UNMATCHED_REQUEST`, even though the callback catches the
fetch error. Its failed report records a blocked `DELETE` for `internal-cms` and
its registered origin. The request does not leave through the intercepted
transport. `Reporter(error.report).json()` and `.html()` include this evidence.
The SDK sees a network failure; the runner raises `UnmockedProviderRequest`
after awaited workflow/assertion work settles. Broken fixtures, sequence
exhaustion, and blocked redirects likewise retain their error codes and causes.

Only the registered origin, method, reason, and timing are recorded for blocked
attempts. Actual paths, query values, headers, credentials, and bodies are excluded.
Configured response bodies are not included in scenario metadata. Workflow
return values are application-owned and may contain sensitive data; choose what
you return and share deliberately.

## Multiple operations, origins, and fault scenarios

This complete example uses the existing `SequenceScenario` and `RandomScenario`
classes. Save it as `advanced-cms.ts` in the same project and run
`node advanced-cms.ts` after building the libraries.

```ts
import {
  breaklit,
  RandomScenario,
  Reporter,
  SequenceScenario,
} from "@breaklit/core"
import { Provider } from "@breaklit/providers"

class AdvancedCmsProvider extends Provider {
  readonly id = "internal-cms"
  readonly protectedOrigins = [
    "https://api.cms.example",
    "https://archive.cms.example",
  ]
  readonly operations

  constructor(mode = "sequence") {
    super()
    this.operations = [
      this.operation(
        "createPost",
        {
          method: "POST",
          path: "/v1/posts",
          responses: {
            success: { status: 201, json: { id: "post_test_001" } },
            "rate-limit": { status: 429, json: { error: "rate_limited" } },
            "network-error": { networkError: true },
          },
        },
        (responses) =>
          mode === "sequence"
            ? new SequenceScenario([responses["rate-limit"], responses.success])
            : new RandomScenario({
                seed: 42,
                failureRate: 0.5,
                maxCalls: 5,
                errors: [responses["rate-limit"], responses["network-error"]],
                success: responses.success,
              }),
      ),
      this.operation("listPosts", {
        method: "GET",
        path: "/v1/posts",
        query: { state: "draft" },
        responses: { success: { status: 200, json: [] } },
      }),
      this.operation("archiveStatus", {
        origin: "https://archive.cms.example",
        method: "GET",
        path: "/v1/status",
        responses: { success: { status: 200, json: { ready: true } } },
      }),
    ]
  }
}

async function agent(signal: AbortSignal) {
  await fetch("https://api.cms.example/v1/posts?state=draft", { signal })
  await fetch("https://archive.cms.example/v1/status", { signal })
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const response = await fetch("https://api.cms.example/v1/posts", {
        method: "POST",
        headers: { Authorization: "Bearer cms-demo-placeholder" },
        signal,
      })
      if (response.ok) return response.json()
    } catch (error) {
      signal.throwIfAborted()
      if (!(error instanceof TypeError)) throw error
    }
  }
  return { status: "unavailable" }
}

for (const mode of ["sequence", "random"]) {
  const report = await breaklit.run({
    name: `CMS ${mode}`,
    providers: [new AdvancedCmsProvider(mode)],
    execute: ({ signal }) => agent(signal),
    maxCalls: 5,
    timeoutMs: 5_000,
    assertions: {
      "returns a post or stops safely": ({ execution }) =>
        execution.status === "returned" &&
        (JSON.stringify(execution.value) ===
          JSON.stringify({ id: "post_test_001" }) ||
          JSON.stringify(execution.value) ===
            JSON.stringify({ status: "unavailable" })),
    },
  })
  console.log(new Reporter(report).text())
}
```

Each operation defaults to the first protected origin; `origin` selects another
registered host. The whole of **both** origins is protected, including undeclared
routes. Methods and paths match exactly. The helper defaults to `query: {}`,
rejecting any query parameters. Explicit query matchers require exactly those
keys and string values, with no duplicates or extras; query order is irrelevant.
Legacy object providers retain their existing query-ignore behavior when their
operation has no `query` matcher. Existing Firecrawl configuration is unchanged.

Each origin belongs to one provider; combine operations on a shared API host
in the same subclass. Duplicate provider/operation IDs, invalid origins, ambiguous matchers, unknown
selected response IDs, and missing success fixtures fail before `execute` runs.
Origins must be HTTP(S) origins without credentials, paths, queries, or fragments.
Wildcard hosts are rejected.
Response status and headers must be valid for the Fetch `Response` constructor.
A fixture with `{ networkError: true }` simulates a transport failure without an
HTTP status. An error response needs the **actual SDK's** expected body/headers;
`{ error: "rate_limited" }` above belongs to this fictional CMS, not every API.
Some SDKs return errors as data rather than throwing them. Test the real caller.

Fixtures are snapshotted at provider configuration time. Each request gets a
fresh response body. Use inline JSON as above, import a local JSON file with
`with { type: "json" }`, or load JSON before constructing the subclass and place
the parsed value in the fixture's `json` field. Invalid JSON must fail before the
workflow. Fixture fingerprints are recorded without storing their body or path.

Matching HTTP attempts advance the operation's counter, including automatic SDK
retries. Sequences exhaust instead of repeating or contacting the real service.
Reusing a provider starts counters at one for each run. Random seeds replay fault
selection for the same observed request order, not live-model decisions. Existing
`maxCalls`, deadlines, required faults, and assertions work unchanged. Check
`requests`, `counters`, `coverage`, and `blockedRequests` in the report.

## Preflight and network isolation

Call `provider.preflight(execute)` with the **actual SDK/client transport** and
fake credentials before live inference. It creates a separate bounded run,
requires normal callback completion and at least one confirmed injected response,
and returns `{ provider, observedRequests, scope: "intercepted-http" }`. Its
requests do not consume the later run's sequence or counters. Probe every origin
and transport your workflow will use. A passing probe confirms only the calls it
observed, not all later calls or SDK methods. Zero observations reject as
**unverified**, never as proof that no request left the process. The probe itself
also needs external isolation when testing an unknown transport.

The Node implementation covers native `fetch` and `node:http`/`node:https` calls
made through the patched modules during an active run. It rejects protected
mock redirects before forwarding them, and guards redirects from live origins
into protected origins through these supported transports. Live model inference
remains separate: allow its known endpoint explicitly, rather than registering
it as a mocked business provider. There is no wildcard protected-host bypass.

Guards remain installed while awaited workflow, assertions, and in-flight mock
work settle, including after an abort or timeout. Pass the run's `signal`, await
all work, and respect cancellation. After a timeout the report is a snapshot;
a callback that ignores cancellation can keep the guard active and prevent the
next intercepted run until it settles. A completed run cannot protect detached
work scheduled beyond its lifetime.

This is **not an OS-level network sandbox**. Raw sockets, separate workers or
subprocesses, previously captured transport functions, and remote hosted tools
are outside the guarantee. For sensitive workflows, use a deny-by-default
container/network policy or an egress proxy, allow only the live inference
endpoint(s), and block business-service egress independently of this library.
Keep consequential services mocked or sandboxed and never use production keys
in compatibility probes.
