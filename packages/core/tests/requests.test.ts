import dns from "node:dns"
import { expect, it, vi } from "vitest"

import { breaklit, type ProviderDefinition } from "../src/main"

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

  const report = await breaklit.run({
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
      { provider: "first", operation: "read", number: 1, method: "GET" },
      {
        provider: "second",
        operation: "read",
        number: 1,
        method: "GET",
      },
      {
        provider: "first",
        operation: "write",
        number: 1,
        method: "POST",
      },
      { provider: "first", operation: "read", number: 2, method: "GET" },
    ].map((request) => ({
      ...request,
      scenario: "success-fixture",
      injected: true,
      status: 200,
      startedAtMs: expect.any(Number),
      durationMs: expect.any(Number),
    })),
  )

  let previousStartedAtMs = 0

  for (const request of report.requests) {
    expect(request.startedAtMs).toBeGreaterThanOrEqual(previousStartedAtMs)
    expect(request.durationMs).toBeGreaterThanOrEqual(0)

    previousStartedAtMs = request.startedAtMs
  }

  expect(JSON.stringify(report.requests)).not.toContain("private-")
  expect(dns.lookup).not.toHaveBeenCalled()
})
