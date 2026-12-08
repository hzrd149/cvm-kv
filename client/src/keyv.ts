import { Hookified } from 'hookified';
import { keyvStorageCapability, type KeyvStorageAdapter, type KeyvStorageEntry, type KeyvStorageGetResult } from 'keyv';

import type { KvCall } from './index.ts';
type Hit<T> = { found: false } | { found: true; value: T };

/** Supply as `new Keyv({ store: new CvmKeyv(connection.call), namespace })`. */
export class CvmKeyv extends Hookified implements KeyvStorageAdapter {
  namespace?: string;
  get capabilities(): ReturnType<typeof keyvStorageCapability> { return keyvStorageCapability(this); }
  constructor(private call: KvCall) { super(); }
  private request<T>(tool: string, args: Record<string, unknown>) {
    return this.call<T>(tool, { namespace: this.namespace ?? 'default', ...args });
  }
  async getMany<T>(keys: string[]): Promise<KeyvStorageGetResult<T>[]> {
    if (!keys.length) return [];
    const { results } = await this.request<{ results: Hit<KeyvStorageGetResult<T>>[] }>('get_many', { keys });
    return results.map(hit => hit.found ? hit.value : undefined);
  }
  async get<T>(key: string): Promise<KeyvStorageGetResult<T>> { return (await this.getMany<T>([key]))[0]; }
  async setMany<T>(values: KeyvStorageEntry<T>[]): Promise<boolean[]> {
    if (!values.length) return [];
    const entries = values.map(({ key, value, expires }) => ({
      key, value, ...(expires === undefined ? {} : { expiresAt: expires }),
    }));
    await this.request('set_many', { entries });
    return entries.map(() => true);
  }
  async set(key: string, value: unknown, expires?: number): Promise<boolean> {
    await this.setMany([{ key, value, expires }]);
    return true;
  }
  private async flags(tool: string, keys: string[]) {
    if (!keys.length) return [];
    return (await this.request<{ results: boolean[] }>(tool, { keys })).results;
  }
  async hasMany(keys: string[]): Promise<boolean[]> { return this.flags('has_many', keys); }
  async deleteMany(keys: string[]): Promise<boolean[]> { return this.flags('delete_many', keys); }
  async has(key: string): Promise<boolean> { return (await this.hasMany([key]))[0]!; }
  async delete(key: string): Promise<boolean> { return (await this.deleteMany([key]))[0]!; }
  async clear(): Promise<void> { await this.request('clear', {}); }
  async *iterator<T>(): AsyncGenerator<Array<string | Awaited<T> | undefined>, void> {
    let cursor: string | null = null;
    do {
      const page: { entries: { key: string; value: Awaited<T> }[]; nextCursor: string | null } =
        await this.request('scan', cursor ? { cursor } : {});
      for (const { key, value } of page.entries) yield [key, value];
      cursor = page.nextCursor;
    } while (cursor !== null);
  }
}
