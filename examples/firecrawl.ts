import { faultkit } from "@faultkit/core"
import { firecrawl } from "@faultkit/providers"
import { Firecrawl } from "firecrawl"

async function agent(maxAttempts: number) {
  const client = new Firecrawl({
    apiKey: "api-key-goes-here",
    // Firecrawl 4.57.0 includes the initial attempt in maxRetries.
    maxRetries: maxAttempts,
  })

  return client.scrape("https://example.com", {
    formats: ["markdown"],
  })
}

const providers = [
  firecrawl({
    scrape: firecrawl.scrape.random({
      seed: 42,
      failureRate: 0.5,
      errors: ["bad-gateway"],
      maxCalls: 4,
      successFixture: { markdown: "# Recovered page" },
    }),
  }),
]

for (const { name, maxAttempts } of [
  { name: "Firecrawl without retries", maxAttempts: 1 },
  { name: "Firecrawl with bounded retries", maxAttempts: 3 },
]) {
  const report = await faultkit.run({
    name,
    execute: () => agent(maxAttempts),
    providers,
    assertions: {
      "returns the recovered page": ({ execution }) =>
        execution.status === "returned" &&
        execution.value.markdown === "# Recovered page",
      "injects a retryable failure": ({ requests }) =>
        requests.some(
          ({ fault, injected }) => fault === "bad-gateway" && injected,
        ),
    },
  })

  console.dir(report, { depth: null, colors: true })
}
