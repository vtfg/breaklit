# @breaklit/core

Run asynchronous workflows under API faults and verify their outcomes.

`breaklit.run()` captures workflow results, request events, application logs, assertions, and fault
coverage. `Reporter` formats console text and JSON and exposes CI exit codes.

`new Reporter(report).html()` returns a standalone offline report viewer. Write
the string to an HTML file and open it in a browser; its file picker can also
inspect existing JSON reports locally. It shows summary, HTTP/application-log
timeline, assertions, coverage, scenario settings, and execution limits. Report
strings are rendered as text, with the same sanitized JSON data and a 10 MiB
input limit. Generated HTML has no external assets or network calls.

The development checkout adds `breaklit.log(name, data?)`, also available from
the production-safe `@breaklit/instrumentation` package. Assertions receive
ordered `logs`, `runId`, and `droppedLogs`. Metadata is excluded by default and
can be configured with `logging`. See the
[instrumentation guide](https://github.com/vtfg/breaklit/tree/main/packages/instrumentation)
for capture limits, redaction, and lifecycle boundaries. The `@breaklit/*`
packages are awaiting publication.

See the [Breaklit guide](https://github.com/vtfg/breaklit#minimal-test) for setup,
assertions, seeded replay, budgets, and supported runtime limits.
