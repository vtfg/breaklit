import { passthrough } from "msw"
import { http } from "msw/http"
import { setupServer } from "msw/node"

export interface HttpMock {
  method: string
  url: string
  respond: (request: Request) => Response | Promise<Response>
}

export interface HttpInterceptionOptions {
  protectedOrigins: readonly string[]
  mocks: readonly HttpMock[]
}

export class HttpInterceptionError extends Error {
  override readonly name = "HttpInterceptionError"

  constructor(
    readonly code: "UNMATCHED_REQUEST" | "MOCK_RESPONSE_FAILED",
    options?: ErrorOptions,
  ) {
    super(
      code === "UNMATCHED_REQUEST"
        ? "A request to a protected origin has no matching mock."
        : "A mock failed to produce a valid Response.",
      options,
    )
  }
}

const sessionKey = Symbol.for("@faultkit/http/active-session")
const sessionState = globalThis as typeof globalThis & {
  [sessionKey]?: boolean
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
  if (sessionState[sessionKey]) {
    throw new Error("HTTP interception sessions must run sequentially.")
  }

  if (options.protectedOrigins.length === 0) {
    throw new TypeError("At least one protected origin is required.")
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
    }
  })

  let failure: HttpInterceptionError | undefined
  const server = setupServer(
    http.all("*", async ({ request }) => {
      const url = new URL(request.url)
      if (!protectedOrigins.has(url.origin)) {
        return passthrough()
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

      try {
        const response = await mock.respond(request)
        if (!(response instanceof Response)) {
          throw new TypeError("Invalid mock response.")
        }
        return response
      } catch (error) {
        failure ??= new HttpInterceptionError("MOCK_RESPONSE_FAILED", {
          cause: error,
        })
        return Response.error()
      }
    }),
  )

  sessionState[sessionKey] = true
  try {
    server.listen({ onUnhandledFrame: "error" })
    const result = await execute()
    if (failure) throw failure
    return result
  } catch (error) {
    throw failure ?? error
  } finally {
    try {
      server.close()
    } finally {
      delete sessionState[sessionKey]
    }
  }
}
