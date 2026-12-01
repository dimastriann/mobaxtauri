export const MAX_WORKSPACE_PANES = 4;

/** MIME type for dragging a session tab onto a pane or another tab. */
export const SESSION_DRAG_MIME = 'application/x-mobaxtauri-session';

export type WorkspacePaneLayout = 'columns' | 'rows' | 'grid';

const clampIndex = (index: number, length: number): number => {
  if (length <= 0) return 0;
  return Math.min(Math.max(index, 0), length - 1);
};

const isIndex = (value: unknown, length: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length;

/**
 * Normalize saved pane indices against the tabs restored for a workspace.
 * Invalid or duplicate entries are dropped, the active tab is always visible,
 * and the result is capped to the supported pane count.
 */
export function normalizePaneIndices(
  candidates: unknown,
  configCount: number,
  activeIndex: number,
): number[] {
  if (configCount <= 0) return [];
  const active = clampIndex(activeIndex, configCount);
  const panes: number[] = [];
  if (Array.isArray(candidates)) {
    for (const candidate of candidates) {
      if (!isIndex(candidate, configCount) || panes.includes(candidate)) continue;
      panes.push(candidate);
      if (panes.length === MAX_WORKSPACE_PANES) break;
    }
  }
  if (panes.length === 0) return [active];
  if (!panes.includes(active)) {
    if (panes.length < MAX_WORKSPACE_PANES) panes.push(active);
    else panes[panes.length - 1] = active;
  }
  return panes;
}

export function normalizeActivePaneIndex(candidate: unknown, paneCount: number): number {
  if (paneCount <= 0) return 0;
  return isIndex(candidate, paneCount) ? candidate : 0;
}

export function normalizeRuntimePanes(
  current: readonly string[],
  openTabs: readonly string[],
  activeSessionId: string | null,
): string[] {
  const open = new Set(openTabs);
  const next = [...new Set(current.filter((id) => open.has(id)))].slice(0, MAX_WORKSPACE_PANES);
  const active = activeSessionId && open.has(activeSessionId) ? activeSessionId : null;
  if (active && !next.includes(active)) {
    if (next.length < MAX_WORKSPACE_PANES) next.push(active);
    else next[next.length - 1] = active;
  }
  if (next.length === 0 && openTabs.length > 0) next.push(openTabs[0]);
  return next;
}

export function normalizePaneLayout(candidate: unknown, paneCount: number): WorkspacePaneLayout {
  if (paneCount >= MAX_WORKSPACE_PANES) return 'grid';
  if (paneCount === 2 && candidate === 'rows') return 'rows';
  return 'columns';
}

/** Tab-strip display order that mirrors the pane positions: the tab shown
 * in pane N sits at strip position N, and tabs without a pane trail after
 * in their existing order. Stale pane ids are dropped. */
export function paneOrderedTabs(
  openTabs: readonly string[],
  paneSessionIds: readonly string[],
): string[] {
  const open = new Set(openTabs);
  const visible: string[] = [];
  for (const id of paneSessionIds) {
    if (open.has(id) && !visible.includes(id)) visible.push(id);
  }
  const visibleSet = new Set(visible);
  const hidden = openTabs.filter((id) => !visibleSet.has(id));
  return [...visible, ...hidden];
}

/** One strip cell: the tabs that start at a given column edge. A null
 * `widthShare` marks the trailing cell that holds pane-less tabs. */
export interface TabStripGroup {
  tabIds: string[];
  widthShare: number | null;
}

/** Group the tab strip so each pane's tab starts at its pane's column edge.
 * Only a two-pane column split mirrors geometrically; every other layout
 * returns null and keeps the packed strip. */
export function tabStripGroups(
  openTabs: readonly string[],
  paneSessionIds: readonly string[],
  paneLayout: WorkspacePaneLayout,
  ratios: PaneSplitRatios,
): TabStripGroup[] | null {
  if (paneLayout !== 'columns') return null;
  const open = new Set(openTabs);
  const paneIds = paneSessionIds
    .filter((id, index, ids) => open.has(id) && ids.indexOf(id) === index)
    .slice(0, 2);
  if (paneIds.length !== 2) return null;
  const columnShare = clampRatio(ratios.columnRatio) ?? DEFAULT_PANE_SPLIT_RATIOS.columnRatio;
  const paneless = openTabs.filter((id) => !paneIds.includes(id));
  const groups: TabStripGroup[] = [
    { tabIds: [paneIds[0]], widthShare: columnShare },
    {
      tabIds: [paneIds[1]],
      widthShare: Math.round((1 - columnShare) * 1e6) / 1e6,
    },
  ];
  if (paneless.length > 0) groups.push({ tabIds: paneless, widthShare: null });
  return groups;
}

/** Move a session into a pane slot after a tab drag. Dropping a tab that
 * already has a pane swaps the two slots; a paneless tab takes over the
 * slot and the displaced session stays an open tab without a pane. */
export function movePaneSession(
  panes: readonly string[],
  targetIndex: number,
  sessionId: string,
): string[] {
  if (targetIndex < 0 || targetIndex >= panes.length) return [...panes];
  const from = panes.indexOf(sessionId);
  if (from === targetIndex) return [...panes];
  const next = [...panes];
  if (from < 0) {
    next[targetIndex] = sessionId;
    return next;
  }
  next[from] = panes[targetIndex];
  next[targetIndex] = sessionId;
  return next;
}

/** Fraction of one grid axis given to the first track; both axes clamp to
 * keep every pane usable while dragging the divider. */
export interface PaneSplitRatios {
  /** Width share of the first column (`columns` and `grid` layouts). */
  columnRatio: number;
  /** Height share of the first row (`rows` and `grid` layouts). */
  rowRatio: number;
}

export const MIN_PANE_RATIO = 0.15;
export const MAX_PANE_RATIO = 0.85;
export const DEFAULT_PANE_SPLIT_RATIOS: PaneSplitRatios = { columnRatio: 0.5, rowRatio: 0.5 };

const clampRatio = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX_PANE_RATIO, Math.max(MIN_PANE_RATIO, value))
    : null;

/** Validate a saved split-ratio object; missing or corrupt fields fall back
 * to the default half-half split. */
export function normalizePaneSplitRatios(candidate: unknown): PaneSplitRatios {
  if (!candidate || typeof candidate !== 'object') {
    return { ...DEFAULT_PANE_SPLIT_RATIOS };
  }
  const fields = candidate as Record<string, unknown>;
  return {
    columnRatio: clampRatio(fields.columnRatio) ?? DEFAULT_PANE_SPLIT_RATIOS.columnRatio,
    rowRatio: clampRatio(fields.rowRatio) ?? DEFAULT_PANE_SPLIT_RATIOS.rowRatio,
  };
}

/** CSS grid template for one split axis: two fr tracks weighted by `ratio`,
 * or a single full-size track when `ratio` is null. The complement is
 * rounded so float noise never reaches the style attribute. */
export function paneGridTemplate(ratio: number | null): string {
  if (ratio === null) return '1fr';
  const share = clampRatio(ratio) ?? DEFAULT_PANE_SPLIT_RATIOS.columnRatio;
  const complement = Math.round((1 - share) * 1e6) / 1e6;
  return `minmax(0, ${share}fr) minmax(0, ${complement}fr)`;
}

interface PaneWorkspace {
  configIds: string[];
  activeIndex: number;
  paneIndices: number[];
  activePaneIndex: number;
  paneLayout: WorkspacePaneLayout;
}

/**
 * Remove one config from a saved workspace and remap every pane index.
 * Pane indices refer to positions in `configIds`, so filtering the ids
 * without remapping would point at the wrong tabs.
 */
export function removeConfigFromPaneLayout<T extends PaneWorkspace>(
  workspace: T,
  configId: string,
): T {
  const kept: { oldIndex: number; id: string }[] = [];
  workspace.configIds.forEach((id, oldIndex) => {
    if (id !== configId) kept.push({ oldIndex, id });
  });
  const configIds = kept.map((entry) => entry.id);
  const remap = new Map(kept.map((entry, newIndex) => [entry.oldIndex, newIndex]));
  const activeIndex = remap.get(workspace.activeIndex) ?? 0;
  const mappedPanes = workspace.paneIndices
    .map((index) => remap.get(index))
    .filter((index): index is number => index !== undefined);
  const paneIndices = normalizePaneIndices(mappedPanes, configIds.length, activeIndex);
  return {
    ...workspace,
    configIds,
    activeIndex,
    paneIndices,
    activePaneIndex: normalizeActivePaneIndex(workspace.activePaneIndex, paneIndices.length),
    paneLayout: normalizePaneLayout(workspace.paneLayout, paneIndices.length),
  };
}
