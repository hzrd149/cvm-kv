import type { JsonValue, KvEntry, KvWrite } from '@hzrd149/cvm-kv';

/** Server limits from the v1 wire spec. */
export const MAX_BATCH = 128;
export const MAX_VALUE_BYTES = 32 * 1024;
export const MAX_SCAN_LIMIT = 500;

const encoder = new TextEncoder();
export const utf8Bytes = (text: string) => encoder.encode(text).length;

/** Why a key or namespace would be rejected, or null when it is valid. */
export function nameProblem(name: string): string | null {
  if (!name.length) return 'Must not be empty';
  if (name.length > 255) return 'At most 255 characters';
  if (!name.isWellFormed()) return 'Contains a broken Unicode character';
  if (name.includes('\0')) return 'Must not contain NUL';
  return null;
}

export type ValueKind = 'null' | 'boolean' | 'number' | 'string' | 'array' | 'object';

export function kindOf(value: JsonValue): ValueKind {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value as ValueKind;
}

/** Encoded size, as the server counts it against the 32 KiB value limit. */
export const valueBytes = (value: JsonValue) => utf8Bytes(JSON.stringify(value));

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KiB`;
}

/** One line for the entry list. */
export function preview(value: JsonValue, max = 120): string {
  let text: string;
  if (Array.isArray(value)) text = `[${value.length}] ${JSON.stringify(value)}`;
  else if (value !== null && typeof value === 'object')
    text = `{${Object.keys(value).length}} ${JSON.stringify(value)}`;
  else text = JSON.stringify(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export const pretty = (value: unknown) => JSON.stringify(value, null, 2);

/** Parse an editor's text as a JSON value, with the server's size limit. */
export function parseValue(text: string): { value: JsonValue } | { error: string } {
  let value: JsonValue;
  try {
    value = JSON.parse(text) as JsonValue;
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Not valid JSON' };
  }
  const bytes = valueBytes(value);
  if (bytes > MAX_VALUE_BYTES) return { error: `${formatBytes(bytes)} is over the 32 KiB value limit` };
  return { value };
}

/** Order keys as `scan` returns them: by UTF-8 bytes. */
export function compareKeys(a: string, b: string): number {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return x.length - y.length;
}

/** Insert or replace `entry` in a key-ordered list. */
export function upsertSorted(list: readonly KvEntry[], entry: KvEntry): KvEntry[] {
  const next = list.filter((e) => e.key !== entry.key);
  const at = next.findIndex((e) => compareKeys(e.key, entry.key) > 0);
  next.splice(at === -1 ? next.length : at, 0, entry);
  return next;
}

/** How a write expires: never, after a duration, or at a moment. */
export type Expiry = { mode: 'none' } | { mode: 'ttl'; seconds: number } | { mode: 'at'; at: number };

export function expiryFields(expiry: Expiry): Pick<KvWrite, 'ttlMs' | 'expiresAt'> | { error: string } {
  if (expiry.mode === 'none') return {};
  if (expiry.mode === 'ttl') {
    if (!Number.isFinite(expiry.seconds) || expiry.seconds <= 0)
      return { error: 'Expiry must be a positive number of seconds' };
    return { ttlMs: Math.round(expiry.seconds * 1000) };
  }
  if (!Number.isFinite(expiry.at)) return { error: 'Choose an expiry date and time' };
  if (expiry.at <= Date.now()) return { error: 'The expiry time has already passed' };
  return { expiresAt: expiry.at };
}

/**
 * Entries to import: a JSON object of key → value, or an array of
 * `{key, value, ttlMs?, expiresAt?}` such as an export produces.
 */
export function parseImport(text: string): { entries: KvWrite[] } | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Not valid JSON' };
  }
  let entries: KvWrite[];
  if (Array.isArray(data)) {
    entries = [];
    for (const [i, item] of data.entries()) {
      if (typeof item !== 'object' || item === null || typeof item.key !== 'string' || !('value' in item))
        return { error: `Item ${i + 1} is not {key, value}` };
      const { key, value, ttlMs, expiresAt } = item as KvWrite;
      if (ttlMs !== undefined && expiresAt !== undefined) return { error: `${key}: give ttlMs or expiresAt, not both` };
      entries.push({
        key,
        value,
        ...(ttlMs !== undefined ? { ttlMs } : {}),
        ...(expiresAt !== undefined ? { expiresAt } : {}),
      } as KvWrite);
    }
  } else if (data !== null && typeof data === 'object') {
    entries = Object.entries(data as Record<string, JsonValue>).map(([key, value]) => ({ key, value }));
  } else return { error: 'Expected an object of key → value, or an array of {key, value}' };
  if (!entries.length) return { error: 'Nothing to import' };
  const seen = new Set<string>();
  for (const { key, value } of entries) {
    const problem = nameProblem(key);
    if (problem) return { error: `Key “${key.slice(0, 40)}”: ${problem}` };
    if (seen.has(key)) return { error: `Key “${key.slice(0, 40)}” appears twice` };
    seen.add(key);
    if (valueBytes(value) > MAX_VALUE_BYTES) return { error: `Key “${key.slice(0, 40)}”: value is over 32 KiB` };
  }
  return { entries };
}

export function chunks<T>(items: readonly T[], size = MAX_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
