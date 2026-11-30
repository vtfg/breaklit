import { HttpInterceptionError } from "@breaklit/http"

import type { RunReport } from "./types"

export class UnmockedProviderRequest<
  T = unknown,
> extends HttpInterceptionError {
  override readonly name = "UnmockedProviderRequest"

  constructor(
    error: HttpInterceptionError,
    readonly report: RunReport<T>,
  ) {
    super(error.code, { cause: error.cause })
    const blocked = report.blockedRequests?.[0]
    if (blocked)
      this.message = `${blocked.provider}: blocked ${blocked.method} to protected origin ${blocked.origin} (${blocked.reason}). Inspect error.report for recorded evidence.`
  }
}
