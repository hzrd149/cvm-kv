import { Hookified } from 'hookified';
import { keyvStorageCapability, type KeyvStorageAdapter, type KeyvStorageEntry, type KeyvStorageGetResult } from 'keyv';

type Call = <T>(name: string, args: Record<string, unknown>) => Promise<T>;
type Hit<T> = { found: false } | { found: true; value: T };

/** Supply as `new Keyv({ store: new CvmKeyv(connection.call), namespace })`. */
export class CvmKeyv extends Hookified implements KeyvStorageAdapter {
  namespace?: string;
  get capabilities() { return keyvStorageCapability(this); }
  constructor(private call: Call) { super(); }
  private request<T>(tool: string, args: Record<string, unknown>) {
    return this.call<T>(tool, { namespace: this.namespace ?? 'default', ...args });
  }
  async getMany<T>(keys: string[]) {
    if (!keys.length) return [];
    const { results } = await this.request<{ results: Hit<KeyvStorageGetResult<T>>[] }>('get_many', { keys });
    return results.map(hit => hit.found ? hit.value : undefined);
  }
  async get<T>(key: string) { return (await this.getMany<T>([key]))[0]; }
  async setMany<T>(values: KeyvStorageEntry<T>[]) {
    if (!values.length) return [];
    const entries = values.map(({ key, value, expires }) => ({
      key, value, ...(expires === undefined ? {} : { expiresAt: expires }),
    }));
    await this.request('set_many', { entries });
    return entries.map(() => true);
  }
  async set(key: string, value: unknown, expires?: number) {
    await this.setMany([{ key, value, expires }]);
    return true;
  }
  private async flags(tool: string, keys: string[]) {
    if (!keys.length) return [];
    return (await this.request<{ results: boolean[] }>(tool, { keys })).results;
  }
  async hasMany(keys: string[]) { return this.flags('has_many', keys); }
  async deleteMany(keys: string[]) { return this.flags('delete_many', keys); }
  async has(key: string) { return (await this.hasMany([key]))[0]!; }
  async delete(key: string) { return (await this.deleteMany([key]))[0]!; }
  async clear() { await this.request('clear', {}); }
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
