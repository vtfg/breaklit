# @faultkit/core

Run asynchronous workflows under API faults and verify their outcomes.

`faultkit.run()` captures workflow results, request events, application logs, assertions, and fault
coverage. `Reporter` formats console text and JSON and exposes CI exit codes.

The development checkout adds `faultkit.log(name, data?)`, also available from
the production-safe `@faultkit/instrumentation` package. Assertions receive
ordered `logs`, `runId`, and `droppedLogs`. Metadata is excluded by default and
can be configured with `logging`. See the
[instrumentation guide](https://github.com/vtfg/faultkit/tree/main/packages/instrumentation)
for capture limits, redaction, and lifecycle boundaries. Logging is unreleased
and is not available in the published 0.1.0 package.

See the [FaultKit guide](https://github.com/vtfg/faultkit#minimal-test) for setup,
assertions, seeded replay, budgets, and supported runtime limits.
