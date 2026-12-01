/// <reference types="vite/client" />
/**
 * "Server trace" panel for the unified devtools shell: the dev server's recent
 * requests (from `devTrace()` on `startServer`), each with every log line it
 * wrote, and a "Copy for agent" report per request.
 *
 * Styled with inline tokens (no Tailwind dep), like the Environment panel, so
 * it works even when the app's stylesheet hasn't loaded.
 */
import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';

import type { DevTraceRequest } from './dev-report.js';
import { ERROR_LEVEL, formatAgentReport } from './dev-report.js';
import { fetchServerTraces } from './dev-trace-client.js';

/** How often the panel re-reads the server trace while it is open. */
const POLL_MS = 2000;

const containerStyle: CSSProperties = {
  fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif',
  fontSize: 12,
  lineHeight: 1.5,
  padding: 16,
  color: 'inherit',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  height: '100%',
  overflow: 'auto',
};

const rowStyle: CSSProperties = {
  display: 'flex',
  gap: 12,
  alignItems: 'baseline',
  padding: '4px 8px',
  cursor: 'pointer',
  listStyle: 'none',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
};

const mutedStyle: CSSProperties = { opacity: 0.6 };

const preStyle: CSSProperties = {
  margin: 0,
  padding: 8,
  fontSize: 11,
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
  background: 'rgba(127,127,127,0.1)',
  borderRadius: 4,
};

const buttonStyle: CSSProperties = {
  font: 'inherit',
  padding: '2px 8px',
  borderRadius: 4,
  border: '1px solid rgba(127,127,127,0.4)',
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
};

function levelColor(level: number): string | undefined {
  if (level >= ERROR_LEVEL) return '#ef4444';
  if (level >= 13) return '#f59e0b';
  return undefined;
}

/** `undefined` until the first read; `null` when the server keeps no trace. */
type Loaded = readonly DevTraceRequest[] | null | undefined;

function useServerTraceList(): Loaded {
  const [requests, setRequests] = useState<Loaded>();
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      const next = await fetchServerTraces(controller.signal);
      if (!controller.signal.aborted) setRequests(next ?? null);
    }
    void read();
    const id = setInterval(() => void read(), POLL_MS);
    return () => {
      clearInterval(id);
      controller.abort();
    };
  }, []);
  return requests;
}

export function ServerTracePanel() {
  const requests = useServerTraceList();
  const [errorsOnly, setErrorsOnly] = useState(false);

  if (requests === undefined) return <div style={containerStyle}>Reading the server trace…</div>;
  if (requests === null) {
    return (
      <div style={containerStyle}>
        <p style={{ margin: 0 }}>The server keeps no trace.</p>
        <p style={{ ...mutedStyle, margin: 0 }}>
          Create <code>devTrace()</code> outside production, add it to <code>configure()</code> as a channel, and pass it
          to <code>startServer(app, {'{ trace }'})</code> and <code>withServerErrorOverlay(handler, {'{ trace }'})</code>.
        </p>
      </div>
    );
  }

  const shown = errorsOnly ? requests.filter(request => request.level >= ERROR_LEVEL) : requests;
  return (
    <div style={containerStyle}>
      <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input type="checkbox" checked={errorsOnly} onChange={event => setErrorsOnly(event.currentTarget.checked)} />
        Only requests that logged an error
      </label>
      {shown.length === 0 ? <p style={mutedStyle}>No requests yet.</p> : null}
      {shown.map(request => (
        <TraceRow key={request.requestId} request={request} />
      ))}
    </div>
  );
}

function TraceRow({ request }: { request: DevTraceRequest }) {
  const [copied, setCopied] = useState(false);
  const start = request.records[0]?.time ?? request.startedAt;
  const label =
    request.requestId === 'process' ? 'outside any request' : `${request.method ?? ''} ${request.path ?? ''}`;

  async function copy() {
    await navigator.clipboard.writeText(
      formatAgentReport({
        where: request.requestId === 'process' ? 'server, outside any request' : 'server request',
        ...(request.requestId === 'process'
          ? {}
          : {
              request: {
                method: request.method ?? 'GET',
                url: `${window.location.origin}${request.path ?? ''}`,
                requestId: request.requestId,
              },
            }),
        traces: [request],
      }),
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <details style={{ border: '1px solid rgba(127,127,127,0.25)', borderRadius: 4 }}>
      <summary style={rowStyle}>
        <span style={mutedStyle}>{new Date(request.startedAt).toLocaleTimeString()}</span>
        <span style={{ color: levelColor(request.level), minWidth: 32 }}>{request.status ?? '…'}</span>
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {label}
        </span>
        <span style={mutedStyle}>{request.records.length} lines</span>
        <button
          type="button"
          style={buttonStyle}
          onClick={event => {
            // Inside <summary>: copying must not also open or close the row.
            event.preventDefault();
            void copy();
          }}
        >
          {copied ? 'Copied' : 'Copy for agent'}
        </button>
      </summary>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: 8 }}>
        {request.dropped > 0 ? <span style={mutedStyle}>{request.dropped} earlier lines dropped</span> : null}
        {request.records.map((record, index) => (
          <details key={`${String(record.time)}-${String(index)}`}>
            <summary style={{ ...rowStyle, padding: '1px 0' }}>
              <span style={{ ...mutedStyle, minWidth: 56, textAlign: 'right' }}>+{record.time - start}ms</span>
              <span style={{ color: levelColor(record.level), minWidth: 40 }}>{record.levelName}</span>
              <span style={mutedStyle}>{record.category}</span>
              <span>{record.message}</span>
            </summary>
            <pre style={preStyle}>{record.line}</pre>
          </details>
        ))}
      </div>
    </details>
  );
}
