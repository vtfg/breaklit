# @breaklit/core

Run asynchronous workflows under API faults and verify their outcomes.

`breaklit.run()` captures workflow results, request events, application logs, assertions, and fault
coverage. `Reporter` formats console text and JSON and exposes CI exit codes.

The development checkout adds `breaklit.log(name, data?)`, also available from
the production-safe `@breaklit/instrumentation` package. Assertions receive
ordered `logs`, `runId`, and `droppedLogs`. Metadata is excluded by default and
can be configured with `logging`. See the
[instrumentation guide](https://github.com/vtfg/breaklit/tree/main/packages/instrumentation)
for capture limits, redaction, and lifecycle boundaries. The `@breaklit/*`
packages are awaiting publication.

See the [Breaklit guide](https://github.com/vtfg/breaklit#minimal-test) for setup,
assertions, seeded replay, budgets, and supported runtime limits.
