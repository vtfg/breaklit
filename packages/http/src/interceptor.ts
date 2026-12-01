import { setImmediate as nextTurn } from "node:timers/promises"
import { HttpRequestInterceptor } from "@mswjs/interceptors/http"
import { passthrough } from "msw"
import { defineNetwork, InterceptorSource } from "msw/experimental"
import { http } from "msw/http"

export interface HttpMock {
  method: string
  url: string
  query?: Readonly<Record<string, string>>
  respond: (request: Request) => Response | Promise<Response>
  onResponse?: (request: Request) => void
}

export interface HttpInterceptionOptions {
  protectedOrigins: readonly string[]
  mocks: readonly HttpMock[]
  signal?: AbortSignal
  onBlocked?: (request: Request, reason: HttpBlockReason) => void
}

export type HttpBlockReason =
  | "UNMATCHED_REQUEST"
  | "MOCK_RESPONSE_FAILED"
  | "SESSION_ABORTED"
  | "REDIRECT_BLOCKED"

export class HttpInterceptionError extends Error {
  override readonly name: string = "HttpInterceptionError"

  constructor(
    readonly code: HttpBlockReason,
    options?: ErrorOptions,
  ) {
    super(
      code === "UNMATCHED_REQUEST"
        ? "A request to a protected origin has no matching mock."
        : code === "SESSION_ABORTED"
          ? "The HTTP interception session was aborted."
          : code === "REDIRECT_BLOCKED"
            ? "A protected mock attempted to redirect. Redirect responses are blocked."
            : "A mock failed to produce a valid Response.",
      options,
    )
  }
}

const sessionKey = Symbol.for("@breaklit/http/active-session")
const sessionState = globalThis as typeof globalThis & {
  [sessionKey]?: true | AbortSignal
}

function parseHttpUrl(value: string): URL {
  const url = new URL(value)
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.hostname.includes("*") ||
    url.hash
  ) {
    throw new TypeError(
      "Mock endpoints and protected origins must be HTTP(S) URLs without credentials, fragments, or wildcard hosts.",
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
      query: mock.query === undefined ? undefined : { ...mock.query },
      queryKey:
        mock.query === undefined
          ? undefined
          : JSON.stringify(
              Object.keys(mock.query)
                .sort()
                .map((key) => [key, mock.query?.[key]]),
            ),
      respond: mock.respond,
      onResponse: mock.onResponse,
    }
  })

  for (const [index, mock] of mocks.entries()) {
    if (!/^[A-Z]+$/.test(mock.method))
      throw new TypeError("Invalid HTTP method.")
    if (
      mock.query &&
      Object.values(mock.query).some((value) => typeof value !== "string")
    ) {
      throw new TypeError("Query matchers must contain string values.")
    }
    for (const other of mocks.slice(0, index)) {
      if (
        mock.method !== other.method ||
        mock.origin !== other.origin ||
        mock.pathname !== other.pathname
      )
        continue
      if (
        mock.query === undefined ||
        other.query === undefined ||
        mock.queryKey === other.queryKey
      ) {
        throw new TypeError("Ambiguous HTTP operation matchers.")
      }
    }
  }

  let failure: HttpInterceptionError | undefined
  let closing = false
  const responses = new Set<Promise<Response>>()
  const network = defineNetwork({
    // Cached request methods may lack MSW's initiator metadata.
    sources: [
      new InterceptorSource({ interceptors: [new HttpRequestInterceptor()] }),
    ],
    context: { quiet: true },
    onUnhandledFrame: "error",
    handlers: [
      http.all("*", async ({ request }) => {
        const url = new URL(request.url)
        if (!protectedOrigins.has(url.origin)) {
          return passthrough()
        }

        if (closing || options.signal?.aborted) {
          options.onBlocked?.(request, "SESSION_ABORTED")
          // Yield so cancelled retry loops cannot starve execution deadlines.
          await nextTurn()
          return Response.error()
        }

        const mock = mocks.find(
          (candidate) =>
            candidate.method === request.method &&
            candidate.origin === url.origin &&
            candidate.pathname === url.pathname &&
            (candidate.query === undefined ||
              (url.searchParams.size === Object.keys(candidate.query).length &&
                Object.entries(candidate.query).every(
                  ([key, value]) =>
                    url.searchParams.getAll(key).length === 1 &&
                    url.searchParams.get(key) === value,
                ))),
        )
        if (!mock) {
          failure ??= new HttpInterceptionError("UNMATCHED_REQUEST")
          options.onBlocked?.(request, "UNMATCHED_REQUEST")
          return Response.error()
        }

        let pending: Promise<Response> | undefined

        try {
          pending = Promise.resolve(mock.respond(request))
          responses.add(pending)
          const response = await pending

          if (closing || options.signal?.aborted || request.signal.aborted) {
            options.onBlocked?.(request, "SESSION_ABORTED")
            return Response.error()
          }

          if (!(response instanceof Response)) {
            throw new TypeError("Invalid mock response.")
          }

          if (
            response.status >= 300 &&
            response.status < 400 &&
            response.headers.has("Location")
          ) {
            failure ??= new HttpInterceptionError("REDIRECT_BLOCKED")
            options.onBlocked?.(request, "REDIRECT_BLOCKED")
            return Response.error()
          }

          mock.onResponse?.(request)
          return response
        } catch (error) {
          failure ??= new HttpInterceptionError("MOCK_RESPONSE_FAILED", {
            cause: error,
          })
          options.onBlocked?.(request, "MOCK_RESPONSE_FAILED")
          return Response.error()
        } finally {
          if (pending) responses.delete(pending)
        }
      }),
    ],
  })

  sessionState[sessionKey] = options.signal ?? true
  try {
    await network.enable()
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
      await network.disable()
    } finally {
      delete sessionState[sessionKey]
    }
  }
}
