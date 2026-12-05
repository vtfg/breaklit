import { reportHtml } from "./html"
import type { RunReport } from "./types"

export class Reporter<T> {
  constructor(private readonly report: RunReport<T>) {}

  get exitCode(): 0 | 1 | 2 {
    return this.report.status === "passed"
      ? 0
      : this.report.status === "failed"
        ? 1
        : 2
  }

  text(): string {
    const report = this.report
    const lines = [
      `Breaklit — ${report.name ?? "Workflow"}`,
      `Result: ${report.status.toUpperCase()}`,
      `Workflow: ${report.execution.status}`,
      `Run: ${report.runId}`,
      `Duration: ${report.durationMs.toFixed(1)} ms`,
    ]

    if (
      report.execution.status === "threw" &&
      report.execution.error instanceof Error
    ) {
      lines.push(
        `${report.execution.error.name}: ${report.execution.error.message}`,
      )
    }

    if (report.providers?.length)
      lines.push("", "Protected providers (intercepted HTTP only):")
    for (const provider of report.providers ?? []) {
      lines.push(`  ${provider.id}: ${provider.protectedOrigins.join(", ")}`)
    }
    for (const blockedRequest of report.blockedRequests ?? []) {
      lines.push(
        `Blocked: ${blockedRequest.provider} ${blockedRequest.method} ${blockedRequest.origin} → ${blockedRequest.reason}${blockedRequest.spanId ? ` [${blockedRequest.spanId}]` : ""}`,
      )
    }

    for (const configuration of report.scenarios) {
      lines.push(
        "",
        `${configuration.provider}.${configuration.operation}: ${configuration.scenario}`,
      )
      if (configuration.seed !== undefined)
        lines.push(`Seed: ${configuration.seed}`)
      if (configuration.failureRate !== undefined)
        lines.push(`Failure rate: ${configuration.failureRate}`)
      lines.push(`Request budget: ${configuration.maxCalls}`)
    }

    for (const operation of report.coverage.operations) {
      lines.push(
        "",
        `Coverage ${operation.provider}.${operation.operation}: ${operation.status}`,
      )
      for (const fault of operation.faults) {
        const positions = fault.numbers.length
          ? ` (#${fault.numbers.join(", #")})`
          : ""
        lines.push(`  ${fault.fault}: ${fault.status}${positions}`)
      }
      for (const step of operation.steps) {
        lines.push(`  Step #${step.number} ${step.outcome}: ${step.status}`)
      }
    }

    for (const requirement of report.coverage.requirements) {
      lines.push(
        `Required ${requirement.provider}.${requirement.operation} ${requirement.fault}${requirement.number === undefined ? "" : ` #${requirement.number}`}: ${requirement.status}`,
      )
    }

    if (report.requests.length) lines.push("", "Request timeline:")
    for (const request of report.requests) {
      lines.push(
        `  +${request.startedAtMs.toFixed(1)} ms ${request.provider}.${request.operation} #${request.number} ${request.outcome ?? request.scenario} → ${request.status ?? request.transport ?? request.error ?? "no response"} (${request.injected ? "injected" : "not injected"}, ${request.durationMs.toFixed(1)} ms)${request.spanId ? ` [${request.spanId}]` : ""}`,
      )
    }

    if (report.traces?.length) {
      lines.push("", "Execution trace:")

      const ends = new Map(
        report.traces
          .filter((trace) => trace.kind === "span-end")
          .map((trace) => [trace.spanId, trace]),
      )

      for (const trace of report.traces) {
        if (trace.kind !== "span-start") continue

        const end = ends.get(trace.spanId)
        const parent = trace.parentSpanId
          ? ` (parent ${trace.parentSpanId})`
          : ""
        const outcome = end
          ? `${end.outcome} (${end.durationMs.toFixed(1)} ms)`
          : "pending"

        lines.push(
          `  +${trace.startedAtMs.toFixed(1)} ms ${trace.spanId} ${trace.name}${parent} → ${outcome}`,
        )
      }
    }

    if (report.droppedSpans) {
      lines.push(
        `Spans dropped: ${report.droppedSpans}. Captured execution trace is incomplete.`,
      )
    }

    lines.push(
      "",
      report.logs.length
        ? "Application logs:"
        : "Application logs: none observed",
    )
    for (const log of report.logs) {
      lines.push(
        `  +${log.startedAtMs.toFixed(1)} ms #${log.seq} ${log.name}${log.data ? ` ${JSON.stringify(log.data)}` : ""}${log.dataOmitted ? " (metadata omitted)" : ""}${log.spanId ? ` [${log.spanId}]` : ""}`,
      )
    }
    if (report.droppedLogs)
      lines.push(
        `Application logs dropped: ${report.droppedLogs}; captured behavior is incomplete.`,
      )

    if (report.assertions.length) lines.push("", "Assertions:")
    for (const assertion of report.assertions) {
      lines.push(`  ${assertion.name}: ${assertion.status}`)
      if (assertion.error instanceof Error)
        lines.push(`    ${assertion.error.message}`)
    }
    if (report.limit)
      lines.push(
        `Request budget exceeded: ${report.limit.provider}.${report.limit.operation} #${report.limit.number}`,
      )
    if (report.timeout)
      lines.push(`Execution timeout: ${report.timeout.timeoutMs} ms`)

    return lines.join("\n")
  }

  json(): string {
    const report = this.report

    return JSON.stringify(
      {
        ...report,
        execution:
          report.execution.status === "threw"
            ? { status: "threw", error: this.error(report.execution.error) }
            : report.execution,
        assertions: report.assertions.map(({ error, ...result }) => ({
          ...result,
          ...(error === undefined ? {} : { error: this.error(error) }),
        })),
      },
      null,
      2,
    )
  }

  html(): string {
    return reportHtml(this.json())
  }

  private error(error: unknown): unknown {
    if (error instanceof Error)
      return { name: error.name, message: error.message }
    if (
      error === null ||
      ["string", "number", "boolean"].includes(typeof error)
    )
      return error

    return { name: "ThrownValue", type: typeof error }
  }
}
