/** The server rejected a saved login token. Retry login without it to request a fresh proof. */
export class InvalidTokenError extends Error {
  constructor() {
    super('invalid token');
    this.name = 'InvalidTokenError';
  }
}

/** An authenticated caller returning the tool's structured content or rejecting on error. */
export type KvCall = <T>(name: string, args: Record<string, unknown>) => Promise<T>;
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type KvEntry = { key: string; value: JsonValue };
export type KvWrite = KvEntry & (
  { ttlMs?: number; expiresAt?: never } | { expiresAt?: number; ttlMs?: never }
);
export type KvHit = { found: false } | { found: true; value: JsonValue };
export type ScanOptions = { cursor?: string; limit?: number };
export type KvPage = { entries: KvEntry[]; nextCursor: string | null };

export interface KvClient {
  setMany(entries: readonly KvWrite[]): Promise<void>;
  getMany(keys: readonly string[]): Promise<KvHit[]>;
  hasMany(keys: readonly string[]): Promise<boolean[]>;
  deleteMany(keys: readonly string[]): Promise<boolean[]>;
  clear(): Promise<void>;
  scan(options?: ScanOptions): Promise<KvPage>;
  entries(options?: ScanOptions): AsyncGenerator<KvEntry>;
}

/** Bind the six v1 tools to one namespace; each mutation is a single request. */
export function createKv(call: KvCall, namespace: string): KvClient {
  function scan({ cursor, limit }: ScanOptions = {}) {
    return call<KvPage>('scan', { namespace, cursor, limit });
  }

  return {
    async setMany(entries: readonly KvWrite[]): Promise<void> {
      await call('set_many', { namespace, entries });
    },
    async getMany(keys: readonly string[]) {
      return (await call<{ results: KvHit[] }>('get_many', { namespace, keys })).results;
    },
    async hasMany(keys: readonly string[]) {
      return (await call<{ results: boolean[] }>('has_many', { namespace, keys })).results;
    },
    async deleteMany(keys: readonly string[]) {
      return (await call<{ results: boolean[] }>('delete_many', { namespace, keys })).results;
    },
    async clear(): Promise<void> {
      await call('clear', { namespace });
    },
    scan,
    async *entries({ cursor, limit }: ScanOptions = {}): AsyncGenerator<KvEntry> {
      while (true) {
        const page = await scan({ cursor, limit });
        yield* page.entries;
        if (page.nextCursor === null) return;
        cursor = page.nextCursor;
      }
    },
  };
}
