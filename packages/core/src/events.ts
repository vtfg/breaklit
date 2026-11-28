import type { RequestEvent } from "./types"

export class RequestEvents {
  private readonly events: RequestEvent[] = []
  private readonly requests = new WeakMap<Request, RequestEvent>()

  record(request: Request, event: RequestEvent): void {
    this.events.push(event)
    this.requests.set(request, event)
  }

  injected = (request: Request): void => {
    const event = this.requests.get(request)

    if (event) event.injected = true
  }

  snapshot(): RequestEvent[] {
    return this.events.map((event) => ({ ...event }))
  }
}
