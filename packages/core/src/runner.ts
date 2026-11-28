import { withHttpInterception } from "@faultkit/http"

import type { RunOptions, RunReport } from "./types.js"

async function run<T>({
  execute,
  providers = [],
}: RunOptions<T>): Promise<RunReport<T>> {
  const executeWorkflow = async (): Promise<RunReport<T>> => {
    try {
      return {
        status: "unverified",
        execution: { status: "returned", value: await execute() },
      }
    } catch (error) {
      return {
        status: "failed",
        execution: { status: "threw", error },
      }
    }
  }

  if (providers.length === 0) return executeWorkflow()

  return withHttpInterception(
    {
      protectedOrigins: providers.map((provider) => provider.origin),
      mocks: providers.flatMap((provider) =>
        provider.operations.map((operation) => ({
          method: operation.method,
          url: new URL(operation.path, provider.origin).href,
          respond: operation.scenario.createResponse,
        })),
      ),
    },
    executeWorkflow,
  )
}

export const faultkit = { run }
