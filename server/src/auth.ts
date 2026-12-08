import { Database } from 'bun:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { verifyEvent, type Event } from 'nostr-tools/pure';

export const PROOF_KIND = 21316;
const DAY = 86_400_000;
const random = () => randomBytes(32).toString('hex');

/** Operator-owned auth state stays separate from application namespaces. */
export class Auth {
  constructor(readonly db: Database, private server: string, private allowed: ReadonlySet<string>, private now = Date.now) {
    db.exec(`PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS challenges(nonce TEXT PRIMARY KEY, session TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS tokens(hash TEXT PRIMARY KEY, user TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions(session TEXT PRIMARY KEY, hash TEXT NOT NULL REFERENCES tokens(hash) ON DELETE CASCADE);`);
  }

  challenge(session: string) {
    const now = this.now();
    this.db.query('DELETE FROM challenges WHERE expires <= ?').run(now);
    const challenge = random();
    this.db.query('INSERT INTO challenges VALUES (?, ?, ?)').run(challenge, session, now + 300_000);
    return { session, server: this.server, kind: PROOF_KIND, challenge };
  }

  login(session: string, args: { pubkey: string; proof?: Event; token?: string }) {
    const user = args.pubkey.toLowerCase();
    this.checkAllowed(user);
    const now = this.now();
    const token = args.token ?? random();
    const hash = createHash('sha256').update(token).digest('hex');
    return this.db.transaction(() => {
      this.db.query('DELETE FROM tokens WHERE expires <= ?').run(now);
      if (args.token !== undefined) {
        if (!this.db.query('SELECT 1 FROM tokens WHERE hash=? AND user=?').get(hash, user)) throw Error('invalid token');
      } else if (args.proof) {
        const proof = args.proof;
        const tag = (key: string) => proof.tags.find(t => t[0] === key)?.[1];
        if (proof.kind !== PROOF_KIND || proof.pubkey !== user || tag('p') !== this.server ||
          tag('session') !== session || Math.abs(proof.created_at - now / 1000) > 600 ||
          !verifyEvent(proof) || !this.db.query('DELETE FROM challenges WHERE nonce=? AND session=? AND expires>?')
            .run(tag('challenge') ?? '', session, now).changes) throw Error('invalid login proof');
      } else if (session !== user) throw Error('login proof required');
      this.db.query(`INSERT INTO tokens VALUES (?,?,?) ON CONFLICT(hash) DO UPDATE SET expires=excluded.expires`)
        .run(hash, user, now + 30 * DAY);
      this.db.query('INSERT OR REPLACE INTO sessions VALUES (?,?)').run(session, hash);
      return { pubkey: user, token };
    }).immediate();
  }

  logout(session: string) {
    this.db.query('DELETE FROM tokens WHERE hash=(SELECT hash FROM sessions WHERE session=?)').run(session);
    return {};
  }

  user(session: string) {
    const row = this.db.query<{ user: string }, [string, number]>(
      'SELECT user FROM sessions JOIN tokens USING(hash) WHERE session=? AND expires>?'
    ).get(session, this.now());
    if (!row) throw Error('login required');
    this.checkAllowed(row.user);
    return row.user;
  }

  private checkAllowed(user: string) {
    if (!this.allowed.has(user)) throw Error('not authorized');
  }
}
