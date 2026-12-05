import type { RecordedRequest } from "./types"

export class RequestRecorder {
  private readonly requests: RecordedRequest[] = []
  private readonly interceptedRequests = new WeakMap<Request, RecordedRequest>()

  record(interceptedRequest: Request, request: RecordedRequest): void {
    this.requests.push(request)
    this.interceptedRequests.set(interceptedRequest, request)
  }

  injected = (interceptedRequest: Request): void => {
    const request = this.interceptedRequests.get(interceptedRequest)

    if (request) request.injected = true
  }

  snapshot(): RecordedRequest[] {
    return this.requests.map((request) => ({ ...request }))
  }
}
