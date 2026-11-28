import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FILE_SORT,
  loadFileSort,
  normalizeFileSort,
  saveFileSort,
  sortPaneEntries,
  toggleFileSort,
} from './filePaneSort';
import type { PaneEntry } from '../components/FilePane';

const storage = (initial: Record<string, string> = {}) => {
  const values = { ...initial };
  return {
    getItem: (key: string) => values[key] ?? null,
    setItem: (key: string, next: string) => {
      values[key] = next;
    },
    peek: (key: string) => values[key] ?? null,
  };
};

const entry = (overrides: Partial<PaneEntry>): PaneEntry => ({
  key: overrides.name ?? '',
  name: '',
  path: '',
  isDir: false,
  isFile: true,
  size: 0,
  modified: null,
  ...overrides,
});

const names = (entries: PaneEntry[]): string[] => entries.map((entry) => entry.name);

describe('filePaneSort', () => {
  it('toggles direction on the active field and resets for a new field', () => {
    expect(toggleFileSort(DEFAULT_FILE_SORT, 'name')).toEqual({
      field: 'name',
      descending: true,
    });
    expect(toggleFileSort({ field: 'name', descending: true }, 'name')).toEqual({
      field: 'name',
      descending: false,
    });
    expect(toggleFileSort({ field: 'name', descending: true }, 'size')).toEqual({
      field: 'size',
      descending: false,
    });
  });

  it('normalizes persisted sorts and rejects corrupt values', () => {
    expect(normalizeFileSort({ field: 'size', descending: true })).toEqual({
      field: 'size',
      descending: true,
    });
    expect(normalizeFileSort({ field: 'extension', descending: true })).toEqual(DEFAULT_FILE_SORT);
    expect(normalizeFileSort('garbage')).toEqual(DEFAULT_FILE_SORT);
  });

  it('sorts by name with numeric ordering, case-insensitive', () => {
    const entries = [
      entry({ name: 'Report2.txt' }),
      entry({ name: 'report10.txt' }),
      entry({ name: 'readme.md' }),
      entry({ name: 'Report1.txt' }),
    ];
    expect(names(sortPaneEntries(entries, DEFAULT_FILE_SORT))).toEqual([
      'readme.md',
      'Report1.txt',
      'Report2.txt',
      'report10.txt',
    ]);
  });

  it('sorts by size in both directions', () => {
    const entries = [
      entry({ name: 'a', size: 30 }),
      entry({ name: 'b', size: 10 }),
      entry({ name: 'c', size: 20 }),
    ];
    expect(names(sortPaneEntries(entries, { field: 'size', descending: false }))).toEqual([
      'b',
      'c',
      'a',
    ]);
    expect(names(sortPaneEntries(entries, { field: 'size', descending: true }))).toEqual([
      'a',
      'c',
      'b',
    ]);
  });

  it('sorts by modification time with unknown dates last', () => {
    const entries = [
      entry({ name: 'new', modified: 100 }),
      entry({ name: 'unknown', modified: null }),
      entry({ name: 'old', modified: 50 }),
    ];
    expect(names(sortPaneEntries(entries, { field: 'modified', descending: false }))).toEqual([
      'old',
      'new',
      'unknown',
    ]);
    expect(names(sortPaneEntries(entries, { field: 'modified', descending: true }))).toEqual([
      'new',
      'old',
      'unknown',
    ]);
  });

  it('keeps directories first regardless of direction', () => {
    const entries = [
      entry({ name: 'zdir', isDir: true, size: 0 }),
      entry({ name: 'afile', size: 1 }),
      entry({ name: 'adir', isDir: true, size: 0 }),
      entry({ name: 'zfile', size: 1 }),
    ];
    const sorted = sortPaneEntries(entries, { field: 'size', descending: true });
    const firstFileIndex = sorted.findIndex((entry) => !entry.isDir);
    expect(firstFileIndex).toBeGreaterThan(0);
    expect(names(sorted).slice(0, firstFileIndex).sort()).toEqual(['adir', 'zdir']);
    expect(names(sorted).slice(firstFileIndex).sort()).toEqual(['afile', 'zfile']);
  });

  it('does not mutate the input listing', () => {
    const entries = [entry({ name: 'b', size: 2 }), entry({ name: 'a', size: 1 })];
    sortPaneEntries(entries, DEFAULT_FILE_SORT);
    expect(names(entries)).toEqual(['b', 'a']);
  });

  it('remembers the sort per pane and survives corrupt values', () => {
    const target = storage();
    expect(saveFileSort('remote', { field: 'size', descending: true }, target)).toEqual({
      field: 'size',
      descending: true,
    });
    expect(target.peek('files-sort-remote')).toBe('{"field":"size","descending":true}');
    expect(loadFileSort('remote', target)).toEqual({ field: 'size', descending: true });
    expect(loadFileSort('local', target)).toEqual(DEFAULT_FILE_SORT);

    const broken = storage({ 'files-sort-remote': 'not json' });
    expect(loadFileSort('remote', broken)).toEqual(DEFAULT_FILE_SORT);
  });

  it('read-only storage must not block saving', () => {
    const failing = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(saveFileSort('local', { field: 'modified', descending: true }, failing)).toEqual({
      field: 'modified',
      descending: true,
    });
  });
});
