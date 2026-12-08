import { useCallback, useEffect, useState } from 'react';
import { DatabaseIcon, KeyRoundIcon, LogInIcon, PlusIcon, TerminalIcon } from 'lucide-react';
import type { NappletToolResult } from '@hzrd149/cvm-kv/napplet';
import { shortKey } from '../address.js';
import { registerKeys } from '../api.js';
import { addNamespace, removeNamespace, scopeOf, setToken, type SavedState } from '../saved.js';
import { nameProblem } from '../values.js';
import type { Session } from './App';
import { Console } from './Console';
import { Entries } from './Entries';
import { Button, Notice, StatusLine } from './kit';
import { SessionPanel } from './SessionPanel';

type Tab = 'entries' | 'console' | 'session';
const TABS: { id: Tab; label: string; icon: typeof DatabaseIcon }[] = [
  { id: 'entries', label: 'Entries', icon: DatabaseIcon },
  { id: 'console', label: 'Tools', icon: TerminalIcon },
  { id: 'session', label: 'Session', icon: KeyRoundIcon },
];

interface Props {
  session: Session;
  saved: SavedState;
  update: (change: (s: SavedState) => SavedState) => void;
  busy: string;
  onLogin: (fresh: boolean) => Promise<void>;
  onSession: (session: Session) => void;
  onDisconnect: () => void;
}

/** One connected server: its namespaces and entries, a raw tool console, and the session. */
export function Inspector({ session, saved, update, busy, onLogin, onSession, onDisconnect }: Props) {
  const { connection, loggedIn } = session;
  const scope = scopeOf(connection.server.pubkey, connection.user);
  const namespaces = saved.namespaces[scope] ?? [];
  const [tab, setTab] = useState<Tab>('entries');
  const [namespace, setNamespace] = useState(namespaces[0] ?? '');
  const [adding, setAdding] = useState(namespaces.length === 0);
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState('Connected');

  useEffect(
    () =>
      registerKeys(
        TABS.map((t, i) => ({
          id: `tab.${t.id}`,
          label: `Show ${t.label}`,
          defaultKey: `Alt+${i + 1}`,
          run: () => setTab(t.id),
        })),
      ),
    [],
  );

  const draftProblem = draft ? nameProblem(draft) : null;
  function openNamespace() {
    if (!draft || draftProblem) return;
    update((s) => addNamespace(s, scope, draft));
    setNamespace(draft);
    setDraft('');
    setAdding(false);
    setTab('entries');
  }
  const forgetNamespace = useCallback(
    (name: string) => {
      update((s) => removeNamespace(s, scope, name));
      if (name === namespace) setNamespace(namespaces.find((n) => n !== name) ?? '');
    },
    [update, scope, namespace, namespaces],
  );

  /** Keep the app's login state in step with auth tools run from the console. */
  const onRaw = useCallback(
    (name: string, args: Record<string, unknown>, result: NappletToolResult) => {
      if (result.isError) return;
      if (name === 'logout') {
        update((s) => setToken(s, scope, undefined));
        onSession({ connection, loggedIn: false });
      } else if (name === 'login') {
        const token = (result.structuredContent as { token?: unknown } | undefined)?.token;
        if (typeof token === 'string' && args.pubkey === connection.user) update((s) => setToken(s, scope, token));
        onSession({ connection, loggedIn: true });
      }
    },
    [update, scope, onSession, connection],
  );

  const namespacePicker = (
    <select
      className="select ns-select"
      value={adding ? '\0add' : namespace}
      aria-label="Namespace"
      onChange={(e) => {
        if (e.target.value === '\0add') setAdding(true);
        else {
          setAdding(false);
          setNamespace(e.target.value);
        }
      }}
    >
      {!namespace && !adding && <option value="">No namespace</option>}
      {namespaces.map((n) => (
        <option key={n} value={n}>
          {n}
        </option>
      ))}
      <option value={'\0add'}>Open namespace…</option>
    </select>
  );

  return (
    <div className="app">
      <nav className="toolbar">
        <div className="tabs" role="tablist" aria-label="View">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              className="tab"
              aria-selected={tab === t.id}
              title={t.label}
              onClick={() => setTab(t.id)}
            >
              <t.icon aria-hidden size={18} />
              <span className="label">{t.label}</span>
            </button>
          ))}
        </div>
        {tab !== 'session' && namespacePicker}
      </nav>
      {!loggedIn && (
        <div className="banner">
          <Notice tone={session.loginError ? 'error' : 'info'}>
            {session.loginError ?? 'Logged out. The store tools need a login.'}
          </Notice>
          <Button
            icon={LogInIcon}
            label={busy || 'Log in'}
            variant="primary"
            disabled={!!busy}
            onClick={() => onLogin(false)}
          />
        </div>
      )}
      {adding && tab !== 'session' && (
        <div className="banner">
          <input
            className="input grow"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') openNamespace();
              if (e.key === 'Escape' && namespaces.length) setAdding(false);
            }}
            placeholder="Namespace name, e.g. default"
            aria-label="Namespace to open"
            aria-invalid={!!draftProblem}
            spellCheck={false}
            autoFocus
          />
          <Button
            icon={PlusIcon}
            label="Open"
            variant="primary"
            disabled={!draft || !!draftProblem}
            onClick={openNamespace}
          />
          {draftProblem && <span className="error-text">{draftProblem}</span>}
        </div>
      )}
      <main className="main">
        {tab === 'entries' && (
          <Entries
            key={namespace}
            connection={connection}
            loggedIn={loggedIn}
            namespace={namespace}
            namespaces={namespaces}
            onNamespace={(n) => {
              setAdding(false);
              setNamespace(n);
            }}
            onAddNamespace={() => setAdding(true)}
            onForgetNamespace={forgetNamespace}
            onStatus={setStatus}
          />
        )}
        {tab === 'console' && (
          <Console connection={connection} namespace={namespace} onResult={onRaw} onStatus={setStatus} />
        )}
        {tab === 'session' && (
          <SessionPanel
            session={session}
            hasToken={!!saved.tokens[scope]}
            busy={busy}
            onLogin={onLogin}
            onLoggedOut={() => {
              update((s) => setToken(s, scope, undefined));
              onSession({ connection, loggedIn: false });
            }}
            onForgetToken={() => update((s) => setToken(s, scope, undefined))}
            onDisconnect={onDisconnect}
          />
        )}
      </main>
      <StatusLine
        fields={[
          busy || status,
          namespace && `ns ${namespace}`,
          `server ${shortKey(connection.server.pubkey)}`,
          loggedIn ? `as ${shortKey(connection.user)}` : 'logged out',
        ]}
      />
    </div>
  );
}
