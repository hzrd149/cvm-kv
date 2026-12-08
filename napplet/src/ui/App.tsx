import { useCallback, useEffect, useRef, useState } from 'react';
import { identity } from '@napplet/sdk';
import { InvalidTokenError } from '@hzrd149/cvm-kv';
import { IncompatibleSchemaError, type SchemaCheck } from '@hzrd149/cvm-kv/napplet';
import { shortKey, type ServerRef } from '../address.js';
import { loadSaved, openConnection, saveSaved, type Connection } from '../api.js';
import { runtimeHasDomain } from '../domain-availability.js';
import { OPTIONAL_NAPS, REQUIRED_NAPS } from '../naps.js';
import { EMPTY, rememberServer, scopeOf, setToken, type SavedState } from '../saved.js';
import { Connect } from './Connect';
import { Inspector } from './Inspector';
import { errorText, Notice, StatusLine } from './kit';

// Injected domains are fixed for the load, so one check at startup suffices.
const inShell = Boolean((window as Window & { napplet?: unknown }).napplet);
const missing = REQUIRED_NAPS.filter((nap) => !runtimeHasDomain(nap.domain));

export interface Session {
  connection: Connection;
  /** Bound to the user on the server; the KV tools need it. */
  loggedIn: boolean;
  /** The last login failure, shown until the next attempt. */
  loginError?: string;
}

function Unsupported() {
  const naps = [
    ...REQUIRED_NAPS.map((n) => ({ ...n, required: true })),
    ...OPTIONAL_NAPS.map((n) => ({ ...n, required: false })),
  ];
  return (
    <div className="app">
      <div className="pane padded" data-select="text">
        <Notice tone="error">
          {inShell
            ? `This shell does not offer ${missing.map((n) => n.name).join(', ')}, which the store inspector needs to log in and call the server.`
            : 'This is a napplet: open it from a napplet shell, which provides your account and the encrypted connection to the store.'}
        </Notice>
        <ul className="nap-list">
          {naps.map((nap) => {
            const present = runtimeHasDomain(nap.domain);
            return (
              <li key={nap.domain} className={present ? 'ok' : nap.required ? 'bad' : 'off'}>
                <b>{nap.name}</b>{' '}
                <span className="badge">{present ? 'available' : nap.required ? 'missing' : 'not available'}</span>
                <span className="muted">{nap.use}</span>
              </li>
            );
          })}
        </ul>
      </div>
      <StatusLine fields={['Unsupported shell']} />
    </div>
  );
}

/** The shell check, the signed-in user, then connecting to and inspecting one server. */
export function App() {
  const [user, setUser] = useState<string>();
  const [saved, setSaved] = useState<SavedState>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [session, setSession] = useState<Session>();
  const [phase, setPhase] = useState('');
  const [error, setError] = useState('');
  const [mismatch, setMismatch] = useState<{ server: ServerRef; checks: SchemaCheck[] }>();
  const savedRef = useRef(saved);
  const attempt = useRef(0);

  useEffect(() => {
    if (missing.length) return;
    let live = true;
    let changed = false;
    const sub = identity.onChanged((pubkey) => {
      changed = true;
      setUser(pubkey);
    });
    identity
      .getPublicKey()
      .then((pubkey) => live && !changed && setUser(pubkey))
      .catch(() => live && setUser(''));
    loadSaved().then((state) => {
      if (!live) return;
      savedRef.current = state;
      setSaved(state);
      setLoaded(true);
    });
    return () => {
      live = false;
      sub.close();
    };
  }, []);

  const update = useCallback((change: (state: SavedState) => SavedState) => {
    const next = change(savedRef.current);
    savedRef.current = next;
    setSaved(next);
    void saveSaved(next);
  }, []);

  // A different shell user cannot use this connection (each call checks); start over.
  useEffect(() => {
    if (session && user !== session.connection.user) {
      void session.connection.close().catch(() => {});
      setSession(undefined);
    }
  }, [user, session]);

  /** Log the connection's user in: with a saved token if there is one, else a fresh signed proof. */
  const login = useCallback(
    async (connection: Connection, fresh = false): Promise<Session> => {
      const scope = scopeOf(connection.server.pubkey, connection.user);
      const token = fresh ? undefined : savedRef.current.tokens[scope];
      try {
        if (token) {
          setPhase('Resuming your login…');
          try {
            await connection.login(token);
            return { connection, loggedIn: true };
          } catch (e) {
            if (!(e instanceof InvalidTokenError)) throw e;
            update((s) => setToken(s, scope, undefined));
          }
        }
        setPhase('Approve the login proof in your shell…');
        const result = await connection.login();
        update((s) => setToken(s, scope, result.token));
        return { connection, loggedIn: true };
      } catch (e) {
        const message = errorText(e);
        return {
          connection,
          loggedIn: false,
          loginError: message === 'not authorized' ? 'Your account is not on this server’s allowlist.' : message,
        };
      }
    },
    [update],
  );

  const connect = useCallback(
    async (server: ServerRef, verify = true) => {
      const id = ++attempt.current;
      setError('');
      setMismatch(undefined);
      setPhase('Checking the server’s tools…');
      try {
        const connection = await openConnection(server, verify);
        if (id !== attempt.current) return void connection.close().catch(() => {});
        update((s) => rememberServer(s, server));
        const next = await login(connection);
        if (id !== attempt.current) return;
        setSession(next);
      } catch (e) {
        if (id !== attempt.current) return;
        if (e instanceof IncompatibleSchemaError) setMismatch({ server, checks: e.checks });
        else setError(errorText(e));
      } finally {
        if (id === attempt.current) setPhase('');
      }
    },
    [login, update],
  );

  const cancel = useCallback(() => {
    attempt.current++;
    setPhase('');
  }, []);

  const relogin = useCallback(
    async (fresh: boolean) => {
      if (!session) return;
      const next = await login(session.connection, fresh);
      setPhase('');
      setSession(next);
    },
    [login, session],
  );

  const disconnect = useCallback(() => {
    if (session) void session.connection.close().catch(() => {});
    setSession(undefined);
  }, [session]);

  if (missing.length) return <Unsupported />;
  if (user === undefined || !loaded)
    return (
      <div className="app">
        <div className="pane padded muted">Reading your shell account…</div>
        <StatusLine fields={['Starting']} />
      </div>
    );
  if (!user)
    return (
      <div className="app">
        <div className="pane padded">
          <Notice>Sign in to your napplet shell to open a store.</Notice>
        </div>
        <StatusLine fields={['Not signed in']} />
      </div>
    );
  if (session)
    return (
      <Inspector
        key={`${session.connection.server.pubkey}:${user}`}
        session={session}
        saved={saved}
        update={update}
        busy={phase}
        onLogin={relogin}
        onSession={setSession}
        onDisconnect={disconnect}
      />
    );
  return (
    <Connect
      user={user}
      saved={saved}
      update={update}
      phase={phase}
      error={error}
      mismatch={mismatch}
      onConnect={connect}
      onCancel={cancel}
      status={phase || error || (mismatch ? 'Schema mismatch' : `Signed in as ${shortKey(user)}`)}
    />
  );
}
