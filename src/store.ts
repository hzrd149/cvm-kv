import KeyvSqlite from '@keyv/sqlite';
import { SQL } from 'bun';
import { createHmac, timingSafeEqual } from 'node:crypto';

export type Entry = { key: string; value: unknown; ttlMs?: number; expiresAt?: number };
export const MAX_BATCH = 128;
export const MAX_BYTES = 256 * 1024;
const MAX_VALUE = 32 * 1024;
const live = '(expires IS NULL OR expires > ?)';

/** Each mutation is one statement, including the upsert for the entire batch. */
type Parameter = string | number | null;
type Query = (sql: string, ...params: Parameter[]) => Promise<unknown[]>;

export class SqlStore {
  private sweep: Timer;
  private constructor(private query: Query, private disconnect: () => Promise<void>, private cursorSecret: string, private now: () => number) {
    this.sweep = setInterval(() => {
      const now = this.now();
      void this.query(`DELETE FROM cvm_kv_entries WHERE expires <= ? AND (namespace,key) IN
        (SELECT namespace,key FROM cvm_kv_entries WHERE expires <= ? ORDER BY expires LIMIT 1000)`, now, now)
        .catch(() => console.error('Expired-entry cleanup failed'));
    }, 60_000).unref();
  }

  static async sqlite(filename: string, secret: string, now = Date.now) {
    const adapter = new KeyvSqlite({ uri: `sqlite://${filename}`, driver: 'bun:sqlite', table: 'cvm_kv_entries',
      wal: filename !== ':memory:', busyTimeout: 5000 });
    await adapter.ready;
    await adapter.query('CREATE INDEX IF NOT EXISTS entries_scan ON cvm_kv_entries(namespace,key)');
    return new SqlStore(adapter.query.bind(adapter), () => adapter.disconnect(), secret, now);
  }

  static async postgres(url: string, secret: string, now = Date.now) {
    const db = new SQL(url);
    try {
      await db`CREATE TABLE IF NOT EXISTS cvm_kv_entries (
        namespace text COLLATE "C" NOT NULL, key text COLLATE "C" NOT NULL, value text NOT NULL,
        expires bigint, PRIMARY KEY(namespace,key))`;
      await db`CREATE INDEX IF NOT EXISTS cvm_kv_entries_expiry ON cvm_kv_entries(expires) WHERE expires IS NOT NULL`;
      const query: Query = (sql, ...params) => {
        // SQL templates are internal constants; key/value bytes are always bound separately.
        let index = 0;
        return db.unsafe(sql.replaceAll('?', () => `$${++index}`), params);
      };
      return new SqlStore(query, () => db.close(), secret, now);
    } catch (error) { await db.close(); throw error; }
  }

  close() {
    clearInterval(this.sweep);
    return this.disconnect();
  }

  async setMany(scope: string, entries: Entry[]) {
    if (new Set(entries.map(e => e.key)).size !== entries.length) throw Error('duplicate write key');
    const now = this.now();
    const params = entries.flatMap(({ key, value, ttlMs, expiresAt }) => {
      const encoded = JSON.stringify(value);
      if (Buffer.byteLength(encoded) > MAX_VALUE) throw Error('value too large');
      if (ttlMs !== undefined && expiresAt !== undefined) throw Error('supply ttlMs or expiresAt, not both');
      const expires = expiresAt ?? (ttlMs ? now + ttlMs : null);
      if (expires !== null && !Number.isSafeInteger(expires)) throw Error('expiry out of range');
      return [scope, key, encoded, expires];
    });
    await this.query(`INSERT INTO cvm_kv_entries(namespace,key,value,expires) VALUES ${entries.map(() => '(?,?,?,?)')}
      ON CONFLICT(key,namespace) DO UPDATE SET value=excluded.value, expires=excluded.expires`, ...params);
    return {};
  }

  async getMany(scope: string, keys: string[]) {
    const rows = await this.match('SELECT key,value FROM', scope, keys) as { key: string; value: string }[];
    const values = new Map(rows.map(row => [row.key, JSON.parse(row.value)]));
    return { results: keys.map(key => values.has(key) ? { found: true, value: values.get(key) } : { found: false }) };
  }

  async hasMany(scope: string, keys: string[]) {
    const rows = await this.match('SELECT key FROM', scope, keys);
    const found = new Set(rows.map(row => row.key));
    return { results: keys.map(key => found.has(key)) };
  }

  async deleteMany(scope: string, keys: string[]) {
    const rows = await this.match('DELETE FROM', scope, keys, 'RETURNING key');
    const deleted = new Set(rows.map(row => row.key));
    return { results: keys.map(key => deleted.delete(key)) };
  }

  private async match(operation: string, scope: string, keys: string[], returning = '') {
    return await this.query(`${operation} cvm_kv_entries WHERE namespace=? AND ${live}
      AND key IN (${keys.map(() => '?')}) ${returning}`, scope, this.now(), ...keys) as { key: string }[];
  }

  async clear(scope: string) {
    await this.query('DELETE FROM cvm_kv_entries WHERE namespace=?', scope);
    return {};
  }

  private cursor(scope: string, key: string) {
    const encoded = Buffer.from(key).toString('base64url');
    const mac = createHmac('sha256', this.cursorSecret).update(JSON.stringify(['scan-v1', scope, encoded])).digest('base64url');
    return `1.${encoded}.${mac}`;
  }

  async scan(scope: string, limit: number, cursor?: string) {
    let after = '';
    if (cursor !== undefined) {
      after = Buffer.from(cursor.split('.')[1] ?? '', 'base64url').toString();
      const expected = Buffer.from(this.cursor(scope, after));
      const actual = Buffer.from(cursor);
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw Error('invalid cursor');
    }
    const rows = await this.query(`SELECT key,value FROM cvm_kv_entries WHERE namespace=? AND key>? AND ${live}
      ORDER BY key LIMIT ?`, scope, after, this.now(), limit + 1) as { key: string; value: string }[];
    const entries = [];
    let bytes = 0;
    for (const row of rows) {
      bytes += Buffer.byteLength(JSON.stringify(row.key)) + Buffer.byteLength(row.value) + 20;
      if (entries.length === limit || bytes > MAX_BYTES - 4096) break;
      entries.push({ key: row.key, value: JSON.parse(row.value) });
    }
    return { entries, nextCursor: entries.length < rows.length ? this.cursor(scope, entries.at(-1)!.key) : null };
  }
}

export type KvStore = Pick<SqlStore, 'getMany' | 'setMany' | 'hasMany' | 'deleteMany' | 'clear' | 'scan'>;
