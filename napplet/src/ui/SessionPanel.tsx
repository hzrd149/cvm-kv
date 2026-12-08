import { useState } from 'react';
import { KeyRoundIcon, LogInIcon, LogOutIcon, UnplugIcon } from 'lucide-react';
import { npub, serverAddress } from '../address.js';
import { canPersist } from '../api.js';
import type { Session } from './App';
import { Button, errorText, Notice } from './kit';
import { SchemaTable } from './SchemaTable';

interface Props {
  session: Session;
  hasToken: boolean;
  busy: string;
  onLogin: (fresh: boolean) => Promise<void>;
  onLoggedOut: () => void;
  onForgetToken: () => void;
  onDisconnect: () => void;
}

/** The server, the login, and the schema check, with the auth actions. */
export function SessionPanel({ session, hasToken, busy, onLogin, onLoggedOut, onForgetToken, onDisconnect }: Props) {
  const { connection, loggedIn } = session;
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const v1 = new Set(connection.schemas.map((s) => s.name));
  const extra = connection.tools.filter((t) => !v1.has(t.name));

  async function logout() {
    setWorking(true);
    setError('');
    try {
      await connection.logout();
      onLoggedOut();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="pane padded session">
      <div className="stack">
        <dl className="facts" data-select="text">
          <dt>Server</dt>
          <dd className="mono break">{npub(connection.server.pubkey)}</dd>
          <dt>Address</dt>
          <dd className="mono break">{serverAddress(connection.server)}</dd>
          <dt>Relays</dt>
          <dd className="mono break">{connection.server.relays?.join(', ')}</dd>
          <dt>Account</dt>
          <dd className="mono break">{npub(connection.user)}</dd>
          <dt>Login</dt>
          <dd>
            {loggedIn ? 'Logged in' : 'Logged out'}
            {' · '}
            {hasToken ? (canPersist ? 'token saved in shell storage' : 'token kept until closed') : 'no saved token'}
          </dd>
        </dl>
        {session.loginError && <Notice tone="error">{session.loginError}</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="row-controls wrap">
          {loggedIn ? (
            <Button
              icon={LogOutIcon}
              label="Log out"
              variant="danger"
              wide
              disabled={working || !!busy}
              onClick={logout}
            />
          ) : (
            <Button
              icon={LogInIcon}
              label={busy || 'Log in'}
              variant="primary"
              wide
              disabled={!!busy}
              onClick={() => onLogin(false)}
            />
          )}
          <Button icon={KeyRoundIcon} label="Sign a new proof" wide disabled={!!busy} onClick={() => onLogin(true)} />
          {hasToken && <Button label="Forget saved token" wide variant="ghost" onClick={onForgetToken} />}
          <Button icon={UnplugIcon} label="Disconnect" wide variant="ghost" onClick={onDisconnect} />
        </div>
        <p className="muted small">
          Log out revokes the token and every session bound through it on the server. Disconnect keeps the login for
          next time.
        </p>
      </div>
      <div className="stack">
        <h2 className="section-label">Tool schemas (cvm-kv v1)</h2>
        <SchemaTable checks={connection.schemas} />
        {extra.length > 0 && (
          <>
            <h2 className="section-label">Other tools on this server</h2>
            <ul className="plain mono">
              {extra.map((t) => (
                <li key={t.name}>{t.name}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
