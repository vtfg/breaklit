import type { Scenario } from "./types"

export class SequenceExhaustedError extends Error {
  override readonly name = "SequenceExhaustedError"
  readonly code = "SEQUENCE_EXHAUSTED"

  constructor(
    readonly number: number,
    readonly length: number,
  ) {
    super(
      `Scenario sequence exhausted at request ${number} after ${length} steps.`,
    )
  }
}

export class SequenceScenario {
  readonly id = "sequence"
  readonly outcomes: readonly string[]
  readonly fixtureIds: readonly string[]
  private readonly steps: readonly Scenario[]

  constructor(steps: readonly Scenario[]) {
    if (steps.length === 0) {
      throw new TypeError("A scenario sequence must contain at least one step.")
    }

    this.steps = [...steps]
    this.outcomes = steps.map((step) => step.id)
    this.fixtureIds = [
      ...new Set(
        steps.flatMap((step) => (step.fixtureId ? [step.fixtureId] : [])),
      ),
    ]
  }

  step(number: number): Scenario {
    if (!Number.isSafeInteger(number) || number < 1) {
      throw new TypeError("number must be a positive integer.")
    }

    const scenario = this.steps[number - 1]

    if (!scenario) {
      throw new SequenceExhaustedError(number, this.steps.length)
    }

    return scenario
  }
}
