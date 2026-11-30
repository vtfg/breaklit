import { AsyncLocalStorage } from "node:async_hooks"
import { randomUUID } from "node:crypto"

export type LogData = Record<string, string | number | boolean | null>

export interface LogEvent {
  kind: "log"
  runId: string
  seq: number
  name: string
  timestamp: number
  startedAtMs: number
  data?: LogData
  dataOmitted?: boolean
}

export interface LogOptions {
  metadataKeys?: readonly string[]
  redactKeys?: readonly string[]
  maxEvents?: number
  maxDataBytes?: number
}

const contextKey = Symbol.for("@breaklit/instrumentation.context")
const state = globalThis as typeof globalThis & {
  [contextKey]?: AsyncLocalStorage<RunLogs>
}
// Share async context across ESM/CommonJS consumers and duplicate installations.
state[contextKey] ??= new AsyncLocalStorage<RunLogs>()
const context = state[contextKey]
const sensitiveKey =
  /authorization|cookie|header|body|prompt|message|argument|password|secret|credential|token|apikey|input|output/i

export class RunLogs {
  readonly id = randomUUID()
  private readonly events: LogEvent[] = []
  private readonly metadataKeys: readonly string[]
  private readonly redactKeys: ReadonlySet<string>
  private readonly maxEvents: number
  private readonly maxDataBytes: number
  private closed = false
  private droppedCount = 0

  constructor(
    {
      metadataKeys = [],
      redactKeys = [],
      maxEvents = 1_000,
      maxDataBytes = 2_048,
    }: LogOptions = {},
    private readonly startedAt = performance.now(),
  ) {
    if (!Number.isInteger(maxEvents) || maxEvents < 1 || maxEvents > 10_000) {
      throw new TypeError(
        "logging.maxEvents must be an integer from 1 to 10000.",
      )
    }
    if (
      !Number.isInteger(maxDataBytes) ||
      maxDataBytes < 1 ||
      maxDataBytes > 65_536
    ) {
      throw new TypeError(
        "logging.maxDataBytes must be an integer from 1 to 65536.",
      )
    }
    for (const keys of [metadataKeys, redactKeys]) {
      if (
        !Array.isArray(keys) ||
        keys.length > 32 ||
        keys.some(
          (key) =>
            typeof key !== "string" ||
            !/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/.test(key),
        )
      ) {
        throw new TypeError(
          "Logging metadata/redaction keys must be arrays of at most 32 field names.",
        )
      }
    }

    this.metadataKeys = [...new Set(metadataKeys)]
    this.redactKeys = new Set(redactKeys.map((key) => key.toLowerCase()))
    this.maxEvents = maxEvents
    this.maxDataBytes = maxDataBytes
  }

  get dropped(): number {
    return this.droppedCount
  }

  run<T>(execute: () => T): T {
    return context.run(this, execute)
  }

  close(): void {
    this.closed = true
  }

  record(name: string, data?: unknown): void {
    if (this.closed) return
    if (
      typeof name !== "string" ||
      !/^[a-zA-Z][a-zA-Z0-9_.:-]{0,127}$/.test(name) ||
      this.events.length >= this.maxEvents
    ) {
      this.droppedCount += 1
      return
    }

    const event: LogEvent = {
      kind: "log",
      runId: this.id,
      seq: this.events.length + 1,
      name,
      timestamp: Date.now(),
      startedAtMs: performance.now() - this.startedAt,
    }
    this.events.push(event)

    if (data === null || typeof data !== "object" || !this.metadataKeys.length)
      return

    try {
      const fields: [string, LogData[string]][] = []

      for (const key of this.metadataKeys) {
        const descriptor = Object.getOwnPropertyDescriptor(data, key)
        if (!descriptor || !("value" in descriptor)) continue

        const value: unknown = descriptor.value
        if (
          sensitiveKey.test(key.replace(/[^a-zA-Z0-9]/g, "")) ||
          this.redactKeys.has(key.toLowerCase())
        ) {
          fields.push([key, "[REDACTED]"])
        } else if (
          value === null ||
          typeof value === "boolean" ||
          (typeof value === "number" && Number.isFinite(value)) ||
          typeof value === "string"
        ) {
          if (typeof value === "string" && value.length > this.maxDataBytes) {
            event.dataOmitted = true
            return
          }
          fields.push([key, value])
        }
      }

      if (!fields.length) return

      const captured = Object.fromEntries(fields)
      if (
        Buffer.byteLength(JSON.stringify(captured), "utf8") > this.maxDataBytes
      ) {
        event.dataOmitted = true
      } else {
        event.data = captured
      }
    } catch {
      event.dataOmitted = true
    }
  }

  snapshot(): LogEvent[] {
    return this.events.map((event) => ({
      ...event,
      ...(event.data ? { data: { ...event.data } } : {}),
    }))
  }
}

export const breaklit = {
  log(name: string, data?: unknown): void {
    context.getStore()?.record(name, data)
  },
}
