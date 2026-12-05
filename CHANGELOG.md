# Changelog

## Unreleased

## 0.2.0 — 2026-12-05

### Breaking changes

- Import `log` directly from `@breaklit/instrumentation`. The package no longer
  exports a `breaklit` object. Replace `breaklit.log(...)` with `log(...)` in
  application instrumentation. `@breaklit/core` retains `breaklit.run()` and
  `breaklit.log()`.
- Rename the recorded entry types: `LogEvent` is now `Log`, and `RequestEvent`
  is now `RecordedRequest`. Update type imports from instrumentation and core.
  Execution tracing uses `Trace` for entries in the `traces` collection.
- Use matching 0.2.0 versions of all four Breaklit packages for the updated shared
  logging and tracing context.

### Added

- Export generic `trace(name, fn)` from instrumentation. Record nested function
  spans while preserving types, receivers, return values, native promises, and
  original thrown values.
- Include `traces` and `droppedSpans` in reports and assertions. Correlate HTTP
  attempts, blocked requests, and application logs through `spanId`.
- Show execution spans and correlation IDs in terminal reports. Keep trace data
  in JSON without recording arguments, results, or error messages in spans.
- Bound trace retention with `tracing.maxSpans`, preserve timeout snapshots, and
  report incomplete capture without changing application execution.
- Trace every customer-support tool handler and document the new API with an
  SDK retry example. Nested HTML span visualization remains a later feature.

### Changed

- Move public documentation to Mintlify, with a tutorial showing a real agent,
  a failing provider lookup, behavioral assertions, and a recovery fix.
- Keep customer support as the complete agent example with its own dependencies
  and an English README. The application's UI and prompts remain Portuguese.
- Consolidate core error classes in `errors.ts` and inline report assets in
  `html.ts`.

## 0.1.1 — 2026-12-01

- Fix interception of requests made through cached native `fetch` and HTTPS
  methods when MSW initiator metadata is unavailable. Configured mocks and
  protected-origin guards now handle these requests instead of forwarding them.
- Use MSW's general HTTP interceptor with `@mswjs/interceptors` pinned to 0.45.14,
  and verify cached requests without provider DNS access.
- Align all four library packages at 0.1.1 so core and providers use the corrected
  HTTP package.
- Fix the customer-support example's Vercel entry point, Node type resolution,
  asset configuration, and startup diagnostics.
- Update installation and logging documentation to reflect npm availability.

## 0.1.0 — 2026-11-28

Initial MVP prepared November 28; the `@breaklit/*` packages were published
November 30 with application logging, HTML reports, and custom providers.

- Add The Sneaker Store support showcase in Brazilian Portuguese with Hono, a floating chat, live OpenAI
  decisions, next-conversation Firecrawl presets, and inspectable resilience reports.

- Add class-based custom HTTP providers with typed fixtures, protected origins,
  strict query matching, existing sequence/random scenarios, and transport preflights.
- Retain blocked-request evidence in failed reports and the HTML timeline, reject
  redirects and ambiguous matchers, and demonstrate a custom CMS in the live agent.

- Add a standalone offline HTML report viewer with local JSON loading, timeline
  filters, assertions, coverage evidence links, and replay metadata.
- Rebrand the project, package scope, and public API as Breaklit and `@breaklit/*`.
- Add lightweight application logging through `@breaklit/instrumentation` and
  `breaklit.log()`, with isolated run contexts, metadata controls, and capture limits.
- Expose ordered logs in assertions and reports, and verify publication milestones
  in the live product-announcement agent.

First release for the Firecrawl scrape testing workflow.

- Run arbitrary asynchronous workflows with typed results and original errors.
- Inject rate limits, server errors, network failures, malformed JSON, and
  incomplete success responses through the real Firecrawl SDK.
- Configure explicit fault/success sequences and seeded random scenarios with
  local markdown fixtures.
- Observe requests and SDK retries with independent operation counters, request
  timelines, confirmed injections, and fault/sequence coverage.
- Verify application outcomes with named assertions and required fault targets.
- Bound execution with matching-call budgets, deadlines, cancellation signals,
  and protected-origin guards.
- Format console and JSON reports and expose explicit CI exit codes.
- Provide ESM/CommonJS packages and declarations for Node.js 26.13.1 or newer.

Compatibility is verified with Firecrawl 4.57.0 and MSW 3.0.8. See the
[usage guide](https://github.com/vtfg/breaklit#readme) for scenario configuration, replay requirements, data
handling, and transport/cancellation boundaries.
