import { withHttpInterception } from "@faultkit/http"

import { RequestCounters } from "./counters"
import type { RequestEvent, RunOptions, RunReport } from "./types"

async function run<T>({
  execute,
  providers = [],
}: RunOptions<T>): Promise<RunReport<T>> {
  const startedAt = performance.now()
  const counters = new RequestCounters()
  const requests: RequestEvent[] = []

  const mocks = providers.flatMap(({ id: provider, origin, operations }) =>
    operations.map(({ name: operation, method, path, scenario }) => {
      counters.register(provider, operation)

      return {
        method,
        url: new URL(path, origin).href,
        respond: () => {
          const requestStartedAt = performance.now()
          const event: RequestEvent = {
            provider,
            operation,
            requestNumber: counters.increment(provider, operation),
            method: method.toUpperCase(),
            scenario: scenario.id,
            startedAtMs: requestStartedAt - startedAt,
            durationMs: 0,
          }

          requests.push(event)

          try {
            let selected = scenario

            if ("step" in selected) {
              selected = selected.step(event.requestNumber)
              event.outcome = selected.id
            }

            const response = selected.response()
            event.status = response.status

            return response
          } finally {
            event.durationMs = performance.now() - requestStartedAt
          }
        },
      }
    }),
  )

  const executeWorkflow = async (): Promise<RunReport<T>> => {
    try {
      const value = await execute()

      return {
        counters: counters.snapshot(),
        requests: [...requests],
        status: "unverified",
        execution: { status: "returned", value },
      }
    } catch (error) {
      return {
        counters: counters.snapshot(),
        requests: [...requests],
        status: "failed",
        execution: { status: "threw", error },
      }
    }
  }

  if (providers.length === 0) return executeWorkflow()

  return withHttpInterception(
    {
      protectedOrigins: providers.map((provider) => provider.origin),
      mocks,
    },
    executeWorkflow,
  )
}

export const faultkit = { run }
