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
