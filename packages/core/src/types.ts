export interface Scenario {
  id: string
  createResponse: () => Response
}

export interface ProviderOperation {
  name: string
  method: string
  path: string
  scenario: Scenario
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

export type RunReport<T> =
  | {
      status: "unverified"
      execution: { status: "returned"; value: T }
    }
  | {
      status: "failed"
      execution: { status: "threw"; error: unknown }
    }
