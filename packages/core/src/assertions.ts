import type {
  Assertion,
  AssertionResult,
  RunContext,
  RunObservation,
} from "./types"

export class Assertions<T> {
  private readonly checks: { check: Assertion<T>; result: AssertionResult }[]
  private readonly execution: AssertionResult | undefined

  constructor(
    definitions: Record<string, Assertion<T>> = {},
    expected?: "returned" | "threw",
  ) {
    if (
      expected !== undefined &&
      expected !== "returned" &&
      expected !== "threw"
    ) {
      throw new TypeError("expectExecution must be returned or threw.")
    }

    this.checks = Object.entries(definitions).map(([name, check]) => {
      if (!name.trim() || typeof check !== "function") {
        throw new TypeError(
          "Assertions must have nonempty names and function values.",
        )
      }

      return { check, result: { name, status: "not-evaluated" } }
    })
    this.execution = expected
      ? { name: "Workflow execution", expected, status: "not-evaluated" }
      : undefined
  }

  async evaluate(
    observation: RunObservation<T>,
    signal: AbortSignal,
  ): Promise<void> {
    if (signal.aborted) return

    if (this.execution) {
      this.execution.status =
        observation.execution.status === this.execution.expected
          ? "passed"
          : "failed"
    }

    for (const { check, result } of this.checks) {
      if (signal.aborted) return

      result.status = "pending"

      try {
        const { execution, ...metrics } = observation
        const context: RunObservation<T> & RunContext = {
          ...structuredClone(metrics),
          execution: { ...execution },
          signal,
        }
        const accepted = await check(context)

        if (accepted !== undefined && typeof accepted !== "boolean") {
          throw new TypeError(
            "Assertions must return a boolean or complete without throwing.",
          )
        }

        result.status =
          accepted === false || signal.aborted ? "failed" : "passed"

        if (accepted === false)
          result.error = new Error("Assertion returned false.")
        if (signal.aborted) result.error = signal.reason
      } catch (error) {
        result.status = "failed"
        result.error = error
      }
    }
  }

  snapshot(): AssertionResult[] {
    return [
      ...(this.execution ? [this.execution] : []),
      ...this.checks.map(({ result }) => result),
    ].map((result) => ({ ...result }))
  }
}
