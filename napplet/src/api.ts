import { cvm, identity, keys, outbox, storage } from '@napplet/sdk';
import { nappletConnect, type NappletKvConnection } from '@hzrd149/cvm-kv/napplet';
import type { ServerRef } from './address.js';
import { runtimeHasDomain } from './domain-availability.js';
import { parseSaved, STORAGE_KEY, type SavedState } from './saved.js';

export type Connection = NappletKvConnection;

/** Open a connection through the shell's NAP-CVM, signing logins with NAP-OUTBOX. */
export function openConnection(server: ServerRef, verify = true): Promise<Connection> {
  return nappletConnect({ cvm, identity, outbox }, server, { verify });
}

// Remembered state lives in optional NAP-STORAGE. Failures are not fatal: the
// napplet keeps working with what it holds in memory.
export const canPersist = runtimeHasDomain('storage');

export async function loadSaved(): Promise<SavedState> {
  if (!canPersist) return parseSaved(null);
  try {
    return parseSaved(await storage.getItem(STORAGE_KEY));
  } catch {
    return parseSaved(null);
  }
}

export async function saveSaved(state: SavedState) {
  if (!canPersist) return;
  try {
    await storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Not fatal.
  }
}

export interface KeyAction {
  id: string;
  label: string;
  defaultKey?: string;
  run: () => void;
}

/** Offer actions to the shell's NAP-KEYS keymap; returns a function that releases them. */
export function registerKeys(actions: readonly KeyAction[]): () => void {
  if (!runtimeHasDomain('keys')) return () => {};
  const bindings: { close: () => void }[] = [];
  let closed = false;
  for (const { run, ...action } of actions)
    keys
      .register(action, run)
      .then((binding) => (closed ? binding.close() : bindings.push(binding)))
      .catch(() => {});
  return () => {
    closed = true;
    for (const binding of bindings) binding.close();
  };
}
