export function reportHtml(json: string): string {
  if (Buffer.byteLength(json, "utf8") > 10 * 1024 * 1024) {
    throw new RangeError("HTML reports support at most 10 MiB of JSON.")
  }

  const data = json.replaceAll("<", "\\u003c")

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Breaklit · Run report</title>
<style>
${reportStyles}
</style>
</head>
<body>
<aside class="sidebar">
  <a class="brand" href="#overview"><span class="mark" aria-hidden="true">b</span>Breaklit</a>
  <div class="sidebar-label">Run inspector</div>
  <nav class="nav" aria-label="Report sections"><a href="#overview">Overview</a><a href="#timeline">Timeline</a><a href="#assertions">Assertions</a><a href="#coverage">Coverage</a><a href="#scenario">Scenario</a><a href="#execution">Execution</a></nav>
  <div class="sidebar-note"><strong>Local by design</strong>This file stays on your device.<br>No server. No telemetry.</div>
</aside>
<main>
  <header class="toolbar"><div><div class="eyebrow">Resilience / run report</div><div class="file-name" id="file-name">Embedded report</div></div><label class="open-file" for="open-report">↗ Open report JSON<input id="open-report" type="file" accept=".json,application/json"></label></header>
  <p id="import-error" class="alert error" role="alert" hidden></p>
  <section id="overview"><div class="title-row"><div><h1 id="report-name">Run report</h1><p class="subtitle" id="report-description"></p><div id="run-id" class="identity"></div></div><span id="overall-status" class="badge overall"></span></div><div id="stats" class="stats"></div><div id="limits"></div></section>
  <div class="columns">
    <div>
      <section class="panel" id="timeline"><div class="panel-head"><h2>Observed timeline</h2><span class="count" id="event-count"></span></div><div class="filters" id="filters"><button type="button" data-kind="all" aria-pressed="true">All events</button><button type="button" data-kind="http" aria-pressed="false">HTTP requests</button><button type="button" data-kind="blocked" aria-pressed="false">Blocked requests</button><button type="button" data-kind="log" aria-pressed="false">Application logs</button><input id="event-search" class="search" type="search" aria-label="Search timeline" placeholder="Filter by provider, operation, event, or outcome…"></div><ol id="events" class="timeline"></ol><div class="footnote">HTTP requests may include SDK retries. Function spans are available in terminal and JSON reports. This timeline does not display them. Timing and log order do not establish causality.</div></section>
      <section class="panel" id="scenario"><div class="panel-head"><h2>Scenario & replay</h2><span class="count">Recorded configuration</span></div><div class="panel-body" id="scenarios"></div></section>
      <section class="panel" id="execution"><div class="panel-head"><h2>Workflow execution</h2><span id="execution-status" class="badge"></span></div><div class="panel-body" id="execution-data"></div></section>
    </div>
    <div>
      <section class="panel" id="assertions"><div class="panel-head"><h2>Assertions</h2><span class="count" id="assertion-count"></span></div><div class="panel-body" id="assertion-list"></div><div class="footnote">Assertions record outcomes, not automatic causal links to events. Inspect the timeline and coverage for the observed evidence.</div></section>
      <section class="panel" id="coverage"><div class="panel-head"><h2>Fault coverage</h2><span class="count">Confirmed injection</span></div><div class="panel-body" id="coverage-data"></div></section>
    </div>
  </div>
  <footer class="footer"><span>Breaklit · Local report</span><span id="schema-version"></span></footer>
</main>
<script type="application/json" id="report-data">${data}</script>
<script>${viewerScript}</script>
</body>
</html>`
}

const reportStyles = `
:root {
  color-scheme: light;
  --ink: #202b32;
  --muted: #66747e;
  --line: #dde3e6;
  --paper: #f5f7f8;
  --green: #167353;
  --red: #b33d37;
  --amber: #966515;
  --purple: #7254a5;
  --mono: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-family:
    Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont,
    "Segoe UI", sans-serif;
}
* {
  box-sizing: border-box;
}
body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-size: 14px;
  line-height: 1.55;
}
button,
input,
label[for] {
  font: inherit;
}
button,
label[for] {
  cursor: pointer;
}
button:focus-visible,
a:focus-visible,
input:focus-visible,
label:focus-within {
  outline: 3px solid #d88d35;
  outline-offset: 3px;
}
a {
  color: inherit;
  text-decoration: none;
}
a:hover {
  text-decoration: underline;
}
button {
  border: 1px solid var(--line);
  background: white;
  border-radius: 7px;
  padding: 8px 13px;
  color: var(--ink);
}
button:hover {
  background: #f0f3f5;
}
[hidden] {
  display: none !important;
}
.sidebar {
  position: fixed;
  inset: 0 auto 0 0;
  width: 220px;
  background: #17242c;
  color: #d8e1e5;
  padding: 30px 24px;
  display: flex;
  flex-direction: column;
}
.brand {
  font-size: 23px;
  letter-spacing: -1px;
  font-weight: 750;
  display: flex;
  gap: 12px;
  align-items: center;
}
.mark {
  background: #e9a15a;
  color: #17242c;
  width: 29px;
  height: 29px;
  display: grid;
  place-items: center;
  border-radius: 7px;
  font: 800 22px var(--mono);
}
.sidebar-label {
  text-transform: uppercase;
  letter-spacing: 1.6px;
  font-size: 10px;
  color: #8ea1ab;
  margin: 48px 0 12px;
}
.nav {
  display: grid;
  gap: 6px;
}
.nav a {
  padding: 9px 10px;
  border-radius: 6px;
  color: #bac9d1;
}
.nav a:hover {
  background: #263740;
  color: white;
  text-decoration: none;
}
.sidebar-note {
  margin-top: auto;
  font-size: 11px;
  color: #90a4af;
  border-top: 1px solid #31424c;
  padding-top: 18px;
}
.sidebar-note strong {
  display: block;
  color: #cfdbdf;
  font-size: 12px;
  margin-bottom: 5px;
}
main {
  max-width: 1470px;
  margin-left: 220px;
  padding: 30px 42px 55px;
}
.toolbar {
  display: flex;
  justify-content: space-between;
  gap: 20px;
  align-items: center;
  border-bottom: 1px solid var(--line);
  padding-bottom: 22px;
  margin-bottom: 30px;
}
.eyebrow {
  text-transform: uppercase;
  letter-spacing: 1.5px;
  color: var(--muted);
  font-size: 10px;
  font-weight: 700;
}
.file-name {
  color: var(--muted);
  font: 11px var(--mono);
  margin-top: 5px;
  overflow-wrap: anywhere;
}
.open-file {
  display: inline-flex;
  gap: 9px;
  align-items: center;
  background: white;
  border: 1px solid var(--line);
  border-radius: 7px;
  padding: 8px 14px;
  font-weight: 600;
  white-space: nowrap;
}
.open-file input {
  position: absolute;
  width: 1px;
  height: 1px;
  clip-path: inset(50%);
  overflow: hidden;
}
.title-row {
  display: flex;
  justify-content: space-between;
  gap: 20px;
  align-items: start;
}
h1 {
  overflow-wrap: anywhere;
  font-size: 30px;
  line-height: 1.2;
  letter-spacing: -1px;
  font-weight: 650;
  margin: 0 0 9px;
}
h2 {
  font-size: 16px;
  font-weight: 650;
  letter-spacing: -0.3px;
  margin: 0;
}
h3 {
  font-size: 13px;
  margin: 0;
}
.subtitle {
  color: var(--muted);
  margin: 0;
}
.identity {
  font: 10px var(--mono);
  color: var(--muted);
  margin-top: 12px;
  overflow-wrap: anywhere;
}
.badge {
  display: inline-block;
  white-space: nowrap;
  padding: 3px 8px;
  border-radius: 5px;
  background: #edf1f3;
  color: #566771;
  font-size: 11px;
  font-weight: 650;
}
.badge.good {
  background: #e4f3ec;
  color: var(--green);
}
.badge.bad {
  background: #fbeae8;
  color: var(--red);
}
.badge.warn {
  background: #fff2d8;
  color: var(--amber);
}
.badge.log {
  background: #eee9f7;
  color: var(--purple);
}
.overall {
  font-size: 13px;
  padding: 7px 13px;
}
.stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 1px;
  border: 1px solid var(--line);
  border-radius: 9px;
  overflow: hidden;
  background: var(--line);
  margin: 26px 0;
}
.stat {
  background: white;
  padding: 18px 21px;
}
.stat-label {
  color: var(--muted);
  font-size: 11px;
}
.stat-value {
  font-size: 25px;
  font-weight: 600;
  letter-spacing: -0.8px;
  margin-top: 3px;
}
.stat-value small {
  font-size: 13px;
  font-weight: 400;
  color: var(--muted);
  letter-spacing: 0;
}
.alert {
  padding: 12px 16px;
  border: 1px solid #edc8a0;
  border-left: 3px solid #cc8a37;
  border-radius: 6px;
  background: #fff7ea;
  color: #775019;
  margin: 15px 0;
}
.error {
  background: #fbeae8;
  color: var(--red);
  border-color: #e4b3af;
}
.columns {
  display: grid;
  grid-template-columns: minmax(0, 1.45fr) minmax(290px, 1fr);
  gap: 22px;
  align-items: start;
}
.panel {
  background: white;
  border: 1px solid var(--line);
  border-radius: 9px;
  min-width: 0;
  margin-bottom: 22px;
  scroll-margin-top: 20px;
}
.panel-head {
  padding: 18px 21px;
  border-bottom: 1px solid var(--line);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.panel-head .count {
  color: var(--muted);
  font: 11px var(--mono);
}
.panel-body {
  padding: 17px 21px;
}
.note {
  font-size: 11px;
  color: var(--muted);
  line-height: 1.6;
}
.empty {
  color: var(--muted);
  padding: 18px 0;
  font-size: 12px;
}
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  border-bottom: 1px solid var(--line);
  padding: 12px 18px;
}
.filters button {
  font-size: 11px;
  border: 0;
  padding: 6px 9px;
  background: transparent;
  color: var(--muted);
}
.filters button[aria-pressed="true"] {
  background: #eaf0f3;
  color: var(--ink);
  font-weight: 650;
}
.search {
  width: 100%;
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 7px 10px;
  font-size: 12px;
  margin-top: 7px;
  background: #fafbfc;
}
.timeline {
  list-style: none;
  margin: 0;
  padding: 0 21px;
}
.event {
  padding: 16px 0;
  border-bottom: 1px solid #edf0f2;
  display: grid;
  grid-template-columns: 70px minmax(0, 1fr);
  gap: 12px;
  scroll-margin-top: 25px;
}
.event:last-child {
  border: 0;
}
.time {
  font: 10px var(--mono);
  color: var(--muted);
  padding-top: 4px;
}
.event-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.event-name {
  font: 600 12px var(--mono);
  overflow-wrap: anywhere;
}
.event-meta {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
  align-items: center;
  margin-top: 7px;
  color: var(--muted);
  font-size: 11px;
}
.event details {
  margin-top: 8px;
}
.event:target {
  background: #fff6df;
}
.event details summary,
details summary {
  cursor: pointer;
  color: var(--muted);
  font-size: 11px;
}
.footnote {
  border-top: 1px solid var(--line);
  padding: 12px 21px;
  color: var(--muted);
  font-size: 10px;
}
.assertion {
  padding: 12px 0;
  border-bottom: 1px solid #edf0f2;
}
.assertion:last-child {
  border: 0;
}
.assertion summary {
  display: flex;
  justify-content: space-between;
  align-items: start;
  gap: 9px;
  color: var(--ink);
  font-size: 12px;
}
.assertion p {
  font-size: 12px;
  white-space: pre-wrap;
}
.evidence {
  font-size: 11px;
  color: #4c6b7c;
  margin: 8px 0 0;
  display: inline-block;
}
.operation {
  padding-bottom: 18px;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--line);
}
.operation:last-child {
  margin-bottom: 0;
  border: 0;
  padding-bottom: 0;
}
.operation-title {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
  overflow-wrap: anywhere;
}
.coverage-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 11px;
  padding: 5px 0;
}
.coverage-row .fault {
  font-family: var(--mono);
  overflow-wrap: anywhere;
}
.positions {
  font: 10px var(--mono);
  color: #4c6b7c;
  margin-left: 5px;
}
.section-label {
  color: var(--muted);
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 1px;
  margin: 15px 0 7px;
}
.steps {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.steps .badge {
  white-space: normal;
  font: 10px var(--mono);
}
.kv {
  display: grid;
  grid-template-columns: 100px minmax(0, 1fr);
  gap: 7px 12px;
  font-size: 11px;
  margin: 10px 0;
}
.kv dt {
  color: var(--muted);
}
.kv dd {
  margin: 0;
  font-family: var(--mono);
  overflow-wrap: anywhere;
}
pre {
  font: 11px / 1.65 var(--mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: #f6f8f9;
  border: 1px solid #e7ecef;
  border-radius: 5px;
  padding: 12px;
  max-height: 300px;
  overflow: auto;
}
.scenario {
  padding-bottom: 18px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 18px;
}
.scenario:last-child {
  padding: 0;
  border: 0;
  margin: 0;
}
.footer {
  font-size: 11px;
  color: var(--muted);
  padding-top: 8px;
  display: flex;
  justify-content: space-between;
  gap: 14px;
}
@media (min-width: 1600px) {
  main {
    margin-right: auto;
  }
}
@media (max-width: 1080px) {
  main {
    padding: 25px;
  }
  .columns {
    grid-template-columns: 1fr;
  }
  .sidebar {
    width: 185px;
    padding: 25px 18px;
  }
  main {
    margin-left: 185px;
  }
}
@media (max-width: 650px) {
  .sidebar {
    position: static;
    width: auto;
    padding: 16px 20px;
    display: block;
  }
  .brand {
    font-size: 20px;
  }
  .sidebar-label,
  .sidebar-note {
    display: none;
  }
  .nav {
    display: flex;
    gap: 3px;
    overflow: auto;
    margin-top: 12px;
  }
  .nav a {
    font-size: 11px;
    padding: 5px 8px;
    white-space: nowrap;
  }
  main {
    margin: 0;
    padding: 20px 16px;
  }
  .toolbar {
    gap: 8px;
    margin-bottom: 23px;
    padding-bottom: 16px;
  }
  .open-file {
    font-size: 11px;
    padding: 8px 10px;
  }
  h1 {
    font-size: 24px;
  }
  .title-row {
    display: block;
  }
  .overall {
    margin-top: 14px;
  }
  .stats {
    grid-template-columns: repeat(2, 1fr);
  }
  .stat {
    padding: 14px 16px;
  }
  .stat-value {
    font-size: 22px;
  }
  .event {
    grid-template-columns: 54px minmax(0, 1fr);
    gap: 6px;
  }
  .panel-head,
  .panel-body {
    padding: 15px;
  }
  .timeline {
    padding: 0 15px;
  }
  .event-heading {
    align-items: start;
  }
  .event-name {
    font-size: 11px;
  }
  .badge {
    font-size: 10px;
  }
  .footer {
    display: block;
  }
}
`

const viewerScript = `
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
      report.coverage.requirements.some((requirement) => !object(requirement))
    )
      throw new Error("Invalid coverage entries.")
    if (
      report.logs !== undefined &&
      (!Array.isArray(report.logs) ||
        report.logs.some((log) => !object(log)))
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
        ...report.requests.map((request, index) => ({
          kind: "http",
          data: request,
          id: "http-" + index,
          at: request.startedAtMs,
        })),
        ...(report.blockedRequests || []).map((blockedRequest, index) => ({
          kind: "blocked",
          data: blockedRequest,
          id: "blocked-" + index,
          at: blockedRequest.startedAtMs,
        })),
        ...(report.logs || []).map((log, index) => ({
          kind: "log",
          data: log,
          id: "log-" + index,
          at: log.startedAtMs,
        })),
      ].sort(
        (firstEvent, secondEvent) =>
          (Number.isFinite(firstEvent.at) ? firstEvent.at : Infinity) -
          (Number.isFinite(secondEvent.at) ? secondEvent.at : Infinity),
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
          report.assertions.filter((assertion) => assertion.status === "passed")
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
      if (report.droppedSpans)
        limits.append(
          node(
            "p",
            report.droppedSpans +
              " execution spans were dropped. Captured execution trace is incomplete.",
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
        report.assertions.filter((assertion) => assertion.status === "passed")
          .length +
        " / " +
        report.assertions.length +
        " passed"
      if (!report.assertions.length)
        message(
          list,
          "No assertions were recorded. Behavior is not verified by output checks.",
        )
      for (const assertion of report.assertions) {
        const row = node("details", undefined, "assertion")
        const summary = node("summary")
        summary.append(node("span", assertion.name), badge(assertion.status))
        row.append(summary)
        if (assertion.status === "failed") row.open = true
        if (assertion.expected)
          row.append(
            node("p", "Expected workflow outcome: " + assertion.expected),
          )
        if (assertion.error !== undefined)
          row.append(
            node(
              "p",
              object(assertion.error)
                ? [assertion.error.name, assertion.error.message]
                    .filter(Boolean)
                    .join(": ")
                : JSON.stringify(assertion.error),
            ),
          )
        else
          row.append(
            node(
              "p",
              assertion.status === "passed"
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
      for (const requirement of this.report.coverage.requirements) {
        const row = node("div", undefined, "coverage-row")
        const label = node(
          "span",
          requirement.provider +
            "." +
            requirement.operation +
            " / " +
            requirement.fault,
          "fault",
        )
        const numbers = this.report.requests
          .filter(
            (request) =>
              request.provider === requirement.provider &&
              request.operation === requirement.operation &&
              request.fault === requirement.fault &&
              request.injected &&
              (requirement.number === undefined ||
                request.number === requirement.number),
          )
          .map((request) => request.number)
        this.evidence(label, requirement.provider, requirement.operation, numbers)
        if (requirement.number !== undefined && !numbers.length)
          label.append(node("span", " at #" + requirement.number))
        row.append(label, badge(requirement.status))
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
