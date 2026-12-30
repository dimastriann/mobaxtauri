export interface TerminalLinkModifiers {
  button: number;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Ctrl/Cmd+left-click opens links without hijacking plain selection clicks. */
export const isTerminalLinkModifierClick = (event: TerminalLinkModifiers): boolean =>
  event.button === 0 && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;

/**
 * Return the trimmed target only for HTTP(S) URLs that include a host and no
 * embedded credentials. The Rust opener repeats this policy before opening.
 */
export const httpTerminalLinkTarget = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    if (parsed.username || parsed.password) return null;
    return trimmed;
  } catch {
    return null;
  }
};
