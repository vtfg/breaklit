import assert from "node:assert/strict"
import dns from "node:dns"
import { createServer } from "node:http"
import https from "node:https"
import { Socket } from "node:net"
import { describe, expect, it, vi } from "vitest"

import { HttpInterceptionError, withHttpInterception } from "../src/interceptor"

const apiOrigin = "https://api.example.test"
const endpoint = `${apiOrigin}/items`

function mockEndpoint() {
  return {
    method: "POST",
    url: endpoint,
    respond: () =>
      Response.json(
        { message: "Mock response" },
        { headers: { "x-fixture": "local" } },
      ),
  }
}

function forbidNetwork() {
  return vi.spyOn(dns, "lookup").mockImplementation(() => {
    throw new Error("Unexpected DNS lookup during an intercepted request.")
  })
}

describe("HTTP interception", () => {
  it.each(["fetch", "https"])(
    "intercepts a cached %s method without opening a provider connection",
    async (transport) => {
      const network = forbidNetwork()
      const cachedFetch = globalThis.fetch
      const cachedRequest = https.request
      const onResponse = vi.fn()

      await withHttpInterception(
        {
          protectedOrigins: [apiOrigin],
          mocks: [{ ...mockEndpoint(), onResponse }],
        },
        async () => {
          const status =
            transport === "fetch"
              ? (await cachedFetch(endpoint, { method: "POST" })).status
              : await new Promise<number | undefined>((resolve, reject) => {
                  const request = cachedRequest(
                    endpoint,
                    { method: "POST", agent: false },
                    (response) => {
                      response.resume()
                      response.on("end", () => resolve(response.statusCode))
                    },
                  )
                  request.on("error", reject)
                  request.end()
                })
          expect(status).toBe(200)
        },
      )

      expect(onResponse).toHaveBeenCalledExactlyOnceWith(expect.any(Request))
      expect(network).not.toHaveBeenCalled()
    },
  )

  it("injects a fetch network failure without treating the configured mock as broken", async () => {
    const network = forbidNetwork()
    const onResponse = vi.fn()

    await expect(
      withHttpInterception(
        {
          protectedOrigins: [apiOrigin],
          mocks: [
            { ...mockEndpoint(), respond: () => Response.error(), onResponse },
          ],
        },
        async () => {
          await expect(fetch(endpoint, { method: "POST" })).rejects.toThrow()
          return "handled"
        },
      ),
    ).resolves.toBe("handled")

    expect(onResponse).toHaveBeenCalledExactlyOnceWith(expect.any(Request))
    expect(network).not.toHaveBeenCalled()
  })

  it("matches requests with query strings and preserves mock headers", async () => {
    const network = forbidNetwork()
    const onResponse = vi.fn()
    await withHttpInterception(
      {
        protectedOrigins: [apiOrigin],
        mocks: [{ ...mockEndpoint(), onResponse }],
      },
      async () => {
        const response = await fetch(`${endpoint}?trace=private`, {
          method: "POST",
        })
        expect(response.status).toBe(200)
        expect(response.headers.get("x-fixture")).toBe("local")
        await expect(response.json()).resolves.toEqual({
          message: "Mock response",
        })
      },
    )
    expect(onResponse).toHaveBeenCalledExactlyOnceWith(expect.any(Request))
    expect(network).not.toHaveBeenCalled()
  })

  it("intercepts native node:https requests", async () => {
    const network = forbidNetwork()
    await withHttpInterception(
      { protectedOrigins: [apiOrigin], mocks: [mockEndpoint()] },
      async () => {
        const status = await new Promise<number | undefined>(
          (resolve, reject) => {
            const request = https.request(
              endpoint,
              { method: "POST" },
              (response) => {
                response.resume()
                response.on("end", () => resolve(response.statusCode))
              },
            )
            request.on("error", reject)
            request.setTimeout(1_000, () =>
              request.destroy(new Error("Mocked HTTPS request timed out.")),
            )
            request.end()
          },
        )
        expect(status).toBe(200)
      },
    )
    expect(network).not.toHaveBeenCalled()
  })

  it("rejects an already-aborted session before patching transports", async () => {
    const originalFetch = globalThis.fetch
    const reason = new Error("Cancelled")
    const execute = vi.fn(async () => undefined)

    await expect(
      withHttpInterception(
        {
          protectedOrigins: [apiOrigin],
          mocks: [mockEndpoint()],
          signal: AbortSignal.abort(reason),
        },
        execute,
      ),
    ).rejects.toMatchObject({ code: "SESSION_ABORTED", cause: reason })

    expect(execute).not.toHaveBeenCalled()
    expect(globalThis.fetch).toBe(originalFetch)
  })

  it("blocks matched, unmatched, and native HTTPS traffic after cancellation", async () => {
    const network = forbidNetwork()
    const originalFetch = globalThis.fetch
    const controller = new AbortController()
    const reason = new Error("Cancelled")
    const respond = vi.fn(() => Response.json({ message: "Unused" }))

    await expect(
      withHttpInterception(
        {
          protectedOrigins: [apiOrigin],
          mocks: [{ ...mockEndpoint(), respond }],
          signal: controller.signal,
        },
        async () => {
          controller.abort(reason)

          await expect(fetch(endpoint, { method: "POST" })).rejects.toThrow()
          await expect(fetch(`${apiOrigin}/unknown`)).rejects.toThrow()
          await expect(
            new Promise((resolve, reject) => {
              const request = https.request(
                endpoint,
                { method: "POST" },
                (response) => {
                  response.resume()
                  resolve(response.statusCode)
                },
              )

              request.on("error", reject)
              request.end()
            }),
          ).rejects.toThrow()
        },
      ),
    ).rejects.toMatchObject({ code: "SESSION_ABORTED", cause: reason })

    expect(respond).not.toHaveBeenCalled()
    expect(network).not.toHaveBeenCalled()
    expect(globalThis.fetch).toBe(originalFetch)
  })

  it.each(["session", "request"])(
    "discards an in-flight mock response after %s cancellation",
    async (cancellation) => {
      const network = forbidNetwork()
      const controller = new AbortController()
      const started = Promise.withResolvers<void>()
      const response = Promise.withResolvers<Response>()
      const onResponse = vi.fn()

      const run = withHttpInterception(
        {
          protectedOrigins: [apiOrigin],
          mocks: [
            {
              ...mockEndpoint(),
              onResponse,
              respond: () => {
                started.resolve()
                return response.promise
              },
            },
          ],
          ...(cancellation === "session" ? { signal: controller.signal } : {}),
        },
        async () => {
          const request = fetch(endpoint, {
            method: "POST",
            signal: controller.signal,
          })
          const rejected = expect(request).rejects.toThrow()
          await started.promise

          controller.abort()
          response.resolve(Response.json({ message: "Too late" }))
          await rejected
        },
      )

      if (cancellation === "session") {
        await expect(run).rejects.toMatchObject({ code: "SESSION_ABORTED" })
      } else {
        await run
      }

      expect(onResponse).not.toHaveBeenCalled()
      expect(network).not.toHaveBeenCalled()
    },
  )

  it("retains the guard until pending mock work settles after an aborted fetch", async () => {
    const network = forbidNetwork()
    const originalConnect = Socket.prototype.connect
    const controller = new AbortController()
    const started = Promise.withResolvers<void>()
    const response = Promise.withResolvers<Response>()
    const callbackFinished = Promise.withResolvers<void>()
    const run = withHttpInterception(
      {
        protectedOrigins: [apiOrigin],
        mocks: [
          {
            ...mockEndpoint(),
            respond: () => {
              started.resolve()
              return response.promise
            },
          },
        ],
        signal: controller.signal,
      },
      async () => {
        const request = fetch(endpoint, {
          method: "POST",
          signal: controller.signal,
        })
        const rejected = expect(request).rejects.toThrow()
        await started.promise

        controller.abort()
        await rejected
        callbackFinished.resolve()
      },
    )
    const aborted = expect(run).rejects.toMatchObject({
      code: "SESSION_ABORTED",
    })

    try {
      await callbackFinished.promise

      await expect(fetch(endpoint, { method: "POST" })).rejects.toThrow()
      await expect(
        withHttpInterception(
          { protectedOrigins: [apiOrigin], mocks: [] },
          async () => undefined,
        ),
      ).rejects.toThrow("still running")
      expect(Socket.prototype.connect).not.toBe(originalConnect)
      expect(network).not.toHaveBeenCalled()
    } finally {
      response.resolve(Response.json({ message: "Too late" }))
      await aborted
    }

    expect(Socket.prototype.connect).toBe(originalConnect)
  })

  it.each([
    { method: "GET", path: "/items" },
    { method: "POST", path: "/unknown" },
    { method: "POST", path: "/v1/items" },
  ])(
    "blocks unmatched $method $path even if the workflow catches it",
    async ({ method, path }) => {
      const network = forbidNetwork()
      await expect(
        withHttpInterception(
          { protectedOrigins: [apiOrigin], mocks: [mockEndpoint()] },
          async () => {
            await expect(
              fetch(`${apiOrigin}${path}`, { method }),
            ).rejects.toThrow()
          },
        ),
      ).rejects.toMatchObject({ code: "UNMATCHED_REQUEST" })
      expect(network).not.toHaveBeenCalled()
    },
  )

  it("blocks a throwing mock instead of leaking to the network", async () => {
    const network = forbidNetwork()
    await expect(
      withHttpInterception(
        {
          protectedOrigins: [apiOrigin],
          mocks: [
            {
              ...mockEndpoint(),
              respond: () => {
                throw new Error("Broken fixture")
              },
            },
          ],
        },
        async () => {
          await expect(fetch(endpoint, { method: "POST" })).rejects.toThrow()
        },
      ),
    ).rejects.toMatchObject({ code: "MOCK_RESPONSE_FAILED" })
    expect(network).not.toHaveBeenCalled()
  })

  it("restores patched transports when the callback fails", async () => {
    const originalFetch = globalThis.fetch
    const error = new Error("Workflow failed")
    await expect(
      withHttpInterception(
        { protectedOrigins: [apiOrigin], mocks: [mockEndpoint()] },
        async () => {
          throw error
        },
      ),
    ).rejects.toBe(error)
    expect(globalThis.fetch).toBe(originalFetch)

    await expect(
      withHttpInterception(
        { protectedOrigins: [apiOrigin], mocks: [] },
        async () => "next execution",
      ),
    ).resolves.toBe("next execution")
  })

  it("fails closed when a mock produces no Response", async () => {
    const network = forbidNetwork()
    const onResponse = vi.fn()
    await expect(
      withHttpInterception(
        {
          protectedOrigins: [apiOrigin],
          mocks: [
            {
              ...mockEndpoint(),
              onResponse,
              respond: async () => undefined as never,
            },
          ],
        },
        async () => {
          await expect(fetch(endpoint, { method: "POST" })).rejects.toThrow()
        },
      ),
    ).rejects.toMatchObject({ code: "MOCK_RESPONSE_FAILED" })
    expect(onResponse).not.toHaveBeenCalled()
    expect(network).not.toHaveBeenCalled()
  })

  it.each([
    { protectedOrigins: [], mocks: [] },
    { protectedOrigins: ["https://*.example.test"], mocks: [] },
    { protectedOrigins: [`${apiOrigin}/path`], mocks: [] },
    {
      protectedOrigins: [apiOrigin],
      mocks: [{ ...mockEndpoint(), url: "https://other.example/items" }],
    },
  ])(
    "rejects unsafe mock configuration before executing the workflow",
    async (options) => {
      const execute = vi.fn(async () => undefined)
      await expect(
        withHttpInterception(options, execute),
      ).rejects.toBeInstanceOf(TypeError)
      expect(execute).not.toHaveBeenCalled()
    },
  )

  it("rejects overlapping sessions without disrupting the outer session", async () => {
    const network = forbidNetwork()
    const options = { protectedOrigins: [apiOrigin], mocks: [mockEndpoint()] }
    await withHttpInterception(options, async () => {
      await expect(
        withHttpInterception(options, async () => undefined),
      ).rejects.toThrow("sequentially")
      expect((await fetch(endpoint, { method: "POST" })).status).toBe(200)
    })
    expect(network).not.toHaveBeenCalled()
  })

  it("disambiguates exact query matchers and rejects equivalent matchers before execution", async () => {
    const options = {
      protectedOrigins: [apiOrigin],
      mocks: [
        {
          ...mockEndpoint(),
          query: { state: "draft", version: "1" },
          respond: () => new Response("draft"),
        },
        {
          ...mockEndpoint(),
          query: { state: "published", version: "1" },
          respond: () => new Response("published"),
        },
      ],
    }
    await withHttpInterception(options, async () => {
      expect(
        await (
          await fetch(`${endpoint}?version=1&state=draft`, { method: "POST" })
        ).text(),
      ).toBe("draft")
      expect(
        await (
          await fetch(`${endpoint}?state=published&version=1`, {
            method: "POST",
          })
        ).text(),
      ).toBe("published")
    })
    const execute = vi.fn(async () => undefined)
    await expect(
      withHttpInterception(
        {
          protectedOrigins: [apiOrigin],
          mocks: [
            { ...mockEndpoint(), query: { state: "draft", version: "1" } },
            { ...mockEndpoint(), query: { version: "1", state: "draft" } },
          ],
        },
        execute,
      ),
    ).rejects.toThrow("Ambiguous HTTP operation matchers")
    expect(execute).not.toHaveBeenCalled()
  })

  it("intercepts redirects from an allowed live origin into a protected origin", async () => {
    const server = createServer((_request, response) => {
      response.writeHead(302, { Location: `${apiOrigin}/undeclared` })
      response.end()
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const address = server.address()
    assert.ok(address && typeof address !== "string")
    const network = forbidNetwork()
    try {
      await expect(
        withHttpInterception({ protectedOrigins: [apiOrigin], mocks: [] }, () =>
          fetch(`http://127.0.0.1:${address.port}`),
        ),
      ).rejects.toMatchObject({ code: "UNMATCHED_REQUEST" })
      expect(network).not.toHaveBeenCalled()
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    }
  })

  it("leaves unrelated origins usable and restores protected-origin networking after cleanup", async () => {
    let realRequests = 0
    const server = createServer((_request, response) => {
      realRequests += 1
      response.end("local response")
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const address = server.address()
    assert.ok(address && typeof address !== "string")
    const localOrigin = `http://127.0.0.1:${address.port}`

    try {
      await withHttpInterception(
        { protectedOrigins: [apiOrigin], mocks: [] },
        async () => {
          expect(await (await fetch(localOrigin)).text()).toBe("local response")
        },
      )
      await expect(
        withHttpInterception(
          { protectedOrigins: [localOrigin], mocks: [] },
          async () => {
            await fetch(localOrigin)
          },
        ),
      ).rejects.toBeInstanceOf(HttpInterceptionError)
      expect(realRequests).toBe(1)
      expect(await (await fetch(localOrigin)).text()).toBe("local response")
      expect(realRequests).toBe(2)
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    }
  })
})
