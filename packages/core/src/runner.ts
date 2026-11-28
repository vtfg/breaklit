import { HttpInterceptionError, withHttpInterception } from "@faultkit/http"

import { RequestCounters } from "./counters"
import { RequestLimitError, RunTimeoutError } from "./limits"
import type {
  RequestEvent,
  RequestLimit,
  RunMetrics,
  RunOptions,
  RunReport,
  ScenarioConfiguration,
} from "./types"

async function run<T>({
  execute,
  providers = [],
  maxCalls,
  timeoutMs = 30_000,
}: RunOptions<T>): Promise<RunReport<T>> {
  if (
    maxCalls !== undefined &&
    (!Number.isSafeInteger(maxCalls) || maxCalls < 1)
  ) {
    throw new TypeError("maxCalls must be a positive safe integer.")
  }

  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 0x7fff_ffff
  ) {
    throw new TypeError("timeoutMs must be a positive 32-bit integer.")
  }

  const startedAt = performance.now()
  const controller = new AbortController()
  const counters = new RequestCounters()
  const requests: RequestEvent[] = []
  const scenarios: ScenarioConfiguration[] = []
  let limit: RequestLimit | undefined
  let timeout: RunMetrics["timeout"]
  let execution: RunReport<T>["execution"] | undefined

  const mocks = providers.flatMap(({ id: provider, origin, operations }) =>
    operations.map(({ name: operation, method, path, scenario }) => {
      const operationMaxCalls =
        "maxCalls" in scenario
          ? Math.min(maxCalls ?? Infinity, scenario.maxCalls)
          : (maxCalls ?? 20)

      counters.register(provider, operation)
      scenarios.push({
        provider,
        operation,
        scenario: scenario.id,
        maxCalls: operationMaxCalls,
        ...("seed" in scenario
          ? {
              seed: scenario.seed,
              failureRate: scenario.failureRate,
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

            if (event.number > operationMaxCalls) {
              throw new RequestLimitError(event.number, operationMaxCalls)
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
              controller.abort(error)
            }

            throw error
          } finally {
            event.durationMs = performance.now() - requestStartedAt
          }
        },
      }
    }),
  )

  const { promise: deadline, resolve: resolveDeadline } =
    Promise.withResolvers<RunReport<T>["execution"]>()
  const expire = () => {
    if (timeout) return

    const error = new RunTimeoutError(timeoutMs)
    timeout = { code: error.code, timeoutMs }
    controller.abort(error)
    resolveDeadline({ status: "pending" })
  }
  const remainingMs = timeoutMs - (performance.now() - startedAt)
  const timer = setTimeout(expire, Math.max(1, remainingMs))

  if (remainingMs <= 0) expire()

  const executeWorkflow = async (): Promise<RunReport<T>["execution"]> => {
    try {
      controller.signal.throwIfAborted()
      execution = {
        status: "returned",
        value: await execute({ signal: controller.signal }),
      }
    } catch (error) {
      execution = { status: "threw", error }
    }

    if (performance.now() - startedAt >= timeoutMs) expire()

    return execution
  }

  const work = (
    providers.length === 0
      ? executeWorkflow()
      : withHttpInterception(
          {
            protectedOrigins: providers.map((provider) => provider.origin),
            mocks,
            signal: controller.signal,
          },
          executeWorkflow,
        )
  ).catch((error: unknown) => {
    if (
      error instanceof HttpInterceptionError &&
      execution &&
      ((error.cause instanceof RequestLimitError && limit) ||
        (error.code === "SESSION_ABORTED" && controller.signal.aborted))
    ) {
      return execution
    }

    throw error
  })

  let outcome: RunReport<T>["execution"]

  try {
    outcome = await Promise.race([work, deadline])
  } finally {
    clearTimeout(timer)
  }

  if (performance.now() - startedAt >= timeoutMs) expire()

  outcome = execution ?? outcome

  const metrics = {
    scenarios,
    counters: counters.snapshot(),
    requests: requests.map((event) => ({ ...event })),
    ...(limit ? { limit } : {}),
    ...(timeout ? { timeout } : {}),
  }

  if (outcome.status !== "returned") {
    return { ...metrics, status: "failed", execution: outcome }
  }

  if (timeout) {
    return { ...metrics, status: "failed", execution: outcome, timeout }
  }

  if (limit) {
    return { ...metrics, status: "failed", execution: outcome, limit }
  }

  return { ...metrics, status: "unverified", execution: outcome }
}

export const faultkit = { run }
