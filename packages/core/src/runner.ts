import { HttpInterceptionError, withHttpInterception } from "@breaklit/http"
import { log, RunLogs } from "@breaklit/instrumentation"

import { Assertions } from "./assertions"
import { RequestCounters } from "./counters"
import { Coverage } from "./coverage"
import {
  RequestLimitError,
  RunTimeoutError,
  UnmockedProviderRequest,
} from "./errors"
import { RequestRecorder } from "./requests"
import type {
  BlockedRequest,
  RecordedRequest,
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
  tracing,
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

  const providerIds = new Set<string>()
  const ownedOrigins = new Set<string>()
  const providerConfigurations = providers.map((provider) => {
    if (!provider.id.trim() || providerIds.has(provider.id)) {
      throw new TypeError("Provider IDs must be nonempty and unique.")
    }
    providerIds.add(provider.id)
    const protectedOrigins = [
      ...(provider.protectedOrigins ?? [provider.origin]),
    ]
    if (!protectedOrigins.length)
      throw new TypeError("A provider must declare protected origins.")
    for (const protectedOrigin of protectedOrigins) {
      const origin = new URL(protectedOrigin).origin
      if (ownedOrigins.has(origin))
        throw new TypeError(
          "Each protected origin must belong to one provider. Combine its operations in that provider.",
        )
      ownedOrigins.add(origin)
    }
    const operationNames = new Set<string>()
    for (const operation of provider.operations) {
      if (!operation.name.trim() || operationNames.has(operation.name)) {
        throw new TypeError(
          "Operation IDs must be nonempty and unique within a provider.",
        )
      }
      operationNames.add(operation.name)
      if (
        !operation.path.startsWith("/") ||
        operation.path.startsWith("//") ||
        new URL(operation.path, provider.origin).pathname !== operation.path
      ) {
        throw new TypeError(
          "Operation paths must be absolute pathnames without queries or fragments.",
        )
      }
      if (
        !protectedOrigins.some(
          (origin) =>
            new URL(origin).origin ===
            new URL(operation.origin ?? provider.origin).origin,
        )
      ) {
        throw new TypeError(
          "An operation must belong to its provider's protected origins.",
        )
      }
    }
    return { id: provider.id, protectedOrigins }
  })

  const startedAt = performance.now()
  const recording = new RunLogs(logging, startedAt, tracing)
  const controller = new AbortController()
  const counters = new RequestCounters()
  const requestRecorder = new RequestRecorder()
  const scenarios: ScenarioConfiguration[] = []
  const blockedRequests: BlockedRequest[] = []
  let interceptionFailure: HttpInterceptionError | undefined
  let limit: RequestLimit | undefined
  let timeout: RunMetrics["timeout"]
  let execution: RunReport<T>["execution"] | undefined

  const mocks = providers.flatMap(
    ({ id: provider, origin, operations, adapterVersion }) =>
      operations.map(
        ({
          name: operation,
          method,
          path,
          origin: operationOrigin,
          query,
          scenario,
          catalog,
        }) => {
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
            ...("outcomes" in scenario
              ? { steps: [...scenario.outcomes] }
              : {}),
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
            url: new URL(path, operationOrigin ?? origin).href,
            ...(query === undefined ? {} : { query }),
            onResponse: requestRecorder.injected,
            respond: (interceptedRequest: Request) => {
              const requestStartedAt = performance.now()
              const request: RecordedRequest = {
                provider,
                operation,
                number: counters.increment(provider, operation),
                method: method.toUpperCase(),
                scenario: scenario.id,
                startedAtMs: requestStartedAt - startedAt,
                durationMs: 0,
                ...(recording.spanId ? { spanId: recording.spanId } : {}),
              }

              requestRecorder.record(interceptedRequest, request)

              try {
                let selected = scenario

                if ("seed" in selected) {
                  request.seed = selected.seed
                }

                if (request.number > operationMaxCalls) {
                  throw new RequestLimitError(request.number, operationMaxCalls)
                }

                if ("step" in selected) {
                  selected = selected.step(request.number)
                  request.outcome = selected.id
                }

                if (catalog?.includes(selected.id)) request.fault = selected.id

                const response = selected.response()

                if (response.type === "error")
                  request.transport = "network-error"
                else request.status = response.status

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
                  request.error = error.code
                  controller.abort(error)
                }

                throw error
              } finally {
                request.durationMs = performance.now() - requestStartedAt
              }
            },
          }
        },
      ),
  )

  const coverage = new Coverage(scenarios, requiredFaults)

  const { promise: deadline, resolve: resolveDeadline } =
    Promise.withResolvers<RunReport<T>["execution"]>()
  const expire = () => {
    if (timeout) return

    const error = new RunTimeoutError(timeoutMs)
    timeout = { code: error.code, timeoutMs }
    recording.close()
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
      recording.close()
    }

    if (performance.now() - startedAt >= timeoutMs) expire()

    const requests = requestRecorder.snapshot()

    await assertions.evaluate(
      {
        providers: providerConfigurations,
        blockedRequests: structuredClone(blockedRequests),
        runId: recording.id,
        logs: recording.snapshot(),
        droppedLogs: recording.dropped,
        traces: recording.traceSnapshot(),
        droppedSpans: recording.droppedSpans,
        execution,
        scenarios,
        counters: counters.snapshot(),
        requests,
        coverage: coverage.report(requests, limit),
        ...(limit ? { limit } : {}),
        ...(timeout ? { timeout } : {}),
      },
      controller.signal,
    )

    if (performance.now() - startedAt >= timeoutMs) expire()

    return execution
  }

  const work = recording.run(() =>
    (providers.length === 0
      ? executeWorkflow()
      : withHttpInterception(
          {
            protectedOrigins: providerConfigurations.flatMap(
              (provider) => provider.protectedOrigins,
            ),
            onBlocked: (request, reason) => {
              const origin = new URL(request.url).origin
              for (const provider of providerConfigurations) {
                if (
                  !provider.protectedOrigins.some(
                    (value) => new URL(value).origin === origin,
                  )
                )
                  continue
                blockedRequests.push({
                  provider: provider.id,
                  origin,
                  method: request.method,
                  reason,
                  startedAtMs: performance.now() - startedAt,
                  ...(recording.spanId ? { spanId: recording.spanId } : {}),
                })
              }
            },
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

      if (error instanceof HttpInterceptionError && execution) {
        interceptionFailure = error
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
    providers: providerConfigurations,
    blockedRequests: structuredClone(blockedRequests),
    runId: recording.id,
    logs: recording.snapshot(),
    droppedLogs: recording.dropped,
    traces: recording.traceSnapshot(),
    droppedSpans: recording.droppedSpans,
    scenarios,
    counters: counters.snapshot(),
    requests: requestRecorder.snapshot(),
    durationMs: performance.now() - startedAt,
    ...(limit ? { limit } : {}),
    ...(timeout ? { timeout } : {}),
  }

  const observedCoverage = coverage.report(metrics.requests, limit)
  const results = assertions.snapshot()
  const failed =
    Boolean(
      timeout ||
        limit ||
        metrics.droppedLogs ||
        metrics.droppedSpans ||
        interceptionFailure ||
        metrics.blockedRequests.length,
    ) ||
    outcome.status !== (expectExecution ?? "returned") ||
    results.some((result) => result.status !== "passed") ||
    observedCoverage.requirements.some(
      (requirement) => requirement.status !== "exercised",
    )

  const report: RunReport<T> = {
    ...metrics,
    schemaVersion: 1,
    timeoutMs,
    ...(name === undefined ? {} : { name }),
    status: failed ? "failed" : results.length ? "passed" : "unverified",
    execution: outcome,
    coverage: observedCoverage,
    assertions: results,
  }

  if (interceptionFailure)
    throw new UnmockedProviderRequest(interceptionFailure, report)

  return report
}

export const breaklit = { run, log }
