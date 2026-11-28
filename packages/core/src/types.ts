import type { SequenceScenario } from "./sequence"

export interface Scenario {
  id: string
  response(): Response
}

export type ScenarioDefinition = Scenario | SequenceScenario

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

export interface RunOptions<T> {
  execute: () => Promise<T>
  providers?: readonly ProviderDefinition[]
}

export interface RequestCounter {
  provider: string
  operation: string
  count: number
}

export interface RequestEvent {
  provider: string
  operation: string
  requestNumber: number
  method: string
  scenario: string
  outcome?: string
  status?: number
  startedAtMs: number
  durationMs: number
}

export interface RunMetrics {
  counters: RequestCounter[]
  requests: RequestEvent[]
}

export type RunReport<T> = RunMetrics &
  (
    | {
        status: "unverified"
        execution: { status: "returned"; value: T }
      }
    | {
        status: "failed"
        execution: { status: "threw"; error: unknown }
      }
  )
