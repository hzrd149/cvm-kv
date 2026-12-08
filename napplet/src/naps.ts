/**
 * The NAP domains this napplet asks the shell for. The manifest's `requires`
 * and `optional` lists (vite.config.ts) and the unsupported-shell notice
 * (ui/App.tsx) both read these. Pure: no `@napplet/sdk` imports.
 */
export interface Nap {
  domain: string;
  name: string;
  /** What the napplet uses it for; for optional domains, also what happens without it. */
  use: string;
}

/** Without any of these the napplet cannot log in or reach a store. */
export const REQUIRED_NAPS: readonly Nap[] = [
  { domain: 'identity', name: 'NAP-IDENTITY', use: 'Reads which Nostr account you are signed in to the shell with.' },
  { domain: 'outbox', name: 'NAP-OUTBOX', use: 'Has the shell sign your login proof for the store server.' },
  { domain: 'cvm', name: 'NAP-CVM', use: 'Calls the store server over encrypted ContextVM.' },
];

/** The napplet works without these, with the stated fallback. */
export const OPTIONAL_NAPS: readonly Nap[] = [
  {
    domain: 'storage',
    name: 'NAP-STORAGE',
    use: 'Remembers servers, namespaces and login tokens. Without it, they last until the napplet closes.',
  },
  {
    domain: 'theme',
    name: 'NAP-THEME',
    use: "Follows the shell's colors. Without it, the system light or dark setting is used.",
  },
  {
    domain: 'keys',
    name: 'NAP-KEYS',
    use: 'Offers keyboard shortcuts for common actions. Without it, use the buttons.',
  },
];

export const domains = (naps: readonly Nap[]) => naps.map((nap) => nap.domain);
