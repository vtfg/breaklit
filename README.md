# FaultKit

Test how your AI agents behave when the APIs they depend on fail — before those failures happen in production.

FaultKit is an open-source, TypeScript-first resilience testing toolkit for AI
agents and asynchronous workflows. It aims to make realistic API failures easy to
simulate, reproduce, and test against your existing application code.

An API failure can change an agent's next decision: retry a request, choose another
tool, return incomplete information, or stop entirely. FaultKit is designed to
help you inspect that behavior and verify whether the workflow still meets your
success criteria.

## Development

Install [nvm](https://github.com/nvm-sh/nvm), then run:

```sh
nvm install
nvm use
npm install --global pnpm@12.23.0
pnpm install
pnpm test
```

Node.js is pinned in `.nvmrc`, and pnpm is pinned in `package.json`.

| Command                  | Purpose                                               |
| ------------------------ | ----------------------------------------------------- |
| `pnpm build`             | Build all libraries with tsup through Turborepo       |
| `pnpm dev`               | Watch and rebuild all libraries                       |
| `pnpm typecheck`         | Check library and integration test types              |
| `pnpm lint`              | Run the root Biome lint rules                         |
| `pnpm format`            | Format supported files with Biome                     |
| `pnpm check`             | Check formatting, lint rules, and import organization |
| `pnpm test`              | Run source tests without building                     |
| `pnpm demo:interception` | Demonstrate a simulated Firecrawl rate-limit failure  |

The interception demo uses the official Firecrawl SDK with a placeholder key and a
local mocked response.
