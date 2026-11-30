export const viewerScript = `
;(() => {
  const statuses = {
    passed: "Passed",
    failed: "Failed",
    unverified: "Unverified",
    exercised: "Exercised",
    "not-reached": "Not reached",
    "not-scheduled": "Not scheduled",
    "budget-exceeded": "Budget exceeded",
    pending: "Pending",
    "not-evaluated": "Not evaluated",
    returned: "Returned",
    threw: "Threw",
  }
  const byId = (id) => document.getElementById(id)
  const node = (tag, text, className) => {
    const result = document.createElement(tag)
    if (text !== undefined) result.textContent = String(text)
    if (className) result.className = className
    return result
  }
  const badge = (status, label) =>
    node(
      "span",
      label || statuses[status] || status,
      "badge " +
        (["passed", "exercised"].includes(status)
          ? "good"
          : ["failed", "threw", "budget-exceeded"].includes(status)
            ? "bad"
            : [
                  "unverified",
                  "pending",
                  "not-reached",
                  "not-evaluated",
                ].includes(status)
              ? "warn"
              : ""),
    )
  const time = (ms) =>
    Number.isFinite(ms)
      ? ms >= 1000
        ? (ms / 1000).toFixed(2) + " s"
        : ms.toFixed(1) + " ms"
      : "Not recorded"
  const message = (parent, text) => parent.append(node("p", text, "empty"))
  const object = (value) =>
    value !== null && typeof value === "object" && !Array.isArray(value)
  const details = (title, value) => {
    const result = node("details")
    result.append(
      node("summary", title),
      node("pre", JSON.stringify(value, null, 2)),
    )
    return result
  }
  const values = (parent, fields) => {
    const list = node("dl", undefined, "kv")
    for (const [label, value] of fields)
      list.append(
        node("dt", label),
        node(
          "dd",
          value === undefined || value === null ? "Not recorded" : value,
        ),
      )
    parent.append(list)
  }
  const validate = (report) => {
    if (
      !object(report) ||
      !["passed", "failed", "unverified"].includes(report.status) ||
      !object(report.execution) ||
      !["returned", "threw", "pending"].includes(report.execution.status) ||
      !Number.isFinite(report.durationMs) ||
      report.durationMs < 0
    )
      throw new Error("Choose a Breaklit JSON run report.")
    if (report.schemaVersion !== undefined && report.schemaVersion !== 1)
      throw new Error("This report schema is not supported by this viewer.")
    for (const key of ["requests", "scenarios", "counters", "assertions"])
      if (
        !Array.isArray(report[key]) ||
        report[key].some((entry) => !object(entry))
      )
        throw new Error("Invalid report: " + key + " must contain objects.")
    if (
      !object(report.coverage) ||
      !Array.isArray(report.coverage.operations) ||
      !Array.isArray(report.coverage.requirements)
    )
      throw new Error("Invalid report coverage.")
    if (
      report.coverage.operations.some(
        (operation) =>
          !object(operation) ||
          !Array.isArray(operation.faults) ||
          !Array.isArray(operation.steps) ||
          operation.faults.some(
            (fault) => !object(fault) || !Array.isArray(fault.numbers),
          ) ||
          operation.steps.some((step) => !object(step)),
      ) ||
      report.coverage.requirements.some((target) => !object(target))
    )
      throw new Error("Invalid coverage entries.")
    if (
      report.logs !== undefined &&
      (!Array.isArray(report.logs) ||
        report.logs.some((entry) => !object(entry)))
    )
      throw new Error("Invalid application logs.")
    for (const key of ["providers", "blockedRequests"])
      if (
        report[key] !== undefined &&
        (!Array.isArray(report[key]) || report[key].some((entry) => !object(entry)))
      )
        throw new Error("Invalid report: " + key + " must contain objects.")
    if (
      (report.providers || []).some(
        (provider) => !Array.isArray(provider.protectedOrigins),
      )
    )
      throw new Error("Invalid protected origins.")
    return report
  }

  class ReportViewer {
    constructor() {
      this.kind = "all"
      this.query = ""
      byId("open-report").addEventListener("change", (event) =>
        this.open(event.target.files[0]),
      )
      byId("filters").addEventListener("click", (event) => {
        if (!event.target.dataset.kind) return
        this.kind = event.target.dataset.kind
        for (const button of document.querySelectorAll("[data-kind]"))
          button.setAttribute(
            "aria-pressed",
            String(button.dataset.kind === this.kind),
          )
        this.renderTimeline()
      })
      byId("event-search").addEventListener("input", (event) => {
        this.query = event.target.value.toLowerCase()
        this.renderTimeline()
      })
    }

    async open(file) {
      if (!file) return
      try {
        if (file.size > 10 * 1024 * 1024)
          throw new Error("Reports must be at most 10 MiB.")
        const text = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result)
          reader.onerror = () =>
            reject(new Error("Could not read the report file."))
          reader.readAsText(file)
        })
        this.load(validate(JSON.parse(text)), file.name)
      } catch (error) {
        byId("import-error").textContent =
          error instanceof Error ? error.message : "Could not open this report."
        byId("import-error").hidden = false
      } finally {
        byId("open-report").value = ""
      }
    }

    load(report, filename) {
      this.report = report
      this.events = [
        ...report.requests.map((data, index) => ({
          kind: "http",
          data,
          id: "http-" + index,
          at: data.startedAtMs,
        })),
        ...(report.blockedRequests || []).map((data, index) => ({
          kind: "blocked",
          data,
          id: "blocked-" + index,
          at: data.startedAtMs,
        })),
        ...(report.logs || []).map((data, index) => ({
          kind: "log",
          data,
          id: "log-" + index,
          at: data.startedAtMs,
        })),
      ].sort(
        (a, b) =>
          (Number.isFinite(a.at) ? a.at : Infinity) -
          (Number.isFinite(b.at) ? b.at : Infinity),
      )
      this.kind = "all"
      this.query = ""
      byId("event-search").value = ""
      for (const button of document.querySelectorAll("[data-kind]"))
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.kind === "all"),
        )
      byId("import-error").hidden = true
      byId("file-name").textContent = filename
      byId("report-name").textContent = report.name || "Unnamed workflow"
      document.title = "Breaklit · " + (report.name || "Run report")
      byId("report-description").textContent =
        report.status === "passed"
          ? "Configured checks passed for this observed run."
          : report.status === "failed"
            ? "Inspect the failed checks and observed behavior below."
            : "The workflow completed without verified behavioral guarantees."
      byId("run-id").textContent = "RUN " + (report.runId || "ID not recorded")
      const overall = badge(report.status)
      overall.id = "overall-status"
      overall.classList.add("overall")
      byId("overall-status").replaceWith(overall)
      byId("schema-version").textContent =
        report.schemaVersion === undefined
          ? "Unversioned report"
          : "Report schema " + report.schemaVersion
      const stats = byId("stats")
      stats.replaceChildren()
      for (const [label, value] of [
        ["Run duration", time(report.durationMs)],
        ["HTTP requests", report.requests.length],
        [
          "Application logs",
          report.logs === undefined ? "Unobserved" : report.logs.length,
        ],
        [
          "Assertions passed",
          report.assertions.filter((check) => check.status === "passed")
            .length +
            " / " +
            report.assertions.length,
        ],
      ]) {
        const card = node("div", undefined, "stat")
        card.append(
          node("div", label, "stat-label"),
          node("div", value, "stat-value"),
        )
        stats.append(card)
      }
      const limits = byId("limits")
      limits.replaceChildren()
      if (report.timeout)
        limits.append(
          node(
            "p",
            "Execution deadline exceeded: " +
              time(report.timeout.timeoutMs) +
              ". The report is a snapshot; work may still be settling.",
            "alert",
          ),
        )
      if (report.limit)
        limits.append(
          node(
            "p",
            "Request budget exceeded: " +
              report.limit.provider +
              "." +
              report.limit.operation +
              " attempted request #" +
              report.limit.number +
              " with a limit of " +
              report.limit.maxCalls +
              ".",
            "alert",
          ),
        )
      if (report.blockedRequests?.length)
        limits.append(
          node(
            "p",
            "Protected HTTP attempts blocked: " +
              report.blockedRequests.length +
              ". Inspect the timeline for provider and reason.",
            "alert",
          ),
        )
      if (report.droppedLogs)
        limits.append(
          node(
            "p",
            report.droppedLogs +
              " application logs were dropped. Captured behavior is incomplete; absence assertions cannot verify it.",
            "alert",
          ),
        )
      this.renderTimeline()
      this.renderAssertions()
      this.renderCoverage()
      this.renderScenarios()
      const execution = byId("execution-data")
      execution.replaceChildren()
      const status = badge(report.execution.status)
      status.id = "execution-status"
      byId("execution-status").replaceWith(status)
      if (report.execution.status === "threw") {
        const error = report.execution.error
        execution.append(
          node(
            "pre",
            object(error)
              ? [error.name, error.message].filter(Boolean).join(": ")
              : JSON.stringify(error),
          ),
        )
      } else if (report.execution.status === "pending")
        message(
          execution,
          "The workflow had not settled when this snapshot was captured.",
        )
      else if ("value" in report.execution)
        execution.append(
          details("Inspect application-owned result", report.execution.value),
        )
      else message(execution, "No return value was recorded.")
      execution.append(
        node(
          "p",
          "Application-owned results may contain sensitive data. Share reports intentionally.",
          "note",
        ),
      )
    }

    renderTimeline() {
      const list = byId("events")
      list.replaceChildren()
      const events = this.events.filter(
        (event) =>
          (this.kind === "all" || event.kind === this.kind) &&
          (!this.query ||
            JSON.stringify(event.data).toLowerCase().includes(this.query)),
      )
      byId("event-count").textContent =
        events.length + " / " + this.events.length + " events"
      if (!events.length) {
        const item = node("li")
        message(
          item,
          this.kind === "log" && this.report.logs === undefined
            ? "Application logs were not recorded in this report."
            : this.query
              ? "No events match this filter."
              : "No matching events were observed.",
        )
        list.append(item)
      }
      for (const event of events) {
        const data = event.data
        const item = node("li", undefined, "event")
        item.id = event.id
        item.dataset.kind = event.kind
        const content = node("div")
        const heading = node("div", undefined, "event-heading")
        const meta = node("div", undefined, "event-meta")
        if (event.kind === "http") {
          heading.append(
            node("span", data.provider + "." + data.operation, "event-name"),
            node("span", "HTTP request", "badge"),
          )
          const outcome =
            data.status !== undefined
              ? "HTTP " + data.status
              : data.transport || data.error || "No response recorded"
          meta.append(
            node("span", data.method + " · #" + data.number),
            node("span", data.outcome || data.scenario),
            badge(
              data.error ||
                (data.fault
                  ? "failed"
                  : data.injected
                    ? "passed"
                    : "unverified"),
              outcome,
            ),
          )
          content.append(
            heading,
            meta,
            node(
              "p",
              data.injected
                ? "Mock injection confirmed · " + time(data.durationMs)
                : "Mock injection not confirmed",
              "note",
            ),
          )
        } else if (event.kind === "blocked") {
          heading.append(
            node("span", data.provider, "event-name"),
            badge("failed", "Blocked request"),
          )
          meta.append(
            node("span", data.method + " · " + data.origin),
            node("span", data.reason),
          )
          content.append(
            heading,
            meta,
            node(
              "p",
              "No response was forwarded through this intercepted transport. Request path and query are not recorded.",
              "note",
            ),
          )
        } else {
          heading.append(
            node("span", data.name, "event-name"),
            node("span", "Application log", "badge log"),
          )
          meta.append(node("span", "Log sequence #" + data.seq))
          if (data.dataOmitted)
            meta.append(badge("unverified", "Metadata omitted"))
          content.append(heading, meta)
        }
        content.append(details("Inspect recorded event", data))
        item.append(node("div", time(event.at), "time"), content)
        list.append(item)
      }
    }

    renderAssertions() {
      const report = this.report
      const list = byId("assertion-list")
      list.replaceChildren()
      byId("assertion-count").textContent =
        report.assertions.filter((check) => check.status === "passed").length +
        " / " +
        report.assertions.length +
        " passed"
      if (!report.assertions.length)
        message(
          list,
          "No assertions were recorded. Behavior is not verified by output checks.",
        )
      for (const check of report.assertions) {
        const row = node("details", undefined, "assertion")
        const summary = node("summary")
        summary.append(node("span", check.name), badge(check.status))
        row.append(summary)
        if (check.status === "failed") row.open = true
        if (check.expected)
          row.append(node("p", "Expected workflow outcome: " + check.expected))
        if (check.error !== undefined)
          row.append(
            node(
              "p",
              object(check.error)
                ? [check.error.name, check.error.message]
                    .filter(Boolean)
                    .join(": ")
                : JSON.stringify(check.error),
            ),
          )
        else
          row.append(
            node(
              "p",
              check.status === "passed"
                ? "The recorded check passed."
                : "No additional explanation was recorded.",
            ),
          )
        const link = node("a", "Inspect observed timeline ↗", "evidence")
        link.href = "#timeline"
        row.append(link)
        list.append(row)
      }
    }

    evidence(parent, provider, operation, numbers) {
      for (const number of numbers) {
        const index = this.report.requests.findIndex(
          (request) =>
            request.provider === provider &&
            request.operation === operation &&
            request.number === number,
        )
        if (index < 0) continue
        const link = node("a", "#" + number, "positions")
        link.href = "#http-" + index
        link.addEventListener("click", () => {
          this.kind = "all"
          this.query = ""
          byId("event-search").value = ""
          for (const button of document.querySelectorAll("[data-kind]"))
            button.setAttribute(
              "aria-pressed",
              String(button.dataset.kind === "all"),
            )
          this.renderTimeline()
        })
        parent.append(link)
      }
    }

    renderCoverage() {
      const parent = byId("coverage-data")
      parent.replaceChildren()
      if (!this.report.coverage.operations.length)
        message(parent, "No provider coverage was recorded.")
      for (const operation of this.report.coverage.operations) {
        const group = node("div", undefined, "operation")
        const title = node("div", undefined, "operation-title")
        title.append(
          node("h3", operation.provider + "." + operation.operation),
          badge(operation.status),
        )
        group.append(title)
        for (const fault of operation.faults) {
          const row = node("div", undefined, "coverage-row")
          const label = node("span", fault.fault, "fault")
          this.evidence(
            label,
            operation.provider,
            operation.operation,
            fault.numbers,
          )
          row.append(label, badge(fault.status))
          group.append(row)
        }
        if (operation.steps.length) {
          group.append(node("div", "Planned sequence", "section-label"))
          const steps = node("div", undefined, "steps")
          for (const step of operation.steps)
            steps.append(
              badge(
                step.status,
                "#" +
                  step.number +
                  " " +
                  step.outcome +
                  " · " +
                  (statuses[step.status] || step.status),
              ),
            )
          group.append(steps)
        }
        parent.append(group)
      }
      if (this.report.coverage.requirements.length)
        parent.append(node("div", "Required fault targets", "section-label"))
      for (const target of this.report.coverage.requirements) {
        const row = node("div", undefined, "coverage-row")
        const label = node(
          "span",
          target.provider + "." + target.operation + " / " + target.fault,
          "fault",
        )
        const numbers = this.report.requests
          .filter(
            (request) =>
              request.provider === target.provider &&
              request.operation === target.operation &&
              request.fault === target.fault &&
              request.injected &&
              (target.number === undefined || request.number === target.number),
          )
          .map((request) => request.number)
        this.evidence(label, target.provider, target.operation, numbers)
        if (target.number !== undefined && !numbers.length)
          label.append(node("span", " at #" + target.number))
        row.append(label, badge(target.status))
        parent.append(row)
      }
      parent.append(
        node(
          "p",
          "Coverage describes confirmed injections, not what the model understood. Uninstrumented effects and unsupported transports remain unobserved.",
          "note",
        ),
      )
    }

    renderScenarios() {
      const parent = byId("scenarios")
      parent.replaceChildren()
      values(parent, [["Execution deadline", time(this.report.timeoutMs)]])
      for (const provider of this.report.providers || [])
        values(parent, [
          ["Protected provider", provider.id],
          ["Protected origins", provider.protectedOrigins.join(", ")],
        ])
      if (this.report.providers?.length)
        message(
          parent,
          "Protection covers supported in-process HTTP interception. Other transports and external effects remain unobserved.",
        )
      if (!this.report.scenarios.length)
        message(parent, "No provider scenario was recorded.")
      for (const scenario of this.report.scenarios) {
        const group = node("div", undefined, "scenario")
        group.append(node("h3", scenario.provider + "." + scenario.operation))
        values(group, [
          ["Scenario", scenario.scenario],
          ["Adapter version", scenario.adapterVersion],
          ["Random seed", scenario.seed],
          [
            "Failure rate",
            scenario.failureRate === undefined
              ? undefined
              : scenario.failureRate * 100 + "%",
          ],
          ["Request budget", scenario.maxCalls],
          [
            "Fixture IDs",
            Array.isArray(scenario.fixtureIds) && scenario.fixtureIds.length
              ? scenario.fixtureIds.join(", ")
              : undefined,
          ],
        ])
        group.append(details("Inspect recorded configuration", scenario))
        parent.append(group)
      }
      parent.append(
        node(
          "p",
          "A seed replays fault selection for the same request ordering. It does not reproduce live model decisions. Missing version or fixture metadata was not recorded.",
          "note",
        ),
      )
    }
  }

  const viewer = new ReportViewer()
  try {
    viewer.load(
      validate(JSON.parse(byId("report-data").textContent)),
      "Embedded report",
    )
  } catch (error) {
    byId("import-error").hidden = false
    byId("import-error").textContent = error.message
  }
})()
`
