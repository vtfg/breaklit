import { setImmediate as nextTurn } from "node:timers/promises"
import { passthrough } from "msw"
import { http } from "msw/http"
import { setupServer } from "msw/node"

export interface HttpMock {
  method: string
  url: string
  respond: (request: Request) => Response | Promise<Response>
  onResponse?: (request: Request) => void
}

export interface HttpInterceptionOptions {
  protectedOrigins: readonly string[]
  mocks: readonly HttpMock[]
  signal?: AbortSignal
}

export class HttpInterceptionError extends Error {
  override readonly name = "HttpInterceptionError"

  constructor(
    readonly code:
      | "UNMATCHED_REQUEST"
      | "MOCK_RESPONSE_FAILED"
      | "SESSION_ABORTED",
    options?: ErrorOptions,
  ) {
    super(
      code === "UNMATCHED_REQUEST"
        ? "A request to a protected origin has no matching mock."
        : code === "SESSION_ABORTED"
          ? "The HTTP interception session was aborted."
          : "A mock failed to produce a valid Response.",
      options,
    )
  }
}

const sessionKey = Symbol.for("@faultkit/http/active-session")
const sessionState = globalThis as typeof globalThis & {
  [sessionKey]?: true | AbortSignal
}

function parseHttpUrl(value: string): URL {
  const url = new URL(value)
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new TypeError(
      "Mock endpoints and protected origins must be HTTP(S) URLs without credentials or fragments.",
    )
  }
  return url
}

export async function withHttpInterception<T>(
  options: HttpInterceptionOptions,
  execute: () => Promise<T>,
): Promise<T> {
  const active = sessionState[sessionKey]

  if (active) {
    throw new Error(
      active !== true && active.aborted
        ? "HTTP interception sessions must run sequentially. Cancelled work is still running."
        : "HTTP interception sessions must run sequentially.",
    )
  }

  if (options.protectedOrigins.length === 0) {
    throw new TypeError("At least one protected origin is required.")
  }

  if (options.signal?.aborted) {
    throw new HttpInterceptionError("SESSION_ABORTED", {
      cause: options.signal.reason,
    })
  }

  const protectedOrigins = new Set(
    options.protectedOrigins.map((origin) => {
      const url = parseHttpUrl(origin)
      if (url.pathname !== "/" || url.search) {
        throw new TypeError(
          "Protected origins must not contain a path or query.",
        )
      }
      return url.origin
    }),
  )
  const mocks = options.mocks.map((mock) => {
    const url = parseHttpUrl(mock.url)
    if (url.search) {
      throw new TypeError(
        "Mock endpoint URLs must not contain query parameters.",
      )
    }
    if (!protectedOrigins.has(url.origin)) {
      throw new TypeError(
        "Every mock endpoint must belong to a protected origin.",
      )
    }
    return {
      method: mock.method.toUpperCase(),
      origin: url.origin,
      pathname: url.pathname,
      respond: mock.respond,
      onResponse: mock.onResponse,
    }
  })

  let failure: HttpInterceptionError | undefined
  let closing = false
  const responses = new Set<Promise<Response>>()
  const server = setupServer(
    http.all("*", async ({ request }) => {
      const url = new URL(request.url)
      if (!protectedOrigins.has(url.origin)) {
        return passthrough()
      }

      if (closing || options.signal?.aborted) {
        // Yield so cancelled retry loops cannot starve execution deadlines.
        await nextTurn()
        return Response.error()
      }

      const mock = mocks.find(
        (candidate) =>
          candidate.method === request.method &&
          candidate.origin === url.origin &&
          candidate.pathname === url.pathname,
      )
      if (!mock) {
        failure ??= new HttpInterceptionError("UNMATCHED_REQUEST")
        return Response.error()
      }

      let pending: Promise<Response> | undefined

      try {
        pending = Promise.resolve(mock.respond(request))
        responses.add(pending)
        const response = await pending

        if (closing || options.signal?.aborted || request.signal.aborted) {
          return Response.error()
        }

        if (!(response instanceof Response)) {
          throw new TypeError("Invalid mock response.")
        }

        mock.onResponse?.(request)
        return response
      } catch (error) {
        failure ??= new HttpInterceptionError("MOCK_RESPONSE_FAILED", {
          cause: error,
        })
        return Response.error()
      } finally {
        if (pending) responses.delete(pending)
      }
    }),
  )

  sessionState[sessionKey] = options.signal ?? true
  try {
    server.listen({ onUnhandledFrame: "error" })
    const result = await execute()
    if (failure) throw failure

    if (options.signal?.aborted) {
      throw new HttpInterceptionError("SESSION_ABORTED", {
        cause: options.signal.reason,
      })
    }

    return result
  } catch (error) {
    throw failure ?? error
  } finally {
    closing = true
    await Promise.allSettled(responses)

    try {
      server.close()
    } finally {
      delete sessionState[sessionKey]
    }
  }
}
