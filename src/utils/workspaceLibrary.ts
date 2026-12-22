import type { Session, Workspace } from '../store/useSessionStore';
import type { WorkspacePaneLayout } from './workspacePanes';
import { normalizeActivePaneIndex, normalizePaneIndices } from './workspacePanes';

export interface WorkspacePaneCell {
  /** Position in the restored pane grid. */
  paneIndex: number;
  /** Index into `workspace.configIds`. */
  configIndex: number;
  active: boolean;
  label: string;
}

export interface WorkspaceView {
  tabLabels: string[];
  missingConfigIds: string[];
  paneCells: WorkspacePaneCell[];
  paneCount: number;
  paneLayout: WorkspacePaneLayout;
  previewColumns: number;
  searchText: string;
}

const previewColumnsFor = (paneCount: number, paneLayout: WorkspacePaneLayout): number => {
  if (paneCount <= 1) return 1;
  if (paneLayout === 'rows') return 1;
  return 2;
};

const tabLabelsFor = (workspace: Workspace, sessions: readonly Session[]): string[] => {
  const counts = new Map<string, number>();
  return workspace.configIds.map((configId) => {
    const occurrence = (counts.get(configId) ?? 0) + 1;
    counts.set(configId, occurrence);
    const config = sessions.find((session) => session.id === configId && !session.ephemeral);
    const base =
      configId === 'local' ? (config?.name ?? 'local') : config?.name?.trim() || configId;
    return occurrence > 1 ? `${base} (${occurrence})` : base;
  });
};

const missingConfigsFor = (workspace: Workspace, sessions: readonly Session[]): string[] => {
  const available = new Set(
    sessions.filter((session) => !session.ephemeral).map((session) => session.id),
  );
  const missing: string[] = [];
  for (const configId of workspace.configIds) {
    if (configId === 'local') continue;
    if (available.has(configId)) continue;
    if (!missing.includes(configId)) missing.push(configId);
  }
  return missing;
};

export function workspaceView(workspace: Workspace, sessions: readonly Session[]): WorkspaceView {
  const tabLabels = tabLabelsFor(workspace, sessions);
  const configCount = workspace.configIds.length;
  const activeConfigIndex =
    configCount > 0 ? Math.min(Math.max(workspace.activeIndex, 0), configCount - 1) : 0;
  const paneConfigIndices = normalizePaneIndices(
    workspace.paneIndices,
    configCount,
    activeConfigIndex,
  );
  const activePaneIndex = normalizeActivePaneIndex(
    workspace.activePaneIndex,
    paneConfigIndices.length,
  );
  const paneCells = paneConfigIndices.map((configIndex, paneIndex) => ({
    paneIndex,
    configIndex,
    active: paneIndex === activePaneIndex,
    label: tabLabels[configIndex] ?? workspace.configIds[configIndex] ?? '',
  }));
  const paneLayout = workspace.paneLayout ?? 'columns';
  return {
    tabLabels,
    missingConfigIds: missingConfigsFor(workspace, sessions),
    paneCells,
    paneCount: paneCells.length,
    paneLayout,
    previewColumns: previewColumnsFor(paneCells.length, paneLayout),
    searchText: [workspace.name, ...tabLabels].join(' ').toLocaleLowerCase(),
  };
}

export function sortWorkspaces(workspaces: readonly Workspace[]): Workspace[] {
  return workspaces
    .map((workspace, index) => ({ workspace, index }))
    .sort((a, b) => b.workspace.savedAt - a.workspace.savedAt || a.index - b.index)
    .map(({ workspace }) => workspace);
}
