# @breaklit/instrumentation

Run-scoped application events for Breaklit, with no framework, HTTP interception,
or other runtime package dependencies. Requires Node.js 26.13.1 or newer.
This package is part of the unreleased development checkout.

```ts
import { breaklit } from "@breaklit/instrumentation"

async function publishPost() {
  breaklit.log("post.publish.attempt")
}
```

`breaklit.log(name, data?)` is synchronous and returns `undefined`. Outside a
Breaklit workflow it is a no-op and does not inspect metadata. Inside the
workflow it records a named event using Node's `AsyncLocalStorage`, without
requiring a context argument in application functions. The core runner also
exposes `breaklit.log()` as a convenience.

Events contain `kind: "log"`, `runId`, `seq`, `name`, `timestamp` (Unix
milliseconds), and `startedAtMs` (elapsed time since run setup). `seq` orders
application logs within one run; it is separate from HTTP request numbers and
does not prove causality among concurrent tasks. Run IDs and timestamps are not
deterministic replay identifiers.

## Metadata policy

Only event names are captured by default. The runner can opt into selected
metadata fields:

```ts
logging: {
  metadataKeys: ["postId", "sourceCount", "email"],
  redactKeys: ["email"],
  maxEvents: 1_000,
  maxDataBytes: 2_048,
}
```

Only explicitly selected own data properties containing strings, finite numbers,
booleans, or null are retained. Nested values, arrays, functions, non-finite
numbers, and getters are omitted. Serialization never calls metadata `toJSON`.
Metadata is copied when logged, so later application changes cannot alter it.

Sensitive field names containing API-key, token, secret, password, credential,
authorization, cookie, header, body, prompt, message, argument, input, or output
terms are redacted to `[REDACTED]`, even when selected. Matching ignores case
and punctuation. `redactKeys` adds case-insensitive exact field names.
Redaction is based on field names; it cannot recognize secrets hidden in otherwise
allowed strings. Never pass secrets, prompts, raw tool arguments, or bodies.

There can be at most 32 names in either field list. Field names start with a
letter, contain letters, digits, dots, underscores, or hyphens, and are at most
64 characters. Event names additionally allow colons and are at most 128
characters. Invalid event names are dropped without throwing inside application
code. Invalid runner logging configuration fails before workflow execution.

`maxEvents` defaults to 1,000 and accepts integers from 1 to 10,000.
`maxDataBytes` defaults to 2,048 and accepts integers from 1 to 65,536. The size
limit applies to the complete serialized UTF-8 metadata object. Oversized or
unreadable metadata is omitted with `dataOmitted: true`, preserving the event.
Excess or invalid events increment the report's `droppedLogs`; any dropped events
fail the run so absence assertions cannot certify an incomplete capture.

## Lifecycle and scope

Capture stops when the workflow settles or its deadline expires. Assertions
receive detached log snapshots; assertion-generated and later detached events
are not captured. Concurrent and nested workflows have separate run contexts.
The shared context also supports applications mixing ESM and CommonJS imports.

Workers, subprocesses, remote tools, and previously created asynchronous
resources may need explicit context propagation and remain outside this API's
guarantee. HTTP-intercepted workflows must still obey the runner's sequential
session restriction. Logs observe instrumented code paths and do not enforce
permissions or network isolation. An absent event means it was not observed,
not that an uninstrumented external effect was impossible.

`RunLogs` is the runner-side context/collector used by `@breaklit/core`.
Applications should use `breaklit.log()` rather than managing recording contexts.
