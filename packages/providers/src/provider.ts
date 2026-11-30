import { createHash } from "node:crypto"
import {
  breaklit,
  type ProviderDefinition,
  type ProviderOperation,
  type RunOptions,
  type Scenario,
  type ScenarioDefinition,
} from "@breaklit/core"

export type HttpFixture =
  | {
      status: number
      json?: unknown
      headers?: Readonly<Record<string, string>>
    }
  | { networkError: true }

export interface OperationOptions<R extends Record<string, HttpFixture>> {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS"
  path: string
  origin?: string
  query?: Readonly<Record<string, string>>
  responses: R & { success: Exclude<HttpFixture, { networkError: true }> }
}

type Responses<R> = { readonly [K in keyof R]: Scenario & { readonly id: K } }

class FixtureScenario implements Scenario {
  readonly fixtureId: string
  private readonly fixture: Response

  constructor(
    readonly id: string,
    fixture: HttpFixture,
  ) {
    const body =
      "networkError" in fixture ? undefined : JSON.stringify(fixture.json)
    if ("networkError" in fixture) {
      if (fixture.networkError !== true)
        throw new TypeError("networkError must be true.")
      this.fixture = Response.error()
    } else {
      const headers = new Headers(fixture.headers)
      if (body !== undefined && !headers.has("Content-Type"))
        headers.set("Content-Type", "application/json")
      this.fixture = new Response(body, { status: fixture.status, headers })
    }
    this.fixtureId = createHash("sha256")
      .update(
        JSON.stringify([
          id,
          this.fixture.status,
          [...this.fixture.headers],
          body,
        ]),
      )
      .digest("hex")
    this.fixtureId = `sha256:${this.fixtureId}`
  }

  response(): Response {
    return this.fixture.clone()
  }
}

export abstract class Provider implements ProviderDefinition {
  abstract readonly id: string
  abstract readonly protectedOrigins: readonly string[]
  abstract readonly operations: readonly ProviderOperation[]

  get origin(): string {
    const origin = this.protectedOrigins[0]
    if (!origin)
      throw new TypeError("A provider must declare a protected origin.")
    return origin
  }

  protected operation<
    const N extends string,
    const R extends Record<string, HttpFixture>,
  >(
    name: N,
    options: OperationOptions<R>,
    select?: (
      responses: Responses<
        R & { success: Exclude<HttpFixture, { networkError: true }> }
      >,
    ) => ScenarioDefinition,
  ): ProviderOperation & { name: N } {
    if (
      !options.responses.success ||
      "networkError" in options.responses.success
    ) {
      throw new TypeError(`${name} requires a successful HTTP fixture.`)
    }
    if (
      options.responses.success.status < 200 ||
      options.responses.success.status >= 300
    ) {
      throw new TypeError(`${name} requires a 2xx success fixture.`)
    }

    const responses = Object.fromEntries(
      Object.entries(options.responses).map(([id, fixture]) => {
        if (!id.trim()) throw new TypeError("Response IDs must be nonempty.")
        return [id, new FixtureScenario(id, fixture)]
      }),
    ) as unknown as Responses<
      R & { success: Exclude<HttpFixture, { networkError: true }> }
    >
    const scenario = select ? select(responses) : responses.success
    const ids =
      "outcomes" in scenario
        ? scenario.outcomes
        : "errors" in scenario
          ? [
              ...scenario.errors,
              ...(scenario.successId ? [scenario.successId] : []),
            ]
          : [scenario.id]

    for (const id of ids) {
      if (!Object.hasOwn(responses, id)) {
        throw new TypeError(`Unknown response ${id} for ${name}.`)
      }
    }

    return {
      name,
      method: options.method,
      path: options.path,
      ...(options.origin === undefined ? {} : { origin: options.origin }),
      query: { ...options.query },
      catalog: Object.keys(responses).filter((id) => id !== "success"),
      scenario,
    }
  }

  async preflight<T>(execute: RunOptions<T>["execute"]): Promise<{
    provider: string
    observedRequests: number
    scope: "intercepted-http"
  }> {
    const report = await breaklit.run({
      providers: [this],
      execute,
      expectExecution: "returned",
    })
    const observedRequests = report.requests.filter(
      (request) => request.injected,
    ).length
    if (report.status !== "passed" || observedRequests === 0) {
      throw new Error(
        `Preflight for ${this.id} did not confirm successful interception. The transport is unverified.`,
      )
    }
    return { provider: this.id, observedRequests, scope: "intercepted-http" }
  }
}
