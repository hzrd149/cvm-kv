import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronsDownIcon,
  DownloadIcon,
  EraserIcon,
  FileUpIcon,
  FolderOpenIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import { createKv, type JsonValue, type KvEntry, type KvWrite } from '@hzrd149/cvm-kv';
import { registerKeys, type Connection } from '../api.js';
import { chunks, MAX_SCAN_LIMIT, nameProblem, preview, upsertSorted } from '../values.js';
import { ClearPanel, EntryDetail, EntryEditor, ExportPanel, ImportPanel } from './EntryPanels';
import { Button, errorText, Notice } from './kit';

type Mode =
  | { kind: 'view' }
  | { kind: 'edit'; key: string }
  | { kind: 'new'; value: JsonValue }
  | { kind: 'import' }
  | { kind: 'export' }
  | { kind: 'clear' };

const PAGE_SIZES = [25, 100, 250, MAX_SCAN_LIMIT];

interface Props {
  connection: Connection;
  loggedIn: boolean;
  namespace: string;
  namespaces: string[];
  onNamespace: (namespace: string) => void;
  onAddNamespace: () => void;
  onForgetNamespace: (namespace: string) => void;
  onStatus: (status: string) => void;
}

const plural = (n: number, word: 'key' | 'entry') => `${n} ${n === 1 ? word : word === 'entry' ? 'entries' : 'keys'}`;

/**
 * One namespace through `createKv`: scan it page by page, look keys up, and
 * write, re-read, delete, import, export or clear entries.
 */
export function Entries({
  connection,
  loggedIn,
  namespace,
  namespaces,
  onNamespace,
  onAddNamespace,
  onForgetNamespace,
  onStatus,
}: Props) {
  const kv = useMemo(() => createKv(connection.call, namespace), [connection, namespace]);
  const [entries, setEntries] = useState<KvEntry[]>([]);
  /** `undefined` before the first page, `null` once the scan is complete. */
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const [limit, setLimit] = useState(100);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string>();
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<Mode>({ kind: 'view' });
  const stop = useRef(false);
  const filterInput = useRef<HTMLInputElement>(null);

  /** Run one store operation with a busy state; errors land in the list's error line. */
  const run = useCallback(
    async (label: string, task: () => Promise<string | void>) => {
      setBusy(label);
      setError('');
      onStatus(label);
      try {
        onStatus((await task()) ?? 'Done');
      } catch (e) {
        setError(errorText(e));
        onStatus('Failed');
      } finally {
        setBusy('');
      }
    },
    [onStatus],
  );

  const reload = useCallback(
    () =>
      run('Scanning…', async () => {
        const page = await kv.scan({ limit });
        setEntries(page.entries);
        setCursor(page.nextCursor);
        setChecked(new Set());
        return page.nextCursor === null
          ? plural(page.entries.length, 'entry')
          : `${page.entries.length} loaded, more on the server`;
      }),
    [run, kv, limit],
  );

  useEffect(() => {
    if (namespace && loggedIn) void reload();
    // Reload when the namespace, login or page size changes (`reload` follows them).
  }, [namespace, loggedIn, limit]);

  const loadMore = (all: boolean) =>
    run(all ? 'Loading all…' : 'Loading more…', async () => {
      stop.current = false;
      let next = cursor;
      let total = entries.length;
      while (typeof next === 'string' && !stop.current) {
        const page = await kv.scan({ cursor: next, limit });
        total += page.entries.length;
        // A scan is not a snapshot: a key written behind the cursor can repeat, so merge by key.
        setEntries((list) => page.entries.reduce(upsertSorted, list));
        next = page.nextCursor;
        setCursor(next);
        if (!all) break;
        onStatus(`Loading all… ${total}`);
      }
      return next === null ? `All ${plural(total, 'entry')} loaded` : `${total} loaded`;
    });

  const shown = useMemo(() => {
    const needle = filter.toLowerCase();
    return needle ? entries.filter((e) => e.key.toLowerCase().includes(needle)) : entries;
  }, [entries, filter]);
  const current = entries.find((e) => e.key === selected);
  const lookupKey = filter && !entries.some((e) => e.key === filter) && !nameProblem(filter) ? filter : '';

  const lookup = () =>
    run('Looking up…', async () => {
      const [hit] = await kv.getMany([lookupKey]);
      if (!hit?.found) return `No live key “${lookupKey}”`;
      setEntries((list) => upsertSorted(list, { key: lookupKey, value: hit.value }));
      select(lookupKey);
      return 'Found';
    });

  function select(key: string | undefined) {
    setSelected(key);
    setMode({ kind: 'view' });
  }

  const save = (write: KvWrite) =>
    run('Saving…', async () => {
      await kv.setMany([write]);
      setEntries((list) => upsertSorted(list, { key: write.key, value: write.value }));
      select(write.key);
      return `Saved ${write.key}`;
    });

  const reread = (key: string) =>
    run('Reading…', async () => {
      const [hit] = await kv.getMany([key]);
      if (hit?.found) {
        setEntries((list) => upsertSorted(list, { key, value: hit.value }));
        return 'Up to date';
      }
      setEntries((list) => list.filter((e) => e.key !== key));
      select(undefined);
      return `${key} no longer exists (deleted or expired)`;
    });

  const remove = (keys: string[]) =>
    run('Deleting…', async () => {
      let deleted = 0;
      for (const batch of chunks(keys)) deleted += (await kv.deleteMany(batch)).filter(Boolean).length;
      const gone = new Set(keys);
      setEntries((list) => list.filter((e) => !gone.has(e.key)));
      setChecked(new Set());
      if (selected && gone.has(selected)) select(undefined);
      const missing = keys.length - deleted;
      return `Deleted ${plural(deleted, 'key')}${missing ? `; ${missing} already gone` : ''}`;
    });

  const importEntries = (writes: KvWrite[]) =>
    run('Importing…', async () => {
      let done = 0;
      for (const batch of chunks(writes)) {
        await kv.setMany(batch);
        done += batch.length;
        setEntries((list) => batch.reduce((acc, { key, value }) => upsertSorted(acc, { key, value }), list));
        onStatus(`Importing… ${done}/${writes.length}`);
      }
      setMode({ kind: 'view' });
      return `Wrote ${plural(done, 'entry')}`;
    });

  const clear = () =>
    run('Clearing…', async () => {
      await kv.clear();
      setEntries([]);
      setCursor(null);
      setChecked(new Set());
      select(undefined);
      return `Cleared ${namespace}`;
    });

  const actions = useRef({ reload, create: () => {}, filter: () => {} });
  actions.current = {
    reload,
    create: () => setMode({ kind: 'new', value: '' }),
    filter: () => filterInput.current?.focus(),
  };
  useEffect(
    () =>
      registerKeys([
        { id: 'entries.reload', label: 'Reload entries', defaultKey: 'Alt+R', run: () => actions.current.reload() },
        { id: 'entries.new', label: 'New entry', defaultKey: 'Alt+N', run: () => actions.current.create() },
        { id: 'entries.filter', label: 'Filter keys', defaultKey: 'Alt+F', run: () => actions.current.filter() },
      ]),
    [],
  );

  const toggle = (key: string) =>
    setChecked((set) => {
      const next = new Set(set);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const allShownChecked = shown.length > 0 && shown.every((e) => checked.has(e.key));

  const sidebar = (
    <aside className="ns-side" aria-label="Namespaces">
      <h2 className="section-label">Namespaces</h2>
      <ul className="rows compact" role="listbox" aria-label="Namespaces">
        {namespaces.map((n) => (
          <li key={n} role="option" aria-selected={n === namespace} className="row">
            <button type="button" className="row-main" onClick={() => onNamespace(n)}>
              <span className="key mono">{n}</span>
            </button>
            <Button icon={XIcon} label={`Forget ${n}`} variant="ghost" iconOnly onClick={() => onForgetNamespace(n)} />
          </li>
        ))}
      </ul>
      <Button icon={FolderOpenIcon} label="Open namespace" wide variant="ghost" onClick={onAddNamespace} />
      <p className="muted small">
        The server cannot list namespaces; these are the ones opened here. Forgetting one keeps its data.
      </p>
    </aside>
  );

  if (!namespace)
    return (
      <div className="entries" data-view="list">
        {sidebar}
        <div className="pane padded">
          <Notice>
            Open a namespace to inspect it. The server cannot list namespaces, so the inspector remembers the ones you
            open.
          </Notice>
          <Button icon={FolderOpenIcon} label="Open namespace" wide variant="primary" onClick={onAddNamespace} />
        </div>
      </div>
    );

  const detailOpen = mode.kind !== 'view' || !!current;
  const back = () => select(undefined);
  let detail: React.ReactNode = <p className="muted padded">Select an entry to see its value.</p>;
  if (mode.kind === 'new')
    detail = (
      <EntryEditor
        key="new"
        initial={{ key: '', value: mode.value }}
        isNew
        busy={!!busy}
        onBack={() => setMode({ kind: 'view' })}
        onSave={save}
      />
    );
  else if (mode.kind === 'edit' && current)
    detail = (
      <EntryEditor
        key={current.key}
        initial={current}
        isNew={false}
        busy={!!busy}
        onBack={() => setMode({ kind: 'view' })}
        onSave={save}
      />
    );
  else if (mode.kind === 'import')
    detail = <ImportPanel busy={!!busy} onBack={() => setMode({ kind: 'view' })} onImport={importEntries} />;
  else if (mode.kind === 'export')
    detail = <ExportPanel entries={entries} complete={cursor === null} onBack={() => setMode({ kind: 'view' })} />;
  else if (mode.kind === 'clear')
    detail = (
      <ClearPanel namespace={namespace} busy={!!busy} onBack={() => setMode({ kind: 'view' })} onClear={clear} />
    );
  else if (current)
    detail = (
      <EntryDetail
        key={current.key}
        entry={current}
        busy={!!busy}
        onBack={back}
        onEdit={() => setMode({ kind: 'edit', key: current.key })}
        onDuplicate={() => setMode({ kind: 'new', value: current.value })}
        onReread={() => reread(current.key)}
        onDelete={() => remove([current.key])}
      />
    );

  return (
    <div className="entries" data-view={detailOpen ? 'detail' : 'list'}>
      {sidebar}
      <section className="list-pane" aria-label={`Entries in ${namespace}`}>
        <div className="list-tools">
          <span className="search">
            <SearchIcon aria-hidden size={18} />
            <input
              ref={filterInput}
              className="input"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && lookupKey && loggedIn && lookup()}
              placeholder="Filter keys"
              aria-label="Filter loaded keys"
              spellCheck={false}
            />
          </span>
          <Button icon={RefreshCwIcon} label="Reload" onClick={reload} disabled={!loggedIn || !!busy} />
          <Button
            icon={PlusIcon}
            label="New"
            variant="primary"
            onClick={() => setMode({ kind: 'new', value: '' })}
            disabled={!loggedIn}
          />
        </div>
        <div className="list-tools secondary">
          <label className="check" title="Select all shown">
            <input
              type="checkbox"
              className="checkbox"
              checked={allShownChecked}
              disabled={!shown.length}
              onChange={() => setChecked(allShownChecked ? new Set() : new Set(shown.map((e) => e.key)))}
              aria-label="Select all shown"
            />
          </label>
          {checked.size > 0 ? (
            <Button
              icon={Trash2Icon}
              label={`Delete ${checked.size}`}
              variant="danger"
              wide
              onClick={() => remove([...checked])}
              disabled={!!busy}
            />
          ) : (
            <span className="muted small grow">
              {plural(shown.length, 'key')}
              {filter && ` of ${entries.length}`}
              {cursor ? ' · more on server' : ''}
            </span>
          )}
          <span className="spacer" />
          <Button
            icon={FileUpIcon}
            label="Import"
            variant="ghost"
            onClick={() => setMode({ kind: 'import' })}
            disabled={!loggedIn}
          />
          <Button
            icon={DownloadIcon}
            label="Export"
            variant="ghost"
            onClick={() => setMode({ kind: 'export' })}
            disabled={!entries.length}
          />
          <Button
            icon={EraserIcon}
            label="Clear"
            variant="ghost"
            onClick={() => setMode({ kind: 'clear' })}
            disabled={!loggedIn}
          />
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <ul className="rows entries-list" role="listbox" aria-label="Keys" aria-busy={!!busy}>
          {shown.map((entry) => (
            <li key={entry.key} role="option" aria-selected={entry.key === selected} className="row">
              <label className="check">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={checked.has(entry.key)}
                  onChange={() => toggle(entry.key)}
                  aria-label={`Select ${entry.key}`}
                />
              </label>
              <button type="button" className="row-main" onClick={() => select(entry.key)}>
                <span className="key mono">{entry.key}</span>
                <span className="meta mono">{preview(entry.value)}</span>
              </button>
            </li>
          ))}
          {!shown.length && (
            <li className="empty muted">
              {!loggedIn
                ? 'Log in to read this namespace.'
                : busy
                  ? busy
                  : filter
                    ? 'No loaded key matches.'
                    : cursor === null
                      ? `No live keys in “${namespace}”.`
                      : ''}
            </li>
          )}
        </ul>
        {lookupKey && loggedIn && (
          <Button
            icon={SearchIcon}
            label={`Look up “${lookupKey}” on the server`}
            wide
            variant="ghost"
            onClick={lookup}
            disabled={!!busy}
          />
        )}
        <div className="list-tools pager">
          {busy.startsWith('Loading all') ? (
            <Button icon={XIcon} label="Stop" wide onClick={() => (stop.current = true)} />
          ) : (
            cursor && (
              <>
                <Button
                  icon={ChevronsDownIcon}
                  label="Load more"
                  wide
                  onClick={() => loadMore(false)}
                  disabled={!!busy}
                />
                <Button label="Load all" wide variant="ghost" onClick={() => loadMore(true)} disabled={!!busy} />
              </>
            )
          )}
          <span className="spacer" />
          <select
            className="select"
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            aria-label="Page size"
            title="Page size"
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n} / page
              </option>
            ))}
          </select>
        </div>
      </section>
      <section className="detail-pane" aria-label="Entry">
        {detail}
      </section>
    </div>
  );
}
