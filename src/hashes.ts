import { Database } from 'bun:sqlite';
import { Client } from '@contextvm/mcp-sdk/client/index.js';
import { InMemoryTransport } from '@contextvm/mcp-sdk/inMemory.js';
import { computeCommonSchemaHash } from '@contextvm/sdk/core';
import { createServer } from './server';
import { SqlStore } from './store';
import { Auth } from './auth';

export async function computeHashes() {
  const db = new Database(':memory:');
  const store = await SqlStore.sqlite(':memory:', 'schema');
  const server = createServer(new Auth(db, '', new Set()), store);
  const client = new Client({ name: 'schema', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(b);
    await client.connect(a);
    const { tools } = await client.listTools();
    return Object.fromEntries(tools.map(t => [t.name, computeCommonSchemaHash(t)]));
  } finally {
    await client.close();
    await server.close();
    await store.close();
    db.close();
  }
}
if (import.meta.main) console.log(JSON.stringify(await computeHashes(), null, 2));
