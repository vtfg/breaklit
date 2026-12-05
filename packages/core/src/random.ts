import { createHash, randomInt } from "node:crypto"

import { RequestLimitError } from "./errors"
import type { Scenario } from "./types"

export interface RandomOptions {
  seed?: number
  failureRate?: number
  maxCalls?: number
}

export interface RandomScenarioOptions extends RandomOptions {
  errors: readonly Scenario[]
  success?: Scenario
}

export class SeededRandom {
  constructor(readonly seed: number = randomInt(0x1_0000_0000)) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) {
      throw new TypeError("seed must be an unsigned 32-bit integer.")
    }
  }

  at(index: number, stream: 0 | 1 = 0): number {
    if (!Number.isSafeInteger(index) || index < 0) {
      throw new TypeError("index must be a nonnegative safe integer.")
    }

    const digest = createHash("sha256").update(`${this.seed}:${index}`).digest()

    return digest.readUInt32BE(stream * 4) / 0x1_0000_0000
  }
}

export class RandomScenario {
  readonly id = "random"
  readonly seed: number
  readonly failureRate: number
  readonly maxCalls: number
  readonly errors: readonly string[]
  readonly fixtureIds: readonly string[]
  readonly successId: string | undefined
  private readonly random: SeededRandom
  private readonly failures: readonly Scenario[]
  private readonly success: Scenario | undefined

  constructor({
    seed,
    failureRate = 1,
    maxCalls = 20,
    errors,
    success,
  }: RandomScenarioOptions) {
    if (!Number.isFinite(failureRate) || failureRate < 0 || failureRate > 1) {
      throw new TypeError("failureRate must be a number between 0 and 1.")
    }

    if (!Number.isSafeInteger(maxCalls) || maxCalls < 1) {
      throw new TypeError("maxCalls must be a positive safe integer.")
    }

    if (errors.length === 0) {
      throw new TypeError("At least one random error is required.")
    }

    if (failureRate < 1 && !success) {
      throw new TypeError(
        "A success scenario is required when failureRate is less than 1.",
      )
    }

    this.random = new SeededRandom(seed)
    this.seed = this.random.seed
    this.failureRate = failureRate
    this.maxCalls = maxCalls
    this.failures = [...errors]
    this.errors = errors.map((error) => error.id)
    this.success = success
    this.successId = success?.id
    this.fixtureIds = [
      ...new Set(
        [...errors, ...(success ? [success] : [])].flatMap((scenario) =>
          scenario.fixtureId ? [scenario.fixtureId] : [],
        ),
      ),
    ]
  }

  step(number: number): Scenario {
    if (!Number.isSafeInteger(number) || number < 1) {
      throw new TypeError("number must be a positive safe integer.")
    }

    if (number > this.maxCalls) {
      throw new RequestLimitError(number, this.maxCalls)
    }

    if (this.success && this.random.at(number) >= this.failureRate) {
      return this.success
    }

    const index = Math.floor(this.random.at(number, 1) * this.failures.length)

    return this.failures[index] as Scenario
  }
}
