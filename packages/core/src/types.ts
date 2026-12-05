import type {
  LogEvent,
  LogOptions,
  TraceEvent,
  TraceOptions,
} from "@breaklit/instrumentation"

import type { RandomScenario } from "./random"
import type { SequenceScenario } from "./sequence"

export interface Scenario {
  id: string
  fixtureId?: string
  response(): Response
}

export type ScenarioDefinition = Scenario | SequenceScenario | RandomScenario

export interface ProviderOperation {
  name: string
  method: string
  path: string
  origin?: string
  query?: Readonly<Record<string, string>>
  scenario: ScenarioDefinition
  catalog?: readonly string[]
}

export interface ProviderDefinition {
  id: string
  adapterVersion?: string
  origin: string
  protectedOrigins?: readonly string[]
  operations: readonly ProviderOperation[]
}

export interface ProviderConfiguration {
  id: string
  protectedOrigins: string[]
}

export interface BlockedRequest {
  provider: string
  origin: string
  method: string
  reason:
    | "UNMATCHED_REQUEST"
    | "MOCK_RESPONSE_FAILED"
    | "SESSION_ABORTED"
    | "REDIRECT_BLOCKED"
  startedAtMs: number
  spanId?: string
}

export interface RunContext {
  readonly signal: AbortSignal
}

export interface RunOptions<T> {
  execute: (context: RunContext) => Promise<T>
  providers?: readonly ProviderDefinition[]
  maxCalls?: number
  timeoutMs?: number
  name?: string
  assertions?: Record<string, Assertion<T>>
  requiredFaults?: readonly RequiredFault[]
  expectExecution?: "returned" | "threw"
  logging?: LogOptions
  tracing?: TraceOptions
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
  fault?: string
  transport?: "network-error"
  injected?: boolean
  seed?: number
  error?: "MAX_CALLS_EXCEEDED"
  status?: number
  startedAtMs: number
  durationMs: number
  spanId?: string
}

export interface ScenarioConfiguration {
  provider: string
  adapterVersion?: string
  fixtureIds?: readonly string[]
  operation: string
  scenario: string
  seed?: number
  failureRate?: number
  maxCalls?: number
  errors?: readonly string[]
  catalog?: readonly string[]
  steps?: readonly string[]
}

export interface RequestLimit {
  code: "MAX_CALLS_EXCEEDED"
  provider: string
  operation: string
  number: number
  maxCalls: number
}

export interface RunMetrics {
  runId: string
  logs: LogEvent[]
  droppedLogs: number
  trace?: TraceEvent[]
  droppedSpans?: number
  scenarios: ScenarioConfiguration[]
  counters: RequestCounter[]
  requests: RequestEvent[]
  providers?: ProviderConfiguration[]
  blockedRequests?: BlockedRequest[]
  limit?: RequestLimit
  timeout?: {
    code: "EXECUTION_TIMEOUT"
    timeoutMs: number
  }
}

export type RunExecution<T> =
  | { status: "returned"; value: T }
  | { status: "threw"; error: unknown }
  | { status: "pending" }

export type CoverageStatus =
  | "exercised"
  | "not-reached"
  | "not-scheduled"
  | "budget-exceeded"

export interface RequiredFault {
  provider: string
  operation: string
  fault: string
  number?: number
}

export interface FaultCoverage {
  fault: string
  status: CoverageStatus
  numbers: number[]
}

export interface StepCoverage {
  number: number
  outcome: string
  status: CoverageStatus
}

export interface OperationCoverage {
  provider: string
  operation: string
  status: CoverageStatus
  faults: FaultCoverage[]
  steps: StepCoverage[]
}

export interface CoverageReport {
  operations: OperationCoverage[]
  requirements: (RequiredFault & { status: CoverageStatus })[]
}

export interface RunObservation<T> extends RunMetrics {
  execution: RunExecution<T>
  coverage: CoverageReport
}

export type Assertion<T> = (
  context: RunObservation<T> & RunContext,
) => boolean | void | Promise<boolean | undefined> | Promise<void>

export interface AssertionResult {
  name: string
  status: "passed" | "failed" | "pending" | "not-evaluated"
  expected?: "returned" | "threw"
  error?: unknown
}

export interface RunReport<T> extends RunObservation<T> {
  schemaVersion?: 1
  timeoutMs?: number
  durationMs: number
  name?: string
  status: "passed" | "failed" | "unverified"
  assertions: AssertionResult[]
}
