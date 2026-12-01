import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PANE_SPLIT_RATIOS,
  MAX_WORKSPACE_PANES,
  movePaneSession,
  normalizeActivePaneIndex,
  normalizePaneIndices,
  normalizePaneLayout,
  normalizePaneSplitRatios,
  normalizeRuntimePanes,
  paneGridTemplate,
  paneOrderedTabs,
  removeConfigFromPaneLayout,
  tabStripGroups,
} from './workspacePanes';

describe('workspacePanes', () => {
  it('defaults to the active tab when no panes are saved', () => {
    expect(normalizePaneIndices(undefined, 3, 2)).toEqual([2]);
    expect(normalizePaneIndices([], 3, 0)).toEqual([0]);
    expect(normalizePaneIndices([1], 0, 0)).toEqual([]);
  });

  it('drops invalid and duplicate indices and always keeps the active tab', () => {
    expect(normalizePaneIndices([0, 0, 3, -1, 1], 4, 2)).toEqual([0, 3, 1, 2]);
    expect(normalizePaneIndices([0, 1, 2, 3, 1], 4, 3)).toEqual([0, 1, 2, 3]);
    expect(normalizePaneIndices([0, 1, 2, 3], 4, 0)).toEqual([0, 1, 2, 3]);
    expect(normalizePaneIndices([0, 1, 2, 3], 4, 3)).toEqual([0, 1, 2, 3]);
  });

  it('caps the pane count and replaces the last pane when the active tab is missing', () => {
    expect(normalizePaneIndices([0, 1, 2, 3], 5, 4)).toEqual([0, 1, 2, 4]);
    expect(normalizePaneIndices([0, 1, 2, 3], 5, 0)).toHaveLength(MAX_WORKSPACE_PANES);
  });

  it('keeps runtime panes aligned with open tabs and the active session', () => {
    expect(normalizeRuntimePanes(['a', 'b'], ['a', 'b', 'c'], 'c')).toEqual(['a', 'b', 'c']);
    expect(normalizeRuntimePanes(['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd', 'e'], 'e')).toEqual([
      'a',
      'b',
      'c',
      'e',
    ]);
    expect(normalizeRuntimePanes(['gone'], ['a'], 'a')).toEqual(['a']);
    expect(normalizeRuntimePanes([], [], null)).toEqual([]);
  });

  it('normalizes the pane layout mode', () => {
    expect(normalizePaneLayout('rows', 2)).toBe('rows');
    expect(normalizePaneLayout('grid', 2)).toBe('columns');
    expect(normalizePaneLayout('columns', 4)).toBe('grid');
    expect(normalizePaneLayout('rows', 1)).toBe('columns');
  });

  it('clamps the active pane index', () => {
    expect(normalizeActivePaneIndex(undefined, 2)).toBe(0);
    expect(normalizeActivePaneIndex(1, 2)).toBe(1);
    expect(normalizeActivePaneIndex(9, 2)).toBe(0);
    expect(normalizeActivePaneIndex(0, 0)).toBe(0);
  });

  it('remaps panes when a config is deleted', () => {
    const workspace = {
      configIds: ['a', 'b', 'c', 'd'],
      activeIndex: 2,
      paneIndices: [0, 1, 2, 3],
      activePaneIndex: 2,
      paneLayout: 'grid' as const,
    };
    expect(removeConfigFromPaneLayout(workspace, 'b')).toMatchObject({
      configIds: ['a', 'c', 'd'],
      activeIndex: 1,
      paneIndices: [0, 1, 2],
      activePaneIndex: 2,
      paneLayout: 'columns',
    });
  });

  it('falls back to the remaining active tab when its config is deleted', () => {
    const workspace = {
      configIds: ['a', 'b', 'c'],
      activeIndex: 2,
      paneIndices: [1, 2],
      activePaneIndex: 1,
      paneLayout: 'rows' as const,
    };
    expect(removeConfigFromPaneLayout(workspace, 'c')).toMatchObject({
      configIds: ['a', 'b'],
      activeIndex: 0,
      paneIndices: [1, 0],
      activePaneIndex: 1,
      paneLayout: 'rows',
    });
  });

  it('defaults split ratios for missing or corrupt saved values', () => {
    expect(normalizePaneSplitRatios(undefined)).toEqual(DEFAULT_PANE_SPLIT_RATIOS);
    expect(normalizePaneSplitRatios(null)).toEqual(DEFAULT_PANE_SPLIT_RATIOS);
    expect(normalizePaneSplitRatios({})).toEqual(DEFAULT_PANE_SPLIT_RATIOS);
    expect(normalizePaneSplitRatios({ columnRatio: 'x', rowRatio: 0.7 })).toEqual({
      columnRatio: DEFAULT_PANE_SPLIT_RATIOS.columnRatio,
      rowRatio: 0.7,
    });
  });

  it('clamps split ratios into the usable range', () => {
    expect(normalizePaneSplitRatios({ columnRatio: -1, rowRatio: 9 })).toEqual({
      columnRatio: 0.15,
      rowRatio: 0.85,
    });
    expect(normalizePaneSplitRatios({ columnRatio: 0.2, rowRatio: 0.8 })).toEqual({
      columnRatio: 0.2,
      rowRatio: 0.8,
    });
  });

  it('renders split grid templates with rounded complements', () => {
    expect(paneGridTemplate(null)).toBe('1fr');
    expect(paneGridTemplate(0.5)).toBe('minmax(0, 0.5fr) minmax(0, 0.5fr)');
    expect(paneGridTemplate(0.7)).toBe('minmax(0, 0.7fr) minmax(0, 0.3fr)');
    expect(paneGridTemplate(0.3)).toBe('minmax(0, 0.3fr) minmax(0, 0.7fr)');
    expect(paneGridTemplate(9)).toBe('minmax(0, 0.85fr) minmax(0, 0.15fr)');
  });

  it('orders the tab strip to mirror the pane positions', () => {
    expect(paneOrderedTabs(['a', 'b', 'c'], ['c', 'a'])).toEqual(['c', 'a', 'b']);
    // Hidden tabs keep their existing order after the visible ones.
    expect(paneOrderedTabs(['a', 'b', 'c', 'd'], ['b'])).toEqual(['b', 'a', 'c', 'd']);
    // Stale pane ids are dropped without disturbing the strip.
    expect(paneOrderedTabs(['a', 'b'], ['gone', 'b', 'a'])).toEqual(['b', 'a']);
    // Duplicate pane ids collapse to one strip entry.
    expect(paneOrderedTabs(['a', 'b'], ['a', 'a', 'b'])).toEqual(['a', 'b']);
  });

  it('moves sessions between panes on tab drops', () => {
    // Dropping a pane's tab onto another pane swaps the slots.
    expect(movePaneSession(['a', 'b', 'c'], 2, 'a')).toEqual(['c', 'b', 'a']);
    // A paneless tab takes over the slot; the displaced session leaves the grid.
    expect(movePaneSession(['a', 'b'], 0, 'z')).toEqual(['z', 'b']);
    // Dropping onto its own pane is a no-op.
    expect(movePaneSession(['a', 'b'], 0, 'a')).toEqual(['a', 'b']);
    // Out-of-range targets are ignored.
    expect(movePaneSession(['a', 'b'], 5, 'a')).toEqual(['a', 'b']);
    expect(movePaneSession(['a', 'b'], -1, 'a')).toEqual(['a', 'b']);
  });

  it('aligns each tab with its pane column in a two-pane split', () => {
    expect(
      tabStripGroups(['a', 'b'], ['a', 'b'], 'columns', { columnRatio: 0.35, rowRatio: 0.5 }),
    ).toEqual([
      { tabIds: ['a'], widthShare: 0.35 },
      { tabIds: ['b'], widthShare: 0.65 },
    ]);
  });

  it('trails pane-less tabs after the pane columns', () => {
    expect(
      tabStripGroups(['a', 'b', 'c'], ['b', 'a'], 'columns', DEFAULT_PANE_SPLIT_RATIOS),
    ).toEqual([
      { tabIds: ['b'], widthShare: 0.5 },
      { tabIds: ['a'], widthShare: 0.5 },
      { tabIds: ['c'], widthShare: null },
    ]);
  });

  it('keeps the packed strip for rows, grid, and single-pane layouts', () => {
    expect(tabStripGroups(['a', 'b'], ['a', 'b'], 'rows', DEFAULT_PANE_SPLIT_RATIOS)).toBeNull();
    expect(tabStripGroups(['a', 'b'], ['a', 'b'], 'grid', DEFAULT_PANE_SPLIT_RATIOS)).toBeNull();
    expect(tabStripGroups(['a'], ['a'], 'columns', DEFAULT_PANE_SPLIT_RATIOS)).toBeNull();
  });

  it('drops stale pane ids before aligning', () => {
    expect(
      tabStripGroups(['a', 'b'], ['gone', 'a', 'b'], 'columns', DEFAULT_PANE_SPLIT_RATIOS),
    ).toEqual([
      { tabIds: ['a'], widthShare: 0.5 },
      { tabIds: ['b'], widthShare: 0.5 },
    ]);
  });
});
