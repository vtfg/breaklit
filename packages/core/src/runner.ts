import { HttpInterceptionError, withHttpInterception } from "@breaklit/http"
import { breaklit as instrumentation, RunLogs } from "@breaklit/instrumentation"

import { Assertions } from "./assertions"
import { RequestCounters } from "./counters"
import { Coverage } from "./coverage"
import { RequestEvents } from "./events"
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
  name,
  assertions: checks,
  requiredFaults,
  expectExecution,
  logging,
}: RunOptions<T>): Promise<RunReport<T>> {
  if (name !== undefined && (typeof name !== "string" || !name.trim())) {
    throw new TypeError("name must be a nonempty string.")
  }

  const assertions = new Assertions(checks, expectExecution)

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
  const logs = new RunLogs(logging, startedAt)
  const controller = new AbortController()
  const counters = new RequestCounters()
  const requests = new RequestEvents()
  const scenarios: ScenarioConfiguration[] = []
  let limit: RequestLimit | undefined
  let timeout: RunMetrics["timeout"]
  let execution: RunReport<T>["execution"] | undefined

  const mocks = providers.flatMap(
    ({ id: provider, origin, operations, adapterVersion }) =>
      operations.map(({ name: operation, method, path, scenario, catalog }) => {
        const operationMaxCalls =
          "maxCalls" in scenario
            ? Math.min(maxCalls ?? Infinity, scenario.maxCalls)
            : (maxCalls ?? 20)

        counters.register(provider, operation)
        const fixtureIds =
          "fixtureIds" in scenario
            ? scenario.fixtureIds
            : scenario.fixtureId
              ? [scenario.fixtureId]
              : []
        scenarios.push({
          provider,
          operation,
          scenario: scenario.id,
          maxCalls: operationMaxCalls,
          ...(adapterVersion ? { adapterVersion } : {}),
          ...(fixtureIds.length ? { fixtureIds: [...fixtureIds] } : {}),
          ...(catalog ? { catalog: [...catalog] } : {}),
          ...("outcomes" in scenario ? { steps: [...scenario.outcomes] } : {}),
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
          onResponse: requests.injected,
          respond: (request: Request) => {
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

            requests.record(request, event)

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

              if (catalog?.includes(selected.id)) event.fault = selected.id

              const response = selected.response()

              if (response.type === "error") event.transport = "network-error"
              else event.status = response.status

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

  const coverage = new Coverage(scenarios, requiredFaults)

  const { promise: deadline, resolve: resolveDeadline } =
    Promise.withResolvers<RunReport<T>["execution"]>()
  const expire = () => {
    if (timeout) return

    const error = new RunTimeoutError(timeoutMs)
    timeout = { code: error.code, timeoutMs }
    logs.close()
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
    } finally {
      logs.close()
    }

    if (performance.now() - startedAt >= timeoutMs) expire()

    const events = requests.snapshot()

    await assertions.evaluate(
      {
        runId: logs.id,
        logs: logs.snapshot(),
        droppedLogs: logs.dropped,
        execution,
        scenarios,
        counters: counters.snapshot(),
        requests: events,
        coverage: coverage.report(events, limit),
        ...(limit ? { limit } : {}),
        ...(timeout ? { timeout } : {}),
      },
      controller.signal,
    )

    if (performance.now() - startedAt >= timeoutMs) expire()

    return execution
  }

  const work = logs.run(() =>
    (providers.length === 0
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
    }),
  )

  let outcome: RunReport<T>["execution"]

  try {
    outcome = await Promise.race([work, deadline])
  } finally {
    clearTimeout(timer)
  }

  if (performance.now() - startedAt >= timeoutMs) expire()

  outcome = execution ?? outcome

  const metrics = {
    runId: logs.id,
    logs: logs.snapshot(),
    droppedLogs: logs.dropped,
    scenarios,
    counters: counters.snapshot(),
    requests: requests.snapshot(),
    durationMs: performance.now() - startedAt,
    ...(limit ? { limit } : {}),
    ...(timeout ? { timeout } : {}),
  }

  const observedCoverage = coverage.report(metrics.requests, limit)
  const results = assertions.snapshot()
  const failed =
    Boolean(timeout || limit || metrics.droppedLogs) ||
    outcome.status !== (expectExecution ?? "returned") ||
    results.some((result) => result.status !== "passed") ||
    observedCoverage.requirements.some(
      (target) => target.status !== "exercised",
    )

  return {
    ...metrics,
    schemaVersion: 1,
    timeoutMs,
    ...(name === undefined ? {} : { name }),
    status: failed ? "failed" : results.length ? "passed" : "unverified",
    execution: outcome,
    coverage: observedCoverage,
    assertions: results,
  }
}

export const breaklit = { run, log: instrumentation.log }
