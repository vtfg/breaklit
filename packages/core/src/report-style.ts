export const reportStyles = `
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
