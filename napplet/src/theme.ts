import { themeGet, themeOnChanged, type Theme } from '@napplet/sdk';

const HEX = /^#([0-9a-f]{6})$/i;

/** WCAG relative luminance of a `#rrggbb` color. */
function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/**
 * The shell's colors as the napplet's three base tokens (styles.css derives
 * every other color from them), or null when the payload is unusable.
 */
export function themeTokens(
  theme: Theme | undefined,
): { bg: string; fg: string; primary: string; dark: boolean } | null {
  const { background, text, primary } = theme?.colors ?? {};
  if (typeof background !== 'string' || !HEX.test(background) || typeof text !== 'string' || !HEX.test(text))
    return null;
  return {
    bg: background,
    fg: text,
    primary: typeof primary === 'string' && HEX.test(primary) ? primary : text,
    dark: luminance(background) < luminance(text),
  };
}

/** Paint the shell theme over the whole surface; without one, styles.css follows the system setting. */
export function installTheme(useShell: boolean): () => void {
  if (!useShell) return () => {};
  const root = document.documentElement;
  const apply = (theme: Theme) => {
    const tokens = themeTokens(theme);
    if (!tokens) return;
    root.style.setProperty('--bg', tokens.bg);
    root.style.setProperty('--fg', tokens.fg);
    root.style.setProperty('--primary', tokens.primary);
    root.style.colorScheme = tokens.dark ? 'dark' : 'light';
    root.dataset.theme = tokens.dark ? 'dark' : 'light';
  };
  themeGet()
    .then(apply)
    .catch(() => {});
  try {
    const sub = themeOnChanged(apply);
    return () => sub.close();
  } catch {
    return () => {};
  }
}
