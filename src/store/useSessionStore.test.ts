import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Session, useSessionStore } from './useSessionStore';
import { consumeManualConnect } from '../utils/runtimeMode';

const health: NonNullable<Session['health']> = {
  timestamp: Date.now(),
  cpu: 10,
  ram: 20,
  ram_used: 200,
  ram_total: 1000,
  swap: 0,
  swap_used: 0,
  swap_total: 0,
  disk: 30,
};

describe('session instances', () => {
  beforeEach(() => {
    useSessionStore.setState({
      sessions: [
        { id: 'local', name: 'Local Terminal', type: 'local', status: 'connected' },
        {
          id: 'ssh-prod',
          name: 'Production',
          type: 'ssh',
          host: 'prod',
          user: 'root',
          status: 'disconnected',
        },
      ],
      openTabs: ['local'],
      activeSessionId: 'local',
      workspaces: [],
      connectionHistory: [],
    });
  });

  it('opens an existing instance instead of duplicating the config tab', () => {
    const store = useSessionStore.getState();
    store.openConfig('ssh-prod');
    const firstTab = useSessionStore.getState().activeSessionId;
    expect(firstTab).toBe('ssh-prod');

    useSessionStore.getState().openConfig('ssh-prod');
    expect(useSessionStore.getState().openTabs).toEqual(['local', 'ssh-prod']);
  });

  it('opens multiple independent instances from one config', () => {
    useSessionStore.getState().openNewInstance('ssh-prod');
    useSessionStore.getState().openNewInstance('ssh-prod');

    const state = useSessionStore.getState();
    const instances = state.sessions.filter((session) => session.configId === 'ssh-prod');
    expect(instances).toHaveLength(1);
    expect(instances[0].ephemeral).toBe(true);
    expect(state.openTabs).toContain('ssh-prod');
    expect(state.openTabs).toContain(instances[0].id);
    expect(state.activeSessionId).toBe(instances[0].id);
  });

  it('closes one instance without removing the saved config', () => {
    useSessionStore.getState().openNewInstance('ssh-prod');
    useSessionStore.getState().openNewInstance('ssh-prod');
    const instanceId = useSessionStore.getState().activeSessionId!;

    useSessionStore.getState().closeTab(instanceId);

    const state = useSessionStore.getState();
    expect(state.sessions.some((session) => session.id === 'ssh-prod')).toBe(true);
    expect(state.sessions.some((session) => session.id === instanceId)).toBe(false);
    expect(state.openTabs).not.toContain(instanceId);
  });

  it('deleting a config closes all of its instances', () => {
    useSessionStore.getState().openNewInstance('ssh-prod');
    useSessionStore.getState().openNewInstance('ssh-prod');

    useSessionStore.getState().deleteSession('ssh-prod');

    const state = useSessionStore.getState();
    expect(state.sessions.some((session) => session.id === 'ssh-prod')).toBe(false);
    expect(state.sessions.some((session) => session.configId === 'ssh-prod')).toBe(false);
    expect(state.openTabs).toEqual(['local']);
  });

  it('restores an unsaved layout snapshot', () => {
    const restored = useSessionStore.getState().restoreLayout({
      id: 'last-workspace',
      name: 'Last workspace',
      configIds: ['ssh-prod', 'ssh-prod'],
      activeIndex: 1,
      paneIndices: [0, 1],
      activePaneIndex: 1,
      paneLayout: 'columns',
      paneSplitRatios: { columnRatio: 0.6, rowRatio: 0.4 },
      savedAt: 0,
    });

    expect(restored).not.toBeNull();
    expect(restored?.tabIds).toHaveLength(2);
    expect(restored?.paneIndices).toEqual([0, 1]);
    expect(restored?.paneSplitRatios).toEqual({ columnRatio: 0.6, rowRatio: 0.4 });
    const state = useSessionStore.getState();
    expect(state.openTabs).toEqual(restored?.tabIds);
    expect(state.activeSessionId).toBe(restored?.tabIds[1]);
    expect(state.sessions.filter((session) => session.configId === 'ssh-prod')).toHaveLength(1);
  });

  it('detaches a tab without disconnecting or forgetting the session', () => {
    const invokeMock = (
      window as unknown as { __TAURI_INTERNALS__: { invoke: ReturnType<typeof vi.fn> } }
    ).__TAURI_INTERNALS__.invoke;
    invokeMock.mockClear();

    useSessionStore.getState().openTab('ssh-prod');
    useSessionStore.getState().updateSessionStatus('ssh-prod', 'connected');
    useSessionStore.getState().detachTab('ssh-prod');

    const state = useSessionStore.getState();
    expect(state.openTabs).not.toContain('ssh-prod');
    expect(state.activeSessionId).toBe('local');
    expect(state.sessions.find((session) => session.id === 'ssh-prod')?.status).toBe('connected');
    expect(invokeMock).not.toHaveBeenCalledWith('ssh_disconnect', expect.anything());
  });

  it('docks a detached tab back onto its existing session row', () => {
    useSessionStore.getState().openTab('ssh-prod');
    useSessionStore.getState().updateSessionStatus('ssh-prod', 'connected');
    useSessionStore.getState().detachTab('ssh-prod');

    useSessionStore.getState().openTab('ssh-prod');

    const state = useSessionStore.getState();
    expect(state.openTabs).toContain('ssh-prod');
    expect(state.activeSessionId).toBe('ssh-prod');
    expect(state.sessions.find((session) => session.id === 'ssh-prod')?.status).toBe('connected');
  });

  it('restores duplicate workspace entries as separate instances', () => {
    useSessionStore.getState().openNewInstance('ssh-prod');
    useSessionStore.getState().openNewInstance('ssh-prod');
    useSessionStore.getState().addWorkspace('Production tabs');
    const workspace = useSessionStore.getState().workspaces[0];
    expect(workspace.configIds).toEqual(['local', 'ssh-prod', 'ssh-prod']);
    expect(workspace.paneIndices).toEqual([workspace.activeIndex]);
    expect(workspace.paneLayout).toBe('columns');

    useSessionStore.setState({ openTabs: ['local'], activeSessionId: 'local' });
    useSessionStore.getState().restoreWorkspace(workspace.id);

    const state = useSessionStore.getState();
    expect(state.sessions.some((session) => session.id === 'ssh-prod')).toBe(true);
    expect(state.sessions.filter((session) => session.configId === 'ssh-prod')).toHaveLength(1);
    expect(state.openTabs).toHaveLength(3);
    expect(state.activeSessionId).toBe(state.openTabs[workspace.activeIndex]);
  });
});

describe('session health lifecycle', () => {
  beforeEach(() => {
    useSessionStore.setState({
      sessions: [
        {
          id: 'ssh-test',
          name: 'Test SSH',
          type: 'ssh',
          status: 'connected',
          health,
        },
      ],
      openTabs: ['ssh-test'],
      activeSessionId: 'ssh-test',
    });
  });

  it('clears health when a session disconnects', () => {
    useSessionStore.getState().updateSessionStatus('ssh-test', 'disconnected');
    expect(useSessionStore.getState().sessions[0].health).toBeUndefined();
  });

  it('clears health when the backend monitor is stopped', () => {
    useSessionStore.getState().clearSessionHealth('ssh-test');
    expect(useSessionStore.getState().sessions[0].health).toBeUndefined();
  });

  it('ignores a late health result after disconnect', () => {
    useSessionStore.getState().updateSessionStatus('ssh-test', 'disconnected');
    useSessionStore.getState().updateSessionHealth('ssh-test', health);
    expect(useSessionStore.getState().sessions[0].health).toBeUndefined();
  });

  it('clears health when its tab closes', () => {
    useSessionStore.getState().closeTab('ssh-test');
    expect(useSessionStore.getState().sessions[0].health).toBeUndefined();
  });
});

describe('workspace pane layouts', () => {
  beforeEach(() => {
    useSessionStore.setState({
      sessions: [
        { id: 'local', name: 'Local Terminal', type: 'local', status: 'connected' },
        {
          id: 'ssh-prod',
          name: 'Production',
          type: 'ssh',
          host: 'prod',
          user: 'root',
          status: 'disconnected',
        },
        {
          id: 'ssh-db',
          name: 'Database',
          type: 'ssh',
          host: 'db',
          user: 'root',
          status: 'disconnected',
        },
        {
          id: 'ssh-web',
          name: 'Web',
          type: 'ssh',
          host: 'web',
          user: 'root',
          status: 'disconnected',
        },
      ],
      openTabs: ['local', 'ssh-prod', 'ssh-db', 'ssh-web'],
      activeSessionId: 'ssh-web',
      workspaces: [],
    });
  });

  it('stores explicit pane layouts and the active pane', () => {
    useSessionStore.getState().addWorkspace('Grid', [0, 2, 1, 3], 1, 'grid');
    expect(useSessionStore.getState().workspaces[0]).toMatchObject({
      configIds: ['local', 'ssh-prod', 'ssh-db', 'ssh-web'],
      activeIndex: 3,
      paneIndices: [0, 2, 1, 3],
      activePaneIndex: 1,
      paneLayout: 'grid',
    });
  });

  it('normalizes invalid pane data', () => {
    useSessionStore.getState().addWorkspace('Grid', [9, 2, 2, -1], 9);
    const workspace = useSessionStore.getState().workspaces[0];
    expect(workspace.paneIndices).toEqual([2, 3]);
    expect(workspace.activePaneIndex).toBe(0);
  });

  it('remaps panes when a saved config is deleted', () => {
    useSessionStore.getState().addWorkspace('Grid', [0, 1, 2, 3], 3, 'grid');
    useSessionStore.getState().deleteSession('ssh-prod');
    expect(useSessionStore.getState().workspaces[0]).toMatchObject({
      configIds: ['local', 'ssh-db', 'ssh-web'],
      activeIndex: 2,
      paneIndices: [0, 1, 2],
      paneLayout: 'columns',
    });
  });

  it('stamps savedAt when adding a workspace', () => {
    const before = Date.now();
    useSessionStore.getState().addWorkspace('Stamped');
    const savedAt = useSessionStore.getState().workspaces[0].savedAt;
    expect(savedAt).toBeGreaterThanOrEqual(before);
    expect(savedAt).toBeLessThanOrEqual(Date.now());
  });

  it('normalizes savedAt from persisted, derived, and legacy values', async () => {
    const invokeMock = (
      window as unknown as { __TAURI_INTERNALS__: { invoke: ReturnType<typeof vi.fn> } }
    ).__TAURI_INTERNALS__.invoke;
    const workspace = {
      name: 'Saved',
      configIds: ['local'],
      activeIndex: 0,
      paneIndices: [0],
      activePaneIndex: 0,
      paneLayout: 'columns',
      paneSplitRatios: { columnRatio: 0.5, rowRatio: 0.5 },
    };
    invokeMock.mockResolvedValueOnce({
      sessions: [],
      folders: [],
      snippets: [],
      connectionHistory: [],
      lastWorkspace: null,
      workspaces: [
        { ...workspace, id: 'workspace-1735689600123', savedAt: 12_345 },
        { ...workspace, id: 'workspace-1735689600456', savedAt: Number.NaN },
        { ...workspace, id: 'workspace-42' },
      ],
    });

    await useSessionStore.getState().loadSessions();
    const workspaces = useSessionStore.getState().workspaces;
    expect(workspaces.map((entry) => entry.savedAt)).toEqual([12_345, 1_735_689_600_456, 0]);
  });
});

describe('workspace management', () => {
  beforeEach(() => {
    useSessionStore.setState({
      sessions: [
        { id: 'local', name: 'Local Terminal', type: 'local', status: 'connected' },
        {
          id: 'ssh-prod',
          name: 'Production',
          type: 'ssh',
          host: 'prod',
          user: 'root',
          status: 'connected',
        },
        {
          id: 'ssh-db',
          name: 'Database',
          type: 'ssh',
          host: 'db',
          user: 'root',
          status: 'connected',
        },
      ],
      openTabs: ['local', 'ssh-prod', 'ssh-db'],
      activeSessionId: 'ssh-db',
      workspaces: [],
    });
  });

  it('renames a workspace and ignores blank names', () => {
    useSessionStore.getState().addWorkspace('Original', [0], 0, 'columns');
    const id = useSessionStore.getState().workspaces[0].id;

    useSessionStore.getState().renameWorkspace(id, '  Trimmed  ');
    expect(useSessionStore.getState().workspaces[0].name).toBe('Trimmed');

    useSessionStore.getState().renameWorkspace(id, '   ');
    expect(useSessionStore.getState().workspaces[0].name).toBe('Trimmed');
  });

  it('duplicates a workspace with a new identity and copied layout', () => {
    useSessionStore.setState({ activeSessionId: 'ssh-prod' });
    useSessionStore
      .getState()
      .addWorkspace('Grid', [0, 1], 1, 'rows', { columnRatio: 0.6, rowRatio: 0.4 });
    const source = useSessionStore.getState().workspaces[0];
    const copy = useSessionStore.getState().duplicateWorkspace(source.id, 'Grid copy');

    expect(copy).not.toBeNull();
    expect(copy).toMatchObject({
      name: 'Grid copy',
      configIds: ['local', 'ssh-prod', 'ssh-db'],
      activeIndex: 1,
      paneIndices: [0, 1],
      activePaneIndex: 1,
      paneLayout: 'rows',
      paneSplitRatios: { columnRatio: 0.6, rowRatio: 0.4 },
    });
    expect(copy?.id).not.toBe(source.id);
    expect(copy!.savedAt).toBeGreaterThanOrEqual(source.savedAt);
    expect(useSessionStore.getState().workspaces).toHaveLength(2);
    expect(useSessionStore.getState().duplicateWorkspace('missing', 'Nope')).toBeNull();
  });

  it('restores a workspace disconnected after closing active tabs', () => {
    useSessionStore.getState().addWorkspace('Saved', [0, 1, 2], 1, 'columns');
    const workspaceId = useSessionStore.getState().workspaces[0].id;
    const invokeMock = (
      window as unknown as { __TAURI_INTERNALS__: { invoke: ReturnType<typeof vi.fn> } }
    ).__TAURI_INTERNALS__.invoke;
    invokeMock.mockClear();

    useSessionStore.setState({ openTabs: ['ssh-prod', 'ssh-db'], activeSessionId: 'ssh-db' });
    const restored = useSessionStore.getState().restoreWorkspace(workspaceId);

    expect(restored?.tabIds).toEqual(['local', 'ssh-prod', 'ssh-db']);
    const state = useSessionStore.getState();
    expect(state.openTabs).toEqual(['local', 'ssh-prod', 'ssh-db']);
    expect(state.sessions.find((session) => session.id === 'ssh-prod')?.status).toBe(
      'disconnected',
    );
    expect(state.sessions.find((session) => session.id === 'ssh-db')?.status).toBe('disconnected');
    const disconnectedIds = invokeMock.mock.calls
      .filter(([command]) => command === 'ssh_disconnect')
      .map(([, args]) => (args as { sessionId: string }).sessionId);
    expect(disconnectedIds).toEqual(expect.arrayContaining(['ssh-prod', 'ssh-db']));
    expect(consumeManualConnect('ssh-prod')).toBe(true);
    expect(consumeManualConnect('ssh-db')).toBe(true);
    expect(consumeManualConnect('local')).toBe(false);
  });
});

describe('batch session actions', () => {
  beforeEach(() => {
    useSessionStore.setState({
      sessions: [
        { id: 'local', name: 'Local Terminal', type: 'local', status: 'connected' },
        {
          id: 'ssh-prod',
          name: 'Production',
          type: 'ssh',
          host: 'prod',
          user: 'root',
          status: 'connected',
          folderId: 'folder-a',
        },
        {
          id: 'ssh-db',
          name: 'Database',
          type: 'ssh',
          host: 'db',
          user: 'root',
          status: 'disconnected',
          folderId: 'folder-a',
        },
        {
          id: 'instance-1',
          name: 'Production',
          type: 'ssh',
          host: 'prod',
          user: 'root',
          configId: 'ssh-prod',
          ephemeral: true,
          status: 'connected',
        },
        {
          id: 'quick-1',
          name: 'quick',
          type: 'ssh',
          host: 'quick',
          user: 'root',
          configId: 'quick-1',
          ephemeral: true,
          status: 'disconnected',
        },
      ],
      openTabs: ['local', 'ssh-prod', 'instance-1', 'ssh-db', 'quick-1'],
      activeSessionId: 'ssh-prod',
      folders: [
        { id: 'folder-a', name: 'A', isCollapsed: false },
        { id: 'folder-b', name: 'B', isCollapsed: false },
      ],
      workspaces: [],
    });
  });

  it('moves only selected saved configs and ignores local, ephemeral, and unknown ids', () => {
    useSessionStore
      .getState()
      .moveSessionsToFolder(['ssh-prod', 'ssh-db', 'local', 'instance-1', 'missing'], 'folder-b');

    const state = useSessionStore.getState();
    expect(state.sessions.find((session) => session.id === 'ssh-prod')?.folderId).toBe('folder-b');
    expect(state.sessions.find((session) => session.id === 'ssh-db')?.folderId).toBe('folder-b');
    expect(state.sessions.find((session) => session.id === 'local')?.folderId).toBeUndefined();
    expect(state.sessions.find((session) => session.id === 'instance-1')?.folderId).toBeUndefined();
    expect(state.activeSessionId).toBe('ssh-prod');
  });

  it('deletes configs with their instances, repairs workspaces, and keeps unrelated sessions', () => {
    useSessionStore.setState({
      workspaces: [
        {
          id: 'workspace-1735689600000',
          name: 'Mix',
          configIds: ['ssh-prod', 'ssh-db'],
          activeIndex: 0,
          paneIndices: [0, 1],
          activePaneIndex: 0,
          paneLayout: 'columns',
          paneSplitRatios: { columnRatio: 0.5, rowRatio: 0.5 },
          savedAt: 1_735_689_600_000,
        },
      ],
    });

    useSessionStore.getState().deleteSessions(['ssh-prod', 'local', 'missing']);

    const state = useSessionStore.getState();
    expect(state.sessions.map((session) => session.id)).toEqual(['local', 'ssh-db', 'quick-1']);
    expect(state.openTabs).toEqual(['local', 'ssh-db', 'quick-1']);
    expect(state.activeSessionId).toBe('quick-1');
    expect(state.workspaces[0].configIds).toEqual(['ssh-db']);
    expect(state.workspaces[0].paneIndices).toEqual([0]);
  });

  it('falls back to the local tab when every open tab is deleted', () => {
    useSessionStore.setState({
      openTabs: ['local', 'ssh-prod', 'ssh-db'],
      activeSessionId: 'ssh-prod',
    });

    useSessionStore.getState().deleteSessions(['ssh-prod', 'ssh-db']);

    const state = useSessionStore.getState();
    expect(state.openTabs).toEqual(['local']);
    expect(state.activeSessionId).toBe('local');
  });

  it('ignores empty or local-only delete requests without removing sessions', () => {
    const before = useSessionStore.getState().sessions;
    useSessionStore.getState().deleteSessions([]);
    useSessionStore.getState().deleteSessions(['local', 'missing']);
    expect(useSessionStore.getState().sessions).toBe(before);
  });
});
