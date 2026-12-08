import { useEffect, useRef, useState } from 'react';
import { PlayIcon, RotateCcwIcon } from 'lucide-react';
import type { NappletToolResult } from '@hzrd149/cvm-kv/napplet';
import { registerKeys, type Connection } from '../api.js';
import { pretty } from '../values.js';
import { Button, errorText } from './kit';

/** Example arguments for each v1 tool, bound to the current namespace. */
export function template(tool: string, namespace: string, user: string): Record<string, unknown> {
  const ns = namespace || 'default';
  switch (tool) {
    case 'set_many':
      return { namespace: ns, entries: [{ key: 'example', value: { hello: 'world' }, ttlMs: 60000 }] };
    case 'get_many':
    case 'has_many':
    case 'delete_many':
      return { namespace: ns, keys: ['example'] };
    case 'clear':
      return { namespace: ns };
    case 'scan':
      return { namespace: ns, limit: 100 };
    case 'login':
      return { pubkey: user, token: '<saved token>' };
    default:
      return {};
  }
}

/** Tools that change or remove data, or end the login. */
const DESTRUCTIVE = new Set(['set_many', 'delete_many', 'clear', 'logout']);

interface Call {
  id: number;
  tool: string;
  args: Record<string, unknown>;
  ms: number;
  result?: NappletToolResult;
  error?: string;
}

interface Props {
  connection: Connection;
  namespace: string;
  onResult: (tool: string, args: Record<string, unknown>, result: NappletToolResult) => void;
  onStatus: (status: string) => void;
}

/** Call any tool the server lists with raw JSON arguments and see the unmodified result. */
export function Console({ connection, namespace, onResult, onStatus }: Props) {
  const tools = connection.tools;
  const [tool, setTool] = useState(tools.find((t) => t.name === 'scan')?.name ?? tools[0]?.name ?? '');
  const [args, setArgs] = useState(() => pretty(template(tool, namespace, connection.user)));
  const [history, setHistory] = useState<Call[]>([]);
  const [shown, setShown] = useState<number>();
  const [running, setRunning] = useState(false);
  const nextId = useRef(1);
  const definition = tools.find((t) => t.name === tool);
  const check = connection.schemas.find((s) => s.name === tool);

  let parsed: Record<string, unknown> | undefined;
  let problem = '';
  try {
    const value = JSON.parse(args) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) parsed = value as Record<string, unknown>;
    else problem = 'Arguments must be a JSON object';
  } catch (e) {
    problem = errorText(e);
  }

  function choose(name: string) {
    setTool(name);
    setArgs(pretty(template(name, namespace, connection.user)));
  }

  async function run() {
    if (!parsed || running) return;
    const callArgs = parsed;
    setRunning(true);
    onStatus(`Calling ${tool}…`);
    const started = performance.now();
    const call: Call = { id: nextId.current++, tool, args: callArgs, ms: 0 };
    try {
      call.result = await connection.raw(tool, callArgs);
      onResult(tool, callArgs, call.result);
      onStatus(`${tool} ${call.result.isError ? 'returned an error' : 'succeeded'}`);
    } catch (e) {
      call.error = errorText(e);
      onStatus(`${tool} failed`);
    } finally {
      call.ms = Math.round(performance.now() - started);
      setHistory((list) => [call, ...list].slice(0, 30));
      setShown(call.id);
      setRunning(false);
    }
  }

  const runRef = useRef(run);
  runRef.current = run;
  useEffect(
    () => registerKeys([{ id: 'tools.run', label: 'Run tool', defaultKey: 'Alt+Enter', run: () => runRef.current() }]),
    [],
  );

  const current = history.find((c) => c.id === shown);
  const outcome = current?.error
    ? { tone: 'bad', text: `failed · ${current.ms} ms` }
    : current?.result?.isError
      ? { tone: 'bad', text: `isError · ${current.ms} ms` }
      : current
        ? { tone: 'ok', text: `ok · ${current.ms} ms` }
        : undefined;

  return (
    <div className="console">
      <section className="console-input">
        <div className="list-tools">
          <select className="select grow mono" value={tool} onChange={(e) => choose(e.target.value)} aria-label="Tool">
            {tools.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name}
              </option>
            ))}
          </select>
          <Button icon={RotateCcwIcon} label="Example" variant="ghost" onClick={() => choose(tool)} />
          <Button
            icon={PlayIcon}
            label={running ? 'Running…' : 'Run'}
            variant={DESTRUCTIVE.has(tool) ? 'danger' : 'primary'}
            wide
            disabled={!parsed || running}
            onClick={run}
          />
        </div>
        <p className="muted small" data-select="text">
          {definition?.description ?? 'No description.'}
          {check && !check.ok && <span className="error-text"> Schema differs from cvm-kv v1.</span>}
          {!check && ' Not part of cvm-kv v1.'}
          {DESTRUCTIVE.has(tool) && <span className="warn-text"> Changes the store or your login.</span>}
        </p>
        <textarea
          className="code editor"
          value={args}
          onChange={(e) => setArgs(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void run();
          }}
          spellCheck={false}
          aria-label="Arguments (JSON)"
          aria-invalid={!!problem}
        />
        <p className={problem ? 'error-text' : 'muted small'}>
          {problem || 'Ctrl+Enter runs. Calls go through the shell with payments denied.'}
        </p>
        {definition && (
          <details className="schema">
            <summary className="muted small">Input and output schema</summary>
            <pre className="code" data-select="text">
              {pretty({ inputSchema: definition.inputSchema, outputSchema: definition.outputSchema })}
            </pre>
          </details>
        )}
      </section>
      <section className="console-output" aria-label="Result">
        {current ? (
          <>
            <div className="panel-head">
              <span className="panel-title mono">{current.tool}</span>
              <span className={`badge ${outcome?.tone}`}>{outcome?.text}</span>
            </div>
            <pre className="code value" data-select="text">
              {current.error ?? pretty(current.result)}
            </pre>
          </>
        ) : (
          <p className="muted padded">Run a tool to see its raw result: structuredContent, content and isError.</p>
        )}
        {history.length > 0 && (
          <>
            <h2 className="section-label">History</h2>
            <ul className="rows compact" role="listbox" aria-label="Call history">
              {history.map((c) => (
                <li key={c.id} role="option" aria-selected={c.id === shown} className="row">
                  <button
                    type="button"
                    className="row-main"
                    onClick={() => {
                      setShown(c.id);
                      setTool(c.tool);
                      setArgs(pretty(c.args));
                    }}
                  >
                    <span className="key mono">{c.tool}</span>
                    <span className={`meta ${c.error || c.result?.isError ? 'error-text' : ''}`}>
                      {c.error || c.result?.isError ? 'error' : 'ok'} · {c.ms} ms
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
