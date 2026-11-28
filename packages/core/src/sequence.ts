import type { Scenario } from "./types"

export class SequenceExhaustedError extends Error {
  override readonly name = "SequenceExhaustedError"
  readonly code = "SEQUENCE_EXHAUSTED"

  constructor(
    readonly requestNumber: number,
    readonly length: number,
  ) {
    super(
      `Scenario sequence exhausted at request ${requestNumber} after ${length} steps.`,
    )
  }
}

export class SequenceScenario {
  readonly id = "sequence"
  private readonly steps: readonly Scenario[]

  constructor(steps: readonly Scenario[]) {
    if (steps.length === 0) {
      throw new TypeError("A scenario sequence must contain at least one step.")
    }

    this.steps = [...steps]
  }

  step(requestNumber: number): Scenario {
    if (!Number.isSafeInteger(requestNumber) || requestNumber < 1) {
      throw new TypeError("requestNumber must be a positive integer.")
    }

    const scenario = this.steps[requestNumber - 1]

    if (!scenario) {
      throw new SequenceExhaustedError(requestNumber, this.steps.length)
    }

    return scenario
  }
}
