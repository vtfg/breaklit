import { faultkit } from "@faultkit/core"
import { firecrawl } from "@faultkit/providers"
import { Firecrawl } from "firecrawl"

async function agent() {
  const client = new Firecrawl({
    apiKey: "api-key-goes-here",
    maxRetries: 3,
  })

  const page = await client.scrape("https://example.com", {
    formats: ["markdown"],
  })

  console.log(page.markdown)
}

const report = await faultkit.run({
  execute: () => agent(),
  providers: [
    firecrawl({
      scrape: firecrawl.scrape.sequence(
        ["bad-gateway", "bad-gateway", "success"],
        { successFixture: { markdown: "# Recovered page" } },
      ),
    }),
  ],
})

console.log(report)
