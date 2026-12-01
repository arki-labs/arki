/**
 * The development error page the server answers with: the cause chain first,
 * then the fix hint, the request, every log record of the request, and the
 * full error. "Copy for agent" copies `formatAgentReport(report)`.
 *
 * Development only. A production answer never carries causes or log lines.
 */
import type { DevErrorReport, DevTraceRecord, DevTraceRequest } from './dev-report.js';
import { causeChain, ERROR_LEVEL, formatAgentReport, remediationOf, traceIdsOf } from './dev-report.js';

/** The HTML page for a report. `title` is the page heading, such as `App failed to boot`. */
export function renderDevErrorPage(title: string, report: DevErrorReport): string {
  const chain = report.error === undefined ? [] : causeChain(report.error);
  const fix = report.error === undefined ? undefined : remediationOf(report.error);
  const traceIds = traceIdsOf(report.traces);
  const root = chain.at(-1);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}${root === undefined ? '' : ` · ${escapeHtml(root.name)}`}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
  <header>
    <div>
      <h1>${escapeHtml(title)}</h1>
      <p class="meta">${escapeHtml(report.where)} · dev only · <code>@arki/tanstack-start</code></p>
    </div>
    <div class="actions">
      <button type="button" id="arki-copy">Copy for agent</button>
      <button type="button" onclick="location.reload()">Retry</button>
    </div>
  </header>
  ${root === undefined ? '' : `<p class="root">${escapeHtml(root.message)}</p>`}
  <section>
    <h2>Cause chain</h2>
    <ol class="chain">${chain.map(link => `<li><b>${escapeHtml(link.name)}</b>${link.code === undefined ? '' : ` <code>${escapeHtml(link.code)}</code>`}<div>${escapeHtml(link.message)}</div></li>`).join('')}</ol>
  </section>
  ${fix === undefined ? '' : `<section><h2>Fix hint</h2><p>${escapeHtml(fix)}</p></section>`}
  ${report.request === undefined ? '' : `<section><h2>Request</h2><p class="mono">${escapeHtml(report.request.method)} ${escapeHtml(report.request.url)}${report.request.requestId === undefined ? '' : ` · request ${escapeHtml(report.request.requestId)}`}</p></section>`}
  ${traceIds.length === 0 ? '' : `<section><h2>OpenTelemetry trace</h2><p class="mono">${traceIds.map(id => escapeHtml(id)).join(', ')}</p></section>`}
  ${report.traces.map(trace => renderTrace(trace)).join('')}
  ${report.error === undefined ? '' : `<section><h2>Error</h2><pre>${escapeHtml(JSON.stringify(report.error, null, 2))}</pre></section>`}
  ${Object.entries(report.extra ?? {}).map(([name, text]) => `<section><h2>${escapeHtml(name)}</h2><pre>${escapeHtml(text)}</pre></section>`).join('')}
</main>
<textarea id="arki-report" hidden readonly>${escapeHtml(formatAgentReport(report))}</textarea>
<script>${COPY_SCRIPT}</script>
</body>
</html>`;
}

function renderTrace(trace: DevTraceRequest): string {
  const start = trace.records[0]?.time ?? trace.startedAt;
  const heading =
    trace.requestId === 'process'
      ? 'Server log: outside any request'
      : `Server log: ${trace.method ?? ''} ${trace.path ?? ''}${trace.status === undefined ? '' : ` → ${String(trace.status)}`}`;
  return `<section>
    <h2>${escapeHtml(heading)}</h2>
    ${trace.dropped > 0 ? `<p class="meta">${String(trace.dropped)} earlier records dropped</p>` : ''}
    <div class="trace">${trace.records.map(record => renderRecord(record, start)).join('')}</div>
  </section>`;
}

function renderRecord(record: DevTraceRecord, start: number): string {
  const tone = record.level >= ERROR_LEVEL ? 'error' : record.level >= 13 ? 'warn' : '';
  return `<details class="${tone}"><summary><span class="t">+${String(record.time - start)}ms</span><span class="lvl">${escapeHtml(record.levelName)}</span><span class="cat">${escapeHtml(record.category)}</span><span>${escapeHtml(record.message)}</span></summary><pre>${escapeHtml(prettyLine(record.line))}</pre></details>`;
}

/** The logged JSON line, indented. A line that is not JSON (a custom formatter) shows as written. */
function prettyLine(line: string): string {
  try {
    return JSON.stringify(JSON.parse(line), null, 2);
  } catch {
    return line;
  }
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const COPY_SCRIPT = `
document.getElementById('arki-copy').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  const text = document.getElementById('arki-report').value;
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; }
  catch { const area = document.getElementById('arki-report'); area.hidden = false; area.select(); button.textContent = 'Select and copy'; }
  setTimeout(() => { button.textContent = 'Copy for agent'; }, 2000);
});`;

const STYLE = `
:root { color-scheme: light dark; --bg:#fafafa; --fg:#18181b; --muted:#71717a; --panel:#f4f4f5; --line:#e4e4e7; --red:#dc2626; --amber:#b45309; }
@media (prefers-color-scheme: dark) { :root { --bg:#09090b; --fg:#e4e4e7; --panel:#18181b; --line:#27272a; --red:#f87171; --amber:#fbbf24; } }
body { margin:0; background:var(--bg); color:var(--fg); font:14px/1.5 ui-sans-serif, system-ui, -apple-system, sans-serif; }
main { max-width:64rem; margin:0 auto; padding:2rem 1.25rem 4rem; }
header { display:flex; gap:1rem; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; }
h1 { margin:0; font-size:1.25rem; color:var(--red); }
h2 { margin:1.75rem 0 .5rem; font-size:.75rem; letter-spacing:.05em; text-transform:uppercase; color:var(--muted); }
.meta { margin:.25rem 0 0; color:var(--muted); font-size:.75rem; }
.root { margin:1.25rem 0 0; padding:.75rem 1rem; border-left:3px solid var(--red); background:var(--panel); font:600 .9375rem/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; white-space:pre-wrap; word-break:break-word; }
.actions { display:flex; gap:.5rem; }
button { font:inherit; padding:.4rem .8rem; border:1px solid var(--line); border-radius:.375rem; background:var(--panel); color:var(--fg); cursor:pointer; }
button:first-child { background:var(--fg); color:var(--bg); border-color:var(--fg); }
.chain { margin:0; padding-left:1.25rem; } .chain li { margin:.35rem 0; } .chain div { color:var(--muted); white-space:pre-wrap; word-break:break-word; }
code, .mono, pre, .trace { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; }
.mono { font-size:.8125rem; word-break:break-all; }
pre { margin:0; padding:.75rem 1rem; background:var(--panel); border-radius:.375rem; overflow-x:auto; font-size:.75rem; line-height:1.5; white-space:pre-wrap; word-break:break-word; }
.trace { border:1px solid var(--line); border-radius:.375rem; font-size:.75rem; }
.trace details + details { border-top:1px solid var(--line); }
.trace summary { display:flex; gap:.75rem; padding:.35rem .75rem; cursor:pointer; list-style:none; }
.trace summary span:last-child { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.trace details[open] summary span:last-child { white-space:normal; }
.trace .t { color:var(--muted); min-width:4.5rem; text-align:right; } .trace .lvl { min-width:2.75rem; } .trace .cat { color:var(--muted); }
.trace .error .lvl, .trace .error summary span:last-child { color:var(--red); } .trace .warn .lvl { color:var(--amber); }
.trace pre { border-radius:0; }
`;
