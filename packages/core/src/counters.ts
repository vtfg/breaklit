import type { RequestCounter } from "./types"

export function createRequestCounters() {
  const counters = new Map<string, RequestCounter>()

  function getCounter(provider: string, operation: string) {
    const key = JSON.stringify([provider, operation])
    let counter = counters.get(key)
    if (!counter) {
      counter = { provider, operation, count: 0 }
      counters.set(key, counter)
    }
    return counter
  }

  return {
    register: getCounter,
    increment: (provider: string, operation: string) =>
      ++getCounter(provider, operation).count,
    snapshot: () =>
      Array.from(counters.values(), (counter) => ({ ...counter })),
  }
}
