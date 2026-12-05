import type {
  CoverageReport,
  CoverageStatus,
  RecordedRequest,
  RequestLimit,
  RequiredFault,
  ScenarioConfiguration,
} from "./types"

export class Coverage {
  private readonly targets: {
    target: RequiredFault
    configuration: ScenarioConfiguration
  }[]

  constructor(
    private readonly configurations: readonly ScenarioConfiguration[],
    requirements: readonly RequiredFault[] = [],
  ) {
    this.targets = requirements.map((requirement) => {
      const configuration = configurations.find(
        (configuration) =>
          configuration.provider === requirement.provider &&
          configuration.operation === requirement.operation,
      )

      if (!configuration?.catalog?.includes(requirement.fault)) {
        throw new TypeError(
          "Required faults must reference a configured operation and a supported catalog error.",
        )
      }

      if (
        requirement.number !== undefined &&
        (!Number.isSafeInteger(requirement.number) || requirement.number < 1)
      ) {
        throw new TypeError(
          "A required fault number must be a positive safe integer.",
        )
      }

      return { target: { ...requirement }, configuration }
    })
  }

  report(
    requests: readonly RecordedRequest[],
    limit?: RequestLimit,
  ): CoverageReport {
    return {
      operations: this.configurations.map((configuration) => {
        const operationRequests = requests.filter(
          (request) =>
            request.provider === configuration.provider &&
            request.operation === configuration.operation,
        )
        const budget =
          limit?.provider === configuration.provider &&
          limit.operation === configuration.operation
            ? limit
            : undefined

        return {
          provider: configuration.provider,
          operation: configuration.operation,
          status: budget
            ? "budget-exceeded"
            : operationRequests.some((request) => request.injected)
              ? "exercised"
              : "not-reached",
          faults: (configuration.catalog ?? []).map((fault) => ({
            fault,
            status: this.status(
              configuration,
              operationRequests,
              fault,
              budget,
            ),
            numbers: operationRequests
              .filter((request) => request.injected && request.fault === fault)
              .map((request) => request.number),
          })),
          steps: (configuration.steps ?? []).map((step, index) => {
            const number = index + 1
            const request = operationRequests.find(
              (request) => request.number === number,
            )

            return {
              number,
              outcome: step,
              status:
                request?.injected &&
                (request.outcome ?? request.scenario) === step
                  ? "exercised"
                  : budget && number > budget.maxCalls
                    ? "budget-exceeded"
                    : "not-reached",
            }
          }),
        }
      }),
      requirements: this.targets.map(({ target, configuration }) => {
        const matchingRequests = requests.filter(
          (request) =>
            request.provider === target.provider &&
            request.operation === target.operation,
        )
        const budget =
          limit?.provider === target.provider &&
          limit.operation === target.operation
            ? limit
            : undefined

        return {
          ...target,
          status: this.status(
            configuration,
            matchingRequests,
            target.fault,
            budget,
            target.number,
          ),
        }
      }),
    }
  }

  private status(
    configuration: ScenarioConfiguration,
    requests: readonly RecordedRequest[],
    fault: string,
    budget?: RequestLimit,
    number?: number,
  ): CoverageStatus {
    if (
      requests.some(
        (request) =>
          request.injected &&
          request.fault === fault &&
          (number === undefined || request.number === number),
      )
    ) {
      return "exercised"
    }

    const scheduled = configuration.steps
      ? number === undefined
        ? configuration.steps.includes(fault)
        : configuration.steps[number - 1] === fault
      : configuration.scenario === "random"
        ? (configuration.failureRate ?? 1) > 0 &&
          Boolean(configuration.errors?.includes(fault))
        : configuration.scenario === fault

    if (!scheduled) return "not-scheduled"
    if (budget && (number === undefined || number > budget.maxCalls))
      return "budget-exceeded"

    const observedRequests =
      number === undefined
        ? requests
        : requests.filter((request) => request.number === number)

    return configuration.scenario === "random" &&
      observedRequests.some((request) => request.injected)
      ? "not-scheduled"
      : "not-reached"
  }
}
