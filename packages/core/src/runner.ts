import { HttpInterceptionError, withHttpInterception } from "@faultkit/http"

import { RequestCounters } from "./counters"
import { RequestLimitError } from "./random"
import type {
  RequestEvent,
  RequestLimit,
  RunOptions,
  RunReport,
  ScenarioConfiguration,
} from "./types"

async function run<T>({
  execute,
  providers = [],
}: RunOptions<T>): Promise<RunReport<T>> {
  const startedAt = performance.now()
  const counters = new RequestCounters()
  const requests: RequestEvent[] = []
  const scenarios: ScenarioConfiguration[] = []
  let limit: RequestLimit | undefined
  let report: RunReport<T> | undefined

  const mocks = providers.flatMap(({ id: provider, origin, operations }) =>
    operations.map(({ name: operation, method, path, scenario }) => {
      counters.register(provider, operation)
      scenarios.push({
        provider,
        operation,
        scenario: scenario.id,
        ...("seed" in scenario
          ? {
              seed: scenario.seed,
              failureRate: scenario.failureRate,
              maxCalls: scenario.maxCalls,
              errors: [...scenario.errors],
            }
          : {}),
      })

      return {
        method,
        url: new URL(path, origin).href,
        respond: () => {
          const requestStartedAt = performance.now()
          const event: RequestEvent = {
            provider,
            operation,
            number: counters.increment(provider, operation),
            method: method.toUpperCase(),
            scenario: scenario.id,
            startedAtMs: requestStartedAt - startedAt,
            durationMs: 0,
          }

          requests.push(event)

          try {
            let selected = scenario

            if ("seed" in selected) {
              event.seed = selected.seed
            }

            if ("step" in selected) {
              selected = selected.step(event.number)
              event.outcome = selected.id
            }

            const response = selected.response()
            event.status = response.status

            return response
          } catch (error) {
            if (error instanceof RequestLimitError) {
              limit ??= {
                code: error.code,
                provider,
                operation,
                number: error.number,
                maxCalls: error.maxCalls,
              }
              event.error = error.code
            }

            throw error
          } finally {
            event.durationMs = performance.now() - requestStartedAt
          }
        },
      }
    }),
  )

  const executeWorkflow = async (): Promise<RunReport<T>> => {
    let execution: RunReport<T>["execution"]

    try {
      execution = { status: "returned", value: await execute() }
    } catch (error) {
      execution = { status: "threw", error }
    }

    const metrics = {
      scenarios,
      counters: counters.snapshot(),
      requests: [...requests],
      ...(limit ? { limit } : {}),
    }

    if (execution.status === "threw") {
      report = { ...metrics, status: "failed", execution }
    } else if (limit) {
      report = { ...metrics, status: "failed", execution, limit }
    } else {
      report = { ...metrics, status: "unverified", execution }
    }

    return report
  }

  if (providers.length === 0) return executeWorkflow()

  try {
    return await withHttpInterception(
      {
        protectedOrigins: providers.map((provider) => provider.origin),
        mocks,
      },
      executeWorkflow,
    )
  } catch (error) {
    if (
      error instanceof HttpInterceptionError &&
      error.cause instanceof RequestLimitError &&
      limit &&
      report
    ) {
      return report
    }

    throw error
  }
}

export const faultkit = { run }
