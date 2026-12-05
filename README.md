# Breaklit

Break your agents on purpose.

Inject API failures into your agents and see how they respond. Check whether they
retry, use a fallback, hand off, or stop safely.

Breaklit is a TypeScript test runner that works with your existing agent function
and the real provider SDK. Choose a fault, run your agent, and assert the outcome.

## Installation

Requires Node.js 26.13.1 or newer.

```sh
npm install --save-dev @breaklit/core @breaklit/providers
npm install firecrawl@4.57.0
```

## Documentation

- [Quickstart](docs/quickstart.mdx)
- [Firecrawl](docs/providers/firecrawl.mdx) and [scenarios](docs/guides/scenarios.mdx)
- [Assertions](docs/guides/assertions.mdx), [logs](docs/guides/logging.mdx), and [reports](docs/guides/reports.mdx)
- [Execution tracing](docs/guides/tracing.mdx)
- [Execution limits and isolation](docs/guides/limits-and-isolation.mdx)
- [Custom providers](docs/providers/custom-providers.mdx)

## Customer-support example

[The Sneaker Store](examples/customer-support/README.md) is a complete Hono
application with a chat UI and a live OpenAI agent through Vercel AI SDK. Compare
agent versions under simulated Firecrawl failures and inspect the Breaklit report.
The UI is in Portuguese, and the README is in English. The example declares its
own dependencies and scripts.
OpenAI inference is live and can incur charges.

## Development

```sh
git clone https://github.com/vtfg/breaklit.git
cd breaklit
nvm install
nvm use
npm install --global pnpm@12.23.0
pnpm install --frozen-lockfile
```

Run source tests before building:

```sh
pnpm check
pnpm typecheck
pnpm test
pnpm build
pnpm check:packages
```

Use `pnpm docs:dev` to preview the Mintlify documentation locally and
`pnpm docs:check` to validate pages and links. See the
[development guide](docs/development.mdx) for all commands and release preparation.

## License

[MIT](LICENSE).
