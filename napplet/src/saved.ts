import type { ServerRef } from './address.js';

/**
 * What the napplet remembers between loads, in optional NAP-STORAGE: servers
 * used, the namespaces opened on each (the server cannot list them), and
 * login tokens so a returning user is not asked to sign again. Namespaces and
 * tokens are per server and shell user.
 */
export interface SavedServer extends ServerRef {
  lastUsed: number;
}
export interface SavedState {
  servers: SavedServer[];
  namespaces: Record<string, string[]>;
  tokens: Record<string, string>;
}

export const STORAGE_KEY = 'inspector:v1';
const MAX_SERVERS = 20;
export const EMPTY: SavedState = { servers: [], namespaces: {}, tokens: {} };

export const scopeOf = (server: string, user: string) => `${server}:${user}`;

const isHex = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string');
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Read stored state, dropping anything malformed rather than failing. */
export function parseSaved(raw: string | null): SavedState {
  let data: unknown;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    return EMPTY;
  }
  if (!isRecord(data)) return EMPTY;
  const servers = Array.isArray(data.servers)
    ? data.servers
        .filter(
          (s): s is SavedServer =>
            isRecord(s) && isHex(s.pubkey) && isStrings(s.relays) && typeof s.lastUsed === 'number',
        )
        .map(({ pubkey, relays, lastUsed }) => ({ pubkey, relays, lastUsed }))
    : [];
  const namespaces: Record<string, string[]> = {};
  if (isRecord(data.namespaces))
    for (const [scope, list] of Object.entries(data.namespaces)) if (isStrings(list)) namespaces[scope] = list;
  const tokens: Record<string, string> = {};
  if (isRecord(data.tokens))
    for (const [scope, token] of Object.entries(data.tokens)) if (isHex(token)) tokens[scope] = token;
  return { servers, namespaces, tokens };
}

export function rememberServer(state: SavedState, server: ServerRef, now = Date.now()): SavedState {
  const servers = [
    { pubkey: server.pubkey, relays: server.relays, lastUsed: now },
    ...state.servers.filter((s) => s.pubkey !== server.pubkey),
  ];
  return { ...state, servers: servers.slice(0, MAX_SERVERS) };
}

/** Forget a server with its namespaces and tokens for every user. */
export function forgetServer(state: SavedState, pubkey: string): SavedState {
  const mine = (scope: string) => scope.startsWith(`${pubkey}:`);
  return {
    servers: state.servers.filter((s) => s.pubkey !== pubkey),
    namespaces: Object.fromEntries(Object.entries(state.namespaces).filter(([scope]) => !mine(scope))),
    tokens: Object.fromEntries(Object.entries(state.tokens).filter(([scope]) => !mine(scope))),
  };
}

export function addNamespace(state: SavedState, scope: string, namespace: string): SavedState {
  const list = state.namespaces[scope] ?? [];
  if (list.includes(namespace)) return state;
  return { ...state, namespaces: { ...state.namespaces, [scope]: [...list, namespace].sort() } };
}

export function removeNamespace(state: SavedState, scope: string, namespace: string): SavedState {
  const list = (state.namespaces[scope] ?? []).filter((n) => n !== namespace);
  return { ...state, namespaces: { ...state.namespaces, [scope]: list } };
}

export function setToken(state: SavedState, scope: string, token: string | undefined): SavedState {
  const tokens = { ...state.tokens };
  if (token) tokens[scope] = token;
  else delete tokens[scope];
  return { ...state, tokens };
}
