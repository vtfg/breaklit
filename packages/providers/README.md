# @breaklit/providers

Provider-specific fault scenarios and local success fixtures for Breaklit.

The implemented adapter is `firecrawl({ scrape: scenario })`. It supports rate
limits, server errors, network failures, malformed/incomplete responses,
deterministic sequences, and seeded random faults.

See the [Firecrawl guide](https://github.com/vtfg/breaklit/blob/main/docs/providers/firecrawl.mdx) for
the supported catalog, SDK compatibility, fixtures, and coverage semantics.
