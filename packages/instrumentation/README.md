# @breaklit/instrumentation

Record application events and trace function execution during Breaklit runs.
The package has no runtime
package dependencies and requires Node.js 26.13.1 or newer.

```sh
pnpm add @breaklit/instrumentation
```

```ts
import { log } from "@breaklit/instrumentation"

async function publishPost() {
  log("post.publish.attempt")
}
```

`log(name, data?)` is synchronous and returns `undefined`. Outside a
Breaklit workflow it is a no-op and does not inspect metadata. Inside the
workflow it records a named event using Node's `AsyncLocalStorage`, without
requiring a context argument in application functions. The core runner also
exposes the same function as `breaklit.log()`.

Events contain `kind: "log"`, `runId`, `seq`, `name`, `timestamp` (Unix
milliseconds), and `startedAtMs` (elapsed time since run setup). `seq` orders
application logs within one run. HTTP requests have separate numbers. Event order
does not establish cause and effect between concurrent tasks. Run IDs and
timestamps change between runs.

## Metadata policy

Metadata is excluded by default. Configure the runner to capture selected fields:

```ts
logging: {
  metadataKeys: ["postId", "sourceCount", "email"],
  redactKeys: ["email"],
  maxEvents: 1_000,
  maxDataBytes: 2_048,
}
```

Breaklit retains selected fields defined directly on the metadata object when
their values are strings, finite numbers, booleans, or null. It omits nested
values, arrays, functions, non-finite numbers, and getters. Serialization never
calls metadata `toJSON`. Metadata is copied when logged, so later application
changes cannot alter it.

Sensitive field names containing API-key, token, secret, password, credential,
authorization, cookie, header, body, prompt, message, argument, input, or output
terms are redacted to `[REDACTED]`, even when selected. Matching ignores case
and punctuation. `redactKeys` adds case-insensitive exact field names.
Redaction uses field names and cannot detect secrets inside an allowed string.
Keep secrets, prompts, raw tool arguments, and bodies out of log metadata.

There can be at most 32 names in either field list. Field names start with a
letter, contain letters, digits, dots, underscores, or hyphens, and are at most
64 characters. Event names additionally allow colons and are at most 128
characters. Invalid event names are dropped without throwing inside application
code. Invalid runner logging configuration fails before workflow execution.

`maxEvents` defaults to 1,000 and accepts integers from 1 to 10,000.
`maxDataBytes` defaults to 2,048 and accepts integers from 1 to 65,536. The size
limit applies to the complete serialized UTF-8 metadata object. Oversized or
unreadable metadata is omitted with `dataOmitted: true`, preserving the event.
Excess or invalid events increment the report's `droppedLogs`. Any dropped event
fails the run because an incomplete log cannot reliably confirm that an action
was absent.

## Lifecycle and scope

Capture stops when the workflow settles or its deadline expires. Assertions
receive separate copies of the captured logs. Events emitted by assertions or
later detached work are not captured. Concurrent and nested workflows have
separate run contexts. The shared context also supports applications mixing ESM
and CommonJS imports.

Workers, subprocesses, remote tools, and previously created asynchronous
resources may need explicit context propagation and remain outside this API's
guarantee. HTTP-intercepted workflows must still obey the runner's sequential
session restriction. Logs observe instrumented code paths and do not enforce
permissions or network isolation. An absent event means it was not observed,
not that an uninstrumented external effect was impossible.

`RunLogs` is the runner-side context/collector used by `@breaklit/core`.
Applications should use `log()` rather than managing recording contexts.

## Execution tracing

`trace(name, fn)` wraps any function while preserving its TypeScript signature,
receiver, returned value, original promise, and thrown errors. Outside a run it
calls the original function without recording anything.

```ts
import { log, trace } from "@breaklit/instrumentation"

const publishPost = trace("publishPost", async (postId: string) => {
  log("post.publish.attempt")

  return { postId, published: true }
})
```

Inside a run, `report.traces` records `span-start` and `span-end` events with
`spanId`, optional `parentSpanId`, name, run ID, sequence, and timing. End events
include `durationMs` and `outcome` (`returned` or `threw`). A pending call has only
its start event when capture closes. Nested functions have parent spans.
Application logs and intercepted HTTP attempts in the same async context carry
the current `spanId`. SDK retries remain separate HTTP attempts inside one span.
Unwrapped calls have no invented spans.

Arguments, results, and error messages are never captured in trace events.
Use `log()` with an explicit metadata allowlist for safe application details.
Choose static names without secrets, since names are recorded. Invalid names
throw when creating the wrapper, using the same name syntax as log events.

Runner option `tracing: { maxSpans: 1_000 }` bounds recorded invocations. The
default is 1,000 and the supported range is 1 to 10,000. Each retained span uses
at most two events. Excess calls still execute, increment `droppedSpans`, and
fail the report because capture is incomplete. Their logs and HTTP attempts
have no span ID. This limit does not cancel application work.

Await all work before returning from the workflow. Capture stops at workflow
completion or timeout. Tracing follows native promises until settlement.
Non-native thenables, generators, and streams end their span when the function
returns, rather than when consumption finishes. Workers, remote tools, and
detached work have the same context and lifecycle limits as logging.

See the [execution tracing guide](https://github.com/vtfg/breaklit/blob/main/docs/guides/tracing.mdx)
for SDK correlation and assertions.

The exported `Log` and `Trace` types describe the recorded entries.
