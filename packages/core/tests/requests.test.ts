import dns from "node:dns"
import { expect, it, vi } from "vitest"

import { faultkit, type ProviderDefinition } from "../src/main"

it("reports independent operation counts and response events without request data", async () => {
  vi.spyOn(dns, "lookup").mockImplementation(() => {
    throw new Error("Unexpected DNS lookup.")
  })

  const scenario = {
    id: "success-fixture",
    response: () => Response.json({ message: "private-response" }),
  }

  const first: ProviderDefinition = {
    id: "first",
    origin: "https://first.example.test",
    operations: [
      { name: "read", method: "GET", path: "/items", scenario },
      { name: "write", method: "POST", path: "/items", scenario },
      { name: "unused", method: "GET", path: "/unused", scenario },
    ],
  }

  const second: ProviderDefinition = {
    id: "second",
    origin: "https://second.example.test",
    operations: [{ name: "read", method: "GET", path: "/items", scenario }],
  }

  const report = await faultkit.run({
    providers: [first, second],
    execute: async () => {
      await fetch(`${first.origin}/items?token=private-query`, {
        headers: {
          Authorization: "Bearer private-authorization",
          Cookie: "session=private-cookie",
        },
      })

      await fetch(`${second.origin}/items`)

      await fetch(`${first.origin}/items`, {
        method: "POST",
        body: "private-body",
      })

      await fetch(`${first.origin}/items`)
    },
  })

  expect(report).toMatchObject({
    status: "unverified",
    counters: [
      { provider: "first", operation: "read", count: 2 },
      { provider: "first", operation: "write", count: 1 },
      { provider: "first", operation: "unused", count: 0 },
      { provider: "second", operation: "read", count: 1 },
    ],
  })

  expect(report.requests).toEqual(
    [
      { provider: "first", operation: "read", requestNumber: 1, method: "GET" },
      {
        provider: "second",
        operation: "read",
        requestNumber: 1,
        method: "GET",
      },
      {
        provider: "first",
        operation: "write",
        requestNumber: 1,
        method: "POST",
      },
      { provider: "first", operation: "read", requestNumber: 2, method: "GET" },
    ].map((event) => ({
      ...event,
      scenario: "success-fixture",
      status: 200,
      startedAtMs: expect.any(Number),
      durationMs: expect.any(Number),
    })),
  )

  let previousStartedAtMs = 0

  for (const event of report.requests) {
    expect(event.startedAtMs).toBeGreaterThanOrEqual(previousStartedAtMs)
    expect(event.durationMs).toBeGreaterThanOrEqual(0)

    previousStartedAtMs = event.startedAtMs
  }

  expect(JSON.stringify(report.requests)).not.toContain("private-")
  expect(dns.lookup).not.toHaveBeenCalled()
})
