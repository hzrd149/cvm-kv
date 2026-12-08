import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { Auth } from '../src/auth';

test('challenge is single-use; authorization follows the user; logout revokes resumed sessions', () => {
  const db = new Database(':memory:');
  try {
    const secret = generateSecretKey();
    const user = getPublicKey(secret);
    const allowed = new Set([user]);
    let now = Date.now();
    const auth = new Auth(db, 'server', allowed, () => now);
    const challenge = auth.challenge('session');
    const proof = finalizeEvent({ kind: challenge.kind, created_at: Math.floor(now / 1000), content: '',
      tags: [['session', 'session'], ['p', 'server'], ['challenge', challenge.challenge]] }, secret);
    expect(() => auth.login('wrong', { pubkey: user, proof })).toThrow();
    const { token } = auth.login('session', { pubkey: user, proof });
    expect(() => auth.login('session', { pubkey: user, proof })).toThrow();
    auth.login('second', { pubkey: user, token });
    expect(auth.user('second')).toBe(user);
    allowed.clear();
    expect(() => auth.user('session')).toThrow('not authorized');
    allowed.add(user);
    auth.logout('second');
    expect(() => auth.user('session')).toThrow();
    expect(() => auth.login('third', { pubkey: user, token })).toThrow();
    auth.login(user, { pubkey: user });
    now += 30 * 86_400_000;
    expect(() => auth.user(user)).toThrow();
  } finally { db.close(); }
});
