import type { RequestCounter } from "./types"

export class RequestCounters {
  private readonly counters = new Map<string, RequestCounter>()

  register(provider: string, operation: string): RequestCounter {
    const key = JSON.stringify([provider, operation])
    let counter = this.counters.get(key)

    if (!counter) {
      counter = { provider, operation, count: 0 }
      this.counters.set(key, counter)
    }

    return counter
  }

  increment(provider: string, operation: string): number {
    return ++this.register(provider, operation).count
  }

  snapshot(): RequestCounter[] {
    return Array.from(this.counters.values(), (counter) => ({ ...counter }))
  }
}
