import { describe, expect, it } from 'vitest';
import type { Session, Workspace } from '../store/useSessionStore';
import { formatWorkspaceSavedAt, sortWorkspaces, workspaceView } from './workspaceLibrary';

const sessions: Session[] = [
  { id: 'local', name: 'Local Terminal', type: 'local', status: 'connected' },
  { id: 'ssh-prod', name: 'Production', type: 'ssh', host: 'prod', status: 'disconnected' },
  { id: 'ssh-db', name: 'Database', type: 'ssh', host: 'db', status: 'disconnected' },
  { id: 'ssh-web', name: 'Web', type: 'ssh', host: 'web', status: 'disconnected' },
];

const workspace = (overrides: Partial<Workspace> = {}): Workspace => ({
  id: 'workspace-1735689600000',
  name: 'Incident triage',
  configIds: ['ssh-prod', 'ssh-db', 'ssh-web'],
  activeIndex: 0,
  paneIndices: [0, 1, 2],
  activePaneIndex: 1,
  paneLayout: 'columns',
  paneSplitRatios: { columnRatio: 0.5, rowRatio: 0.5 },
  savedAt: 1_735_689_600_000,
  ...overrides,
});

describe('workspaceView', () => {
  it('builds tab labels and pane cells for a four-pane grid', () => {
    const view = workspaceView(
      workspace({
        configIds: ['ssh-prod', 'ssh-db', 'ssh-web', 'local'],
        paneIndices: [0, 1, 2, 3],
        activePaneIndex: 2,
        paneLayout: 'grid',
      }),
      sessions,
    );

    expect(view.tabLabels).toEqual(['Production', 'Database', 'Web', 'Local Terminal']);
    expect(view.missingConfigIds).toEqual([]);
    expect(view.paneCount).toBe(4);
    expect(view.previewColumns).toBe(2);
    expect(view.paneCells).toEqual([
      { paneIndex: 0, configIndex: 0, active: false, label: 'Production' },
      { paneIndex: 1, configIndex: 1, active: false, label: 'Database' },
      { paneIndex: 2, configIndex: 2, active: true, label: 'Web' },
      { paneIndex: 3, configIndex: 3, active: false, label: 'Local Terminal' },
    ]);
  });

  it('numbers duplicate config instances and falls back to config IDs', () => {
    const view = workspaceView(
      workspace({
        configIds: ['ssh-prod', 'ssh-prod', 'deleted-profile'],
        paneIndices: [0, 1],
      }),
      sessions,
    );

    expect(view.tabLabels).toEqual(['Production', 'Production (2)', 'deleted-profile']);
    expect(view.missingConfigIds).toEqual(['deleted-profile']);
    expect(view.searchText).toContain('production (2)');
  });

  it('reports each missing profile once and keeps local valid', () => {
    const view = workspaceView(
      workspace({ configIds: ['local', 'gone', 'gone', 'ssh-db'] }),
      sessions,
    );

    expect(view.missingConfigIds).toEqual(['gone']);
    expect(view.tabLabels[0]).toBe('Local Terminal');
  });

  it('renders a row layout in one preview column', () => {
    const view = workspaceView(
      workspace({
        configIds: ['ssh-prod', 'ssh-db'],
        paneIndices: [0, 1],
        paneLayout: 'rows',
      }),
      sessions,
    );

    expect(view.paneCount).toBe(2);
    expect(view.previewColumns).toBe(1);
  });

  it('normalizes invalid raw pane indices', () => {
    const view = workspaceView(
      workspace({
        configIds: ['ssh-prod', 'ssh-db'],
        paneIndices: [9, 0, 0],
        activeIndex: 5,
        activePaneIndex: 9,
      }),
      sessions,
    );

    expect(view.paneCells.map((cell) => cell.configIndex)).toEqual([0, 1]);
    expect(view.paneCells[0].active).toBe(true);
  });
});

describe('sortWorkspaces', () => {
  it('sorts newest savedAt first and keeps ties stable', () => {
    const older = workspace({ id: 'a', name: 'Older', savedAt: 100 });
    const newer = workspace({ id: 'b', name: 'Newer', savedAt: 300 });
    const tieFirst = workspace({ id: 'c', name: 'First tie', savedAt: 200 });
    const tieSecond = workspace({ id: 'd', name: 'Second tie', savedAt: 200 });

    expect(sortWorkspaces([older, tieFirst, newer, tieSecond]).map((item) => item.id)).toEqual([
      'b',
      'c',
      'd',
      'a',
    ]);
  });
});

describe('formatWorkspaceSavedAt', () => {
  const now = new Date('2026-01-10T12:00:00Z').getTime();

  it('formats relative recent saves', () => {
    expect(formatWorkspaceSavedAt(now - 2 * 3_600_000, now, 'en')).toBe('2 hours ago');
    expect(formatWorkspaceSavedAt(now - 5 * 60_000, now, 'en')).toBe('5 minutes ago');
  });

  it('returns an empty label for missing timestamps', () => {
    expect(formatWorkspaceSavedAt(0, now, 'en')).toBe('');
    expect(formatWorkspaceSavedAt(Number.NaN, now, 'en')).toBe('');
  });

  it('falls back to a locale date for old saves', () => {
    const label = formatWorkspaceSavedAt(now - 30 * 86_400_000, now, 'en');
    expect(label).not.toBe('');
    expect(label).toContain('2025');
  });
});
