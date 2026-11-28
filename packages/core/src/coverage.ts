import type {
  CoverageReport,
  CoverageStatus,
  RequestEvent,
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
    private readonly scenarios: readonly ScenarioConfiguration[],
    requirements: readonly RequiredFault[] = [],
  ) {
    this.targets = requirements.map((target) => {
      const configuration = scenarios.find(
        (scenario) =>
          scenario.provider === target.provider &&
          scenario.operation === target.operation,
      )

      if (!configuration?.catalog?.includes(target.fault)) {
        throw new TypeError(
          "Required faults must reference a configured operation and a supported catalog error.",
        )
      }

      if (
        target.number !== undefined &&
        (!Number.isSafeInteger(target.number) || target.number < 1)
      ) {
        throw new TypeError(
          "A required fault number must be a positive safe integer.",
        )
      }

      return { target: { ...target }, configuration }
    })
  }

  report(
    requests: readonly RequestEvent[],
    limit?: RequestLimit,
  ): CoverageReport {
    return {
      operations: this.scenarios.map((configuration) => {
        const events = requests.filter(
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
            : events.some((event) => event.injected)
              ? "exercised"
              : "not-reached",
          faults: (configuration.catalog ?? []).map((fault) => ({
            fault,
            status: this.status(configuration, events, fault, budget),
            numbers: events
              .filter((event) => event.injected && event.fault === fault)
              .map((event) => event.number),
          })),
          steps: (configuration.steps ?? []).map((outcome, index) => {
            const number = index + 1
            const event = events.find((request) => request.number === number)

            return {
              number,
              outcome,
              status:
                event?.injected && (event.outcome ?? event.scenario) === outcome
                  ? "exercised"
                  : budget && number > budget.maxCalls
                    ? "budget-exceeded"
                    : "not-reached",
            }
          }),
        }
      }),
      requirements: this.targets.map(({ target, configuration }) => {
        const events = requests.filter(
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
            events,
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
    events: readonly RequestEvent[],
    fault: string,
    budget?: RequestLimit,
    number?: number,
  ): CoverageStatus {
    if (
      events.some(
        (event) =>
          event.injected &&
          event.fault === fault &&
          (number === undefined || event.number === number),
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

    const observed =
      number === undefined
        ? events
        : events.filter((event) => event.number === number)

    return configuration.scenario === "random" &&
      observed.some((event) => event.injected)
      ? "not-scheduled"
      : "not-reached"
  }
}
