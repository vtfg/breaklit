import { reportStyles } from "./report-style"
import { viewerScript } from "./viewer"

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
      <section class="panel" id="timeline"><div class="panel-head"><h2>Observed timeline</h2><span class="count" id="event-count"></span></div><div class="filters" id="filters"><button type="button" data-kind="all" aria-pressed="true">All events</button><button type="button" data-kind="http" aria-pressed="false">HTTP requests</button><button type="button" data-kind="blocked" aria-pressed="false">Blocked requests</button><button type="button" data-kind="log" aria-pressed="false">Application logs</button><input id="event-search" class="search" type="search" aria-label="Search timeline" placeholder="Filter by provider, operation, event, or outcome…"></div><ol id="events" class="timeline"></ol><div class="footnote">HTTP requests may include SDK retries. Logical tool calls are unobserved here. Timing and log order do not establish causality.</div></section>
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
