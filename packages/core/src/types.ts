import type { RandomScenario } from "./random"
import type { SequenceScenario } from "./sequence"

export interface Scenario {
  id: string
  response(): Response
}

export type ScenarioDefinition = Scenario | SequenceScenario | RandomScenario

export interface ProviderOperation {
  name: string
  method: string
  path: string
  scenario: ScenarioDefinition
}

export interface ProviderDefinition {
  id: string
  origin: string
  operations: readonly ProviderOperation[]
}

export interface RunContext {
  readonly signal: AbortSignal
}

export interface RunOptions<T> {
  execute: (context: RunContext) => Promise<T>
  providers?: readonly ProviderDefinition[]
  maxCalls?: number
  timeoutMs?: number
}

export interface RequestCounter {
  provider: string
  operation: string
  count: number
}

export interface RequestEvent {
  provider: string
  operation: string
  number: number
  method: string
  scenario: string
  outcome?: string
  seed?: number
  error?: "MAX_CALLS_EXCEEDED"
  status?: number
  startedAtMs: number
  durationMs: number
}

export interface ScenarioConfiguration {
  provider: string
  operation: string
  scenario: string
  seed?: number
  failureRate?: number
  maxCalls?: number
  errors?: readonly string[]
}

export interface RequestLimit {
  code: "MAX_CALLS_EXCEEDED"
  provider: string
  operation: string
  number: number
  maxCalls: number
}

export interface RunMetrics {
  scenarios: ScenarioConfiguration[]
  counters: RequestCounter[]
  requests: RequestEvent[]
  limit?: RequestLimit
  timeout?: {
    code: "EXECUTION_TIMEOUT"
    timeoutMs: number
  }
}

export type RunReport<T> = RunMetrics &
  (
    | {
        status: "unverified"
        execution: { status: "returned"; value: T }
      }
    | {
        status: "failed"
        execution: { status: "threw"; error: unknown } | { status: "pending" }
      }
    | {
        status: "failed"
        execution: { status: "returned"; value: T }
        limit: RequestLimit
      }
    | {
        status: "failed"
        execution: { status: "returned"; value: T }
        timeout: { code: "EXECUTION_TIMEOUT"; timeoutMs: number }
      }
  )
