import type { ISearchOptions } from '@xterm/addon-search';

export const TERMINAL_SEARCH_OPTIONS: ISearchOptions = {
  decorations: {
    matchBackground: '#475569',
    matchOverviewRuler: '#facc15',
    activeMatchBackground: '#f59e0b',
    activeMatchColorOverviewRuler: '#f97316',
  },
};

export interface TerminalSearchResult {
  resultIndex: number;
  resultCount: number;
}

export type TerminalSearchFeedback =
  | { kind: 'none' }
  | { kind: 'results'; current: number; total: number };

/** Turn SearchAddon's zero-based result event into display state. */
export const describeTerminalSearch = (
  query: string,
  result: TerminalSearchResult | null,
): TerminalSearchFeedback | null => {
  if (!query || !result) return null;
  if (result.resultCount <= 0) return { kind: 'none' };
  const current = result.resultIndex >= 0 ? result.resultIndex + 1 : 1;
  return {
    kind: 'results',
    current: Math.min(current, result.resultCount),
    total: result.resultCount,
  };
};
