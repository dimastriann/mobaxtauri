import { describe, expect, it } from 'vitest';
import { describeTerminalSearch, TERMINAL_SEARCH_OPTIONS } from './terminalSearch';

describe('terminal search feedback', () => {
  it('subscribes results with highlights while keeping the query empty state silent', () => {
    expect(TERMINAL_SEARCH_OPTIONS.decorations).toBeTruthy();
    expect(describeTerminalSearch('', { resultIndex: 0, resultCount: 2 })).toBeNull();
    expect(describeTerminalSearch('log', null)).toBeNull();
  });

  it('reports no results and one-based match positions', () => {
    expect(describeTerminalSearch('log', { resultIndex: -1, resultCount: 0 })).toEqual({
      kind: 'none',
    });
    expect(describeTerminalSearch('log', { resultIndex: 0, resultCount: 3 })).toEqual({
      kind: 'results',
      current: 1,
      total: 3,
    });
    expect(describeTerminalSearch('log', { resultIndex: 2, resultCount: 3 })).toEqual({
      kind: 'results',
      current: 3,
      total: 3,
    });
  });

  it('keeps an unknown active index bounded to a valid display position', () => {
    expect(describeTerminalSearch('log', { resultIndex: -1, resultCount: 4 })).toEqual({
      kind: 'results',
      current: 1,
      total: 4,
    });
  });
});
