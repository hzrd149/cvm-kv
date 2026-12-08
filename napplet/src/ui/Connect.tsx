import { useState } from 'react';
import { PlugIcon, ServerIcon, Trash2Icon, XIcon } from 'lucide-react';
import type { SchemaCheck } from '@hzrd149/cvm-kv/napplet';
import { parseServerAddress, shortKey, type ServerRef } from '../address.js';
import { canPersist } from '../api.js';
import { forgetServer, type SavedState } from '../saved.js';
import { Button, errorText, Notice, StatusLine } from './kit';
import { SchemaTable } from './SchemaTable';

interface Props {
  user: string;
  saved: SavedState;
  update: (change: (s: SavedState) => SavedState) => void;
  phase: string;
  error: string;
  mismatch?: { server: ServerRef; checks: SchemaCheck[] };
  status: string;
  onConnect: (server: ServerRef, verify?: boolean) => void;
  onCancel: () => void;
}

const ago = (t: number) => {
  const minutes = Math.round((Date.now() - t) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
};

/** Pick a server: paste its address or choose a recent one. */
export function Connect({ user, saved, update, phase, error, mismatch, status, onConnect, onCancel }: Props) {
  const [address, setAddress] = useState('');
  const [problem, setProblem] = useState('');

  function submit() {
    try {
      const server = parseServerAddress(address);
      setProblem('');
      onConnect(server);
    } catch (e) {
      setProblem(errorText(e));
    }
  }

  return (
    <div className="app">
      <div className="pane padded connect">
        <div className="row-controls">
          <input
            className="input grow"
            value={address}
            disabled={!!phase}
            onChange={(e) => setAddress(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="Server nprofile, or npub + relay URL"
            aria-label="Server address"
            spellCheck={false}
          />
          {phase ? (
            <Button icon={XIcon} label="Cancel" onClick={onCancel} />
          ) : (
            <Button icon={PlugIcon} label="Connect" variant="primary" onClick={submit} disabled={!address.trim()} />
          )}
        </div>
        {phase && <p className="muted pulse">{phase}</p>}
        {(problem || error) && <Notice tone="error">{problem || error}</Notice>}
        {mismatch && (
          <div className="stack">
            <Notice tone="warn">
              This server’s tools do not match the cvm-kv v1 schemas, so it may not be a compatible store. You can
              inspect it anyway; calls may fail or behave differently.
            </Notice>
            <SchemaTable checks={mismatch.checks} />
            <div className="row-controls">
              <Button
                icon={PlugIcon}
                label="Connect anyway"
                variant="danger"
                wide
                onClick={() => onConnect(mismatch.server, false)}
              />
            </div>
          </div>
        )}
        {saved.servers.length > 0 && (
          <section className="stack">
            <h2 className="section-label">Recent servers</h2>
            <ul className="rows" role="list">
              {saved.servers.map((server) => (
                <li key={server.pubkey} className="row">
                  <button type="button" className="row-main" disabled={!!phase} onClick={() => onConnect(server)}>
                    <ServerIcon aria-hidden size={14} />
                    <span className="key mono">{shortKey(server.pubkey)}</span>
                    <span className="meta">
                      {server.relays.join(', ')} · {ago(server.lastUsed)}
                    </span>
                  </button>
                  <Button
                    icon={Trash2Icon}
                    label="Forget server"
                    variant="ghost"
                    iconOnly
                    onClick={() => update((s) => forgetServer(s, server.pubkey))}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="muted small">
          A cvm-kv server prints its nprofile when it starts. Your shell account must be on the server’s allowlist; the
          inspector then logs in with a proof your shell signs, and every call is end-to-end encrypted.
        </p>
        {!canPersist && (
          <p className="muted small">
            This shell has no storage, so servers and logins are forgotten when the napplet closes.
          </p>
        )}
      </div>
      <StatusLine fields={[status, !status.startsWith('Signed in') && shortKey(user)]} />
    </div>
  );
}
