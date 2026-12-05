import { HttpInterceptionError } from "@breaklit/http"

import type { RunReport } from "./types"

export class UnmockedProviderRequest<
  T = unknown,
> extends HttpInterceptionError {
  override readonly name = "UnmockedProviderRequest"

  constructor(
    error: HttpInterceptionError,
    readonly report: RunReport<T>,
  ) {
    super(error.code, { cause: error.cause })
    const blocked = report.blockedRequests?.[0]
    if (blocked)
      this.message = `${blocked.provider}: blocked ${blocked.method} to protected origin ${blocked.origin} (${blocked.reason}). Inspect error.report for recorded evidence.`
  }
}

export class RequestLimitError extends Error {
  override readonly name = "RequestLimitError"
  readonly code = "MAX_CALLS_EXCEEDED"

  constructor(
    readonly number: number,
    readonly maxCalls: number,
  ) {
    super(
      `Request ${number} exceeds the maximum of ${maxCalls} matching calls.`,
    )
  }
}

export class RunTimeoutError extends Error {
  override readonly name = "RunTimeoutError"
  readonly code = "EXECUTION_TIMEOUT"

  constructor(readonly timeoutMs: number) {
    super(`Workflow execution exceeded ${timeoutMs} milliseconds.`)
  }
}
