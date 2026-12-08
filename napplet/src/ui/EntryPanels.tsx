import { useMemo, useRef, useState } from 'react';
import {
  ArrowLeftIcon,
  BrushIcon,
  CopyPlusIcon,
  PencilIcon,
  RefreshCwIcon,
  SaveIcon,
  Trash2Icon,
  UploadIcon,
  XIcon,
} from 'lucide-react';
import type { JsonValue, KvEntry, KvWrite } from '@hzrd149/cvm-kv';
import {
  expiryFields,
  formatBytes,
  kindOf,
  MAX_BATCH,
  nameProblem,
  parseImport,
  parseValue,
  pretty,
  valueBytes,
  type Expiry,
} from '../values.js';
import { Button, Notice } from './kit';

function PanelHead({ title, onBack, children }: { title: string; onBack: () => void; children?: React.ReactNode }) {
  return (
    <div className="panel-head">
      <Button icon={ArrowLeftIcon} label="Back to list" variant="ghost" className="back" onClick={onBack} />
      <span className="panel-title mono" data-select="text" title={title}>
        {title}
      </span>
      <div className="panel-actions">{children}</div>
    </div>
  );
}

export function EntryDetail({
  entry,
  busy,
  onBack,
  onEdit,
  onDuplicate,
  onReread,
  onDelete,
}: {
  entry: KvEntry;
  busy: boolean;
  onBack: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onReread: () => void;
  onDelete: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const text = useMemo(() => pretty(entry.value), [entry.value]);
  return (
    <div className="panel">
      <PanelHead title={entry.key} onBack={onBack}>
        <Button icon={PencilIcon} label="Edit" onClick={onEdit} disabled={busy} />
        <Button icon={CopyPlusIcon} label="Duplicate" onClick={onDuplicate} disabled={busy} />
        <Button icon={RefreshCwIcon} label="Re-read" onClick={onReread} disabled={busy} />
        {confirming ? (
          <>
            <Button icon={Trash2Icon} label="Confirm delete" variant="danger" wide onClick={onDelete} disabled={busy} />
            <Button icon={XIcon} label="Keep" onClick={() => setConfirming(false)} />
          </>
        ) : (
          <Button
            icon={Trash2Icon}
            label="Delete"
            variant="danger"
            onClick={() => setConfirming(true)}
            disabled={busy}
          />
        )}
      </PanelHead>
      <p className="meta-line">
        <span className="badge">{kindOf(entry.value)}</span> {formatBytes(valueBytes(entry.value))}
      </p>
      <pre className="code value" data-select="text">
        {text}
      </pre>
    </div>
  );
}

function toLocalInput(ms: number) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

/** Write one entry: a new key, or a new value (and expiry) for an existing one. */
export function EntryEditor({
  initial,
  isNew,
  busy,
  onBack,
  onSave,
}: {
  initial: { key: string; value: JsonValue };
  isNew: boolean;
  busy: boolean;
  onBack: () => void;
  onSave: (write: KvWrite) => void;
}) {
  const [key, setKey] = useState(initial.key);
  const [text, setText] = useState(() => pretty(initial.value));
  const [mode, setMode] = useState<Expiry['mode']>('none');
  const [seconds, setSeconds] = useState('3600');
  const [at, setAt] = useState(() => toLocalInput(Date.now() + 86_400_000));
  const keyProblem = isNew ? nameProblem(key) : null;
  const parsed = parseValue(text);
  const expiry: Expiry =
    mode === 'none'
      ? { mode }
      : mode === 'ttl'
        ? { mode, seconds: Number(seconds) }
        : { mode, at: new Date(at).getTime() };
  const fields = expiryFields(expiry);
  const problem =
    (key && keyProblem) || ('error' in parsed ? parsed.error : null) || ('error' in fields ? fields.error : null);

  function save() {
    if (problem || !key || 'error' in parsed || 'error' in fields) return;
    onSave({ key, value: parsed.value, ...fields } as KvWrite);
  }

  return (
    <div className="panel">
      <PanelHead title={isNew ? 'New entry' : key} onBack={onBack}>
        <Button
          icon={BrushIcon}
          label="Format"
          disabled={'error' in parsed}
          onClick={() => 'value' in parsed && setText(pretty(parsed.value))}
        />
        <Button
          icon={SaveIcon}
          label="Save"
          variant="primary"
          wide
          disabled={busy || !key || !!problem}
          onClick={save}
        />
      </PanelHead>
      <div className="fields">
        {isNew && (
          <label>
            Key
            <input
              className="input mono"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              aria-invalid={!!keyProblem && !!key}
              spellCheck={false}
              autoFocus
            />
          </label>
        )}
        <label>
          Expiry
          <span className="row-controls">
            <select className="select" value={mode} onChange={(e) => setMode(e.target.value as Expiry['mode'])}>
              <option value="none">Persistent</option>
              <option value="ttl">Expires after…</option>
              <option value="at">Expires at…</option>
            </select>
            {mode === 'ttl' && (
              <>
                <input
                  className="input num"
                  type="number"
                  min="1"
                  value={seconds}
                  onChange={(e) => setSeconds(e.target.value)}
                  aria-label="Seconds"
                />
                <span className="muted">s</span>
              </>
            )}
            {mode === 'at' && (
              <input
                className="input"
                type="datetime-local"
                value={at}
                onChange={(e) => setAt(e.target.value)}
                aria-label="Expiry time"
              />
            )}
          </span>
        </label>
      </div>
      {!isNew && mode === 'none' && (
        <p className="muted small">Saving without an expiry makes the key persistent, even if it had one.</p>
      )}
      <textarea
        className="code editor"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save();
        }}
        spellCheck={false}
        aria-label="Value (JSON)"
        aria-invalid={'error' in parsed}
      />
      <p className={problem ? 'error-text' : 'muted small'}>
        {problem ?? `Valid JSON · ${'value' in parsed ? formatBytes(valueBytes(parsed.value)) : ''} · Ctrl+Enter saves`}
      </p>
    </div>
  );
}

/** Write many entries from pasted JSON, in batches of the server's maximum. */
export function ImportPanel({
  busy,
  onBack,
  onImport,
}: {
  busy: boolean;
  onBack: () => void;
  onImport: (entries: KvWrite[]) => void;
}) {
  const [text, setText] = useState('');
  const parsed = text.trim() ? parseImport(text) : null;
  return (
    <div className="panel">
      <PanelHead title="Import entries" onBack={onBack}>
        <Button
          icon={UploadIcon}
          label={parsed && 'entries' in parsed ? `Write ${parsed.entries.length}` : 'Write'}
          variant="primary"
          wide
          disabled={busy || !parsed || 'error' in parsed}
          onClick={() => parsed && 'entries' in parsed && onImport(parsed.entries)}
        />
      </PanelHead>
      <p className="muted small">
        Paste an object of key → value, or an array of {'{key, value, ttlMs?, expiresAt?}'} as Export produces. Existing
        keys are overwritten. Each batch of {MAX_BATCH} is atomic; a larger import is not.
      </p>
      <textarea
        className="code editor"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'{ "theme": "dark", "count": 3 }'}
        spellCheck={false}
        aria-label="Entries to import (JSON)"
        autoFocus
      />
      {parsed && 'error' in parsed && <p className="error-text">{parsed.error}</p>}
    </div>
  );
}

export function ExportPanel({
  entries,
  complete,
  onBack,
}: {
  entries: KvEntry[];
  complete: boolean;
  onBack: () => void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const text = useMemo(() => pretty(entries.map(({ key, value }) => ({ key, value }))), [entries]);
  return (
    <div className="panel">
      <PanelHead title={`Export ${entries.length} entries`} onBack={onBack}>
        <Button label="Select all" wide onClick={() => area.current?.select()} />
      </PanelHead>
      {!complete && (
        <Notice tone="warn">Only the loaded entries are here. Load all to export the whole namespace.</Notice>
      )}
      <textarea ref={area} className="code editor" readOnly value={text} aria-label="Exported entries (JSON)" />
    </div>
  );
}

/** Clear the namespace after the user types its name. */
export function ClearPanel({
  namespace,
  busy,
  onBack,
  onClear,
}: {
  namespace: string;
  busy: boolean;
  onBack: () => void;
  onClear: () => void;
}) {
  const [typed, setTyped] = useState('');
  return (
    <div className="panel">
      <PanelHead title={`Clear ${namespace}`} onBack={onBack} />
      <Notice tone="warn">
        This deletes every key in “{namespace}” on the server. It cannot be undone. Type the namespace name to confirm.
      </Notice>
      <div className="row-controls">
        <input
          className="input grow mono"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          aria-label="Namespace name"
          spellCheck={false}
          autoFocus
        />
        <Button
          icon={Trash2Icon}
          label="Clear namespace"
          variant="danger"
          wide
          disabled={busy || typed !== namespace}
          onClick={onClear}
        />
      </div>
    </div>
  );
}
