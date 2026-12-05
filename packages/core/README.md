# @breaklit/core

Break your agents on purpose. Inject API failures into asynchronous workflows
and verify how they respond.

`breaklit.run()` captures workflow results, request events, application logs,
assertions, and fault coverage. `Reporter` formats terminal text and JSON and
provides CI exit codes.

`new Reporter(report).html()` returns a standalone offline report viewer. Write
the string to an HTML file and open it in a browser. Its file picker can also
inspect existing JSON reports locally. It shows a summary, a timeline of HTTP
requests and application logs, assertions, coverage, scenario settings, and execution limits. Report
strings are rendered as text, with the same sanitized JSON data and a 10 MiB
input limit. Generated HTML has no external assets or network calls.

The runner exposes `breaklit.log(name, data?)`. Application code can import
`log` directly from the lightweight `@breaklit/instrumentation` package. Assertions receive
ordered `logs`, `runId`, and `droppedLogs`. Metadata is excluded by default and
can be configured with `logging`. See the
[instrumentation guide](https://github.com/vtfg/breaklit/blob/main/docs/guides/logging.mdx)
for capture limits, redaction, and lifecycle boundaries.

Import `trace(name, fn)` from `@breaklit/instrumentation` to record function
boundaries. Reports and assertions receive `traces` events, while HTTP attempts
and logs carry the enclosing `spanId`. Configure `tracing.maxSpans` to bound
capture. Dropped spans fail the run without changing function execution.
Terminal and JSON reports include traces. Nested HTML visualization is planned
next. See the [tracing guide](https://github.com/vtfg/breaklit/blob/main/docs/guides/tracing.mdx).

`RecordedRequest`, `Log`, and `Trace` are the exported types for entries in
`requests`, `logs`, and `traces`.

See the [Breaklit guide](https://github.com/vtfg/breaklit/blob/main/docs/quickstart.mdx) for setup,
assertions, seeded replay, budgets, and supported runtime limits.
