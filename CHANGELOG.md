# Changelog

## Unreleased

- Intercept HTTP requests made through cached fetch and HTTPS methods, retaining
  protected-origin guards when MSW initiator metadata is unavailable.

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

## 0.1.0 — 2026-11-28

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
