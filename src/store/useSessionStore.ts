import { create } from 'zustand';
import { load } from '@tauri-apps/plugin-store';
import { invoke } from '@tauri-apps/api/core';
import { useCredentialStore } from './useCredentialStore';
import {
  normalizeActivePaneIndex,
  normalizePaneIndices,
  normalizePaneLayout,
  normalizePaneSplitRatios,
  removeConfigFromPaneLayout,
  type PaneSplitRatios,
  type WorkspacePaneLayout,
} from '../utils/workspacePanes';
import type { SshHealthSnapshot } from '../types/ssh';
import { markManualConnect } from '../utils/runtimeMode';

export type SessionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface Session {
  id: string;
  name: string;
  type: 'ssh' | 'local';
  host?: string;
  user?: string;
  port?: number;
  password?: string;
  privateKeyPath?: string;
  useAgent?: boolean;
  /** Allow keyboard-interactive/OTP prompts after password auth fails. */
  allowKeyboardInteractive?: boolean;
  /** Saved profile this runtime instance was opened from. */
  configId?: string;
  /** Connected bastion profile used as a ProxyJump transport. */
  jumpSessionId?: string;
  /** Optional command sent to the shell immediately after connecting. */
  startupCommand?: string;
  /** Free-text note shown in the sidebar tooltip and dashboard card. */
  notes?: string;
  /** Runtime local-shell profile for a local terminal tab (not persisted). */
  localShell?: { id?: string; program?: string; args?: string[] };
  /** Opt-in plain-text session logging for this session's output. */
  logOutput?: boolean;
  status: SessionStatus;
  error?: string;
  lastActivity?: number;
  folderId?: string | null;
  health?: SshHealthSnapshot;
  healthHistory?: SshHealthSnapshot[];
  tag?: 'prod' | 'staging' | 'dev' | 'custom';
  tagColor?: string;
  savePassword?: boolean;
  isFavorite?: boolean;
  os?: string;
  hasBell?: boolean;
  ephemeral?: boolean;
}

/** The saved profile behind a tab (config id for instances). */
export const sessionConfigId = (session: Session): string => session.configId ?? session.id;

/** Whether the tab/instance was opened from `configId`. */
export const sessionBelongsToConfig = (session: Session, configId: string): boolean =>
  session.id === configId || session.configId === configId;

/** Open tab id for a saved config, if any instance is currently open. */
export const findOpenInstanceId = (
  sessions: Session[],
  openTabs: string[],
  configId: string,
): string | null => {
  for (const tabId of openTabs) {
    const session = sessions.find((entry) => entry.id === tabId);
    if (session && sessionBelongsToConfig(session, configId)) return tabId;
  }
  return null;
};

const createInstanceId = (configId: string) =>
  `${configId}::instance-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const createSessionInstance = (config: Session): Session => ({
  ...config,
  id: createInstanceId(config.id),
  configId: config.id,
  ephemeral: true,
  status: 'disconnected',
  error: undefined,
  lastActivity: Date.now(),
  health: undefined,
  healthHistory: undefined,
  hasBell: false,
});

/** The terminal unmount path cannot disconnect a row that was already
 * removed from the store, so close/delete paths disconnect first. */
const disconnectSshInstances = (sessions: Session[], ids: Iterable<string>) => {
  const targets = new Set(ids);
  for (const session of sessions) {
    if (targets.has(session.id) && session.type === 'ssh') {
      invoke('ssh_disconnect', { sessionId: session.id }).catch((error: unknown) => {
        console.warn(`[STORE] Failed to disconnect ${session.id}:`, error);
      });
    }
  }
};

export interface Folder {
  id: string;
  name: string;
  isCollapsed: boolean;
}

export interface Snippet {
  parameterized?: boolean;
  id: string;
  name: string;
  command: string;
}

export interface Workspace {
  id: string;
  name: string;
  /** Saved profiles in tab order; duplicates mean multiple instances. */
  configIds: string[];
  activeIndex: number;
  /** Indices into `configIds` shown in the terminal pane grid. */
  paneIndices: number[];
  /** Index into `paneIndices` that owns keyboard focus. */
  activePaneIndex: number;
  paneLayout: WorkspacePaneLayout;
  /** Draggable divider positions shared per grid axis. */
  paneSplitRatios: PaneSplitRatios;
  /** Epoch milliseconds when the layout snapshot was saved. */
  savedAt: number;
}

export interface RestoredWorkspace {
  tabIds: string[];
  activeIndex: number;
  paneIndices: number[];
  activePaneIndex: number;
  paneLayout: WorkspacePaneLayout;
  paneSplitRatios: PaneSplitRatios;
}

export interface ConnectionHistoryEntry {
  id: string;
  sessionId: string;
  sessionName: string;
  host?: string;
  status: 'connected' | 'failed' | 'disconnected';
  timestamp: number;
  message?: string;
}

interface SessionState {
  sessions: Session[];
  openTabs: string[]; // IDs of sessions currently open as tabs
  activeSessionId: string | null;
  isLoading: boolean;
  /** One-shot startup load; restores the last workspace when enabled. */
  initialize: () => Promise<RestoredWorkspace | null>;
  /** Guards `initialize` against re-entry (StrictMode double effects). */
  initialized: boolean;

  // Session CRUD
  addSession: (session: Session) => void;
  /** Insert or replace a session object without touching tabs or disk. */
  upsertSession: (session: Session) => void;
  updateSession: (id: string, updates: Partial<Session>) => void;
  deleteSession: (id: string) => void;
  deleteSessions: (ids: string[]) => void;
  updateSessionStatus: (id: string, status: SessionStatus, error?: string) => void;
  updateLastActivity: (id: string) => void;
  updateSessionHealth: (id: string, health: NonNullable<Session['health']>) => void;
  clearSessionHealth: (id: string) => void;
  updateSessionBell: (id: string, hasBell: boolean) => void;

  // Tab management
  setActiveSession: (id: string) => void;
  openTab: (id: string) => void;
  /** Activate an existing instance of `configId`, or open the config itself. */
  openConfig: (configId: string) => void;
  /** Open another independent connection from the same saved config. */
  openNewInstance: (configId: string) => void;
  closeTab: (id: string) => void;
  /** Remove a tab whose session keeps running in a detached window. */
  detachTab: (id: string) => void;
  reorderTabs: (ids: string[]) => void;
  shutdownAll: () => Promise<void>;

  // Folder Management
  folders: Folder[];
  addFolder: (name: string) => void;
  renameFolder: (id: string, name: string) => void;
  deleteFolder: (id: string) => void;
  toggleFolderCollapse: (id: string) => void;
  moveSessionToFolder: (sessionId: string, folderId: string | null) => void;
  moveSessionsToFolder: (ids: string[], folderId: string | null) => void;

  // Persistence
  loadSessions: () => Promise<void>;
  saveToDisk: () => Promise<void>;
  scheduleSave: () => void;
  flushPendingSave: () => Promise<void>;

  // Snippet Management
  snippets: Snippet[];
  addSnippet: (name: string, command: string, parameterized?: boolean) => void;
  updateSnippet: (id: string, updates: Partial<Snippet>) => void;
  deleteSnippet: (id: string) => void;

  // Workspace Management
  workspaces: Workspace[];
  /** Layout of the last session, for optional restore-on-launch. */
  lastWorkspace: Workspace | null;
  recordLastWorkspace: (workspace: Workspace | null) => void;
  /** Restore an arbitrary layout (saved workspace or last-session snapshot). */
  restoreLayout: (workspace: Workspace) => RestoredWorkspace | null;
  addWorkspace: (
    name: string,
    paneIndices?: number[],
    activePaneIndex?: number,
    paneLayout?: WorkspacePaneLayout,
    paneSplitRatios?: PaneSplitRatios,
  ) => void;
  renameWorkspace: (id: string, name: string) => void;
  /** Copy a workspace layout; returns the new workspace, or null if missing. */
  duplicateWorkspace: (id: string, name: string) => Workspace | null;
  deleteWorkspace: (id: string) => void;
  restoreWorkspace: (id: string) => RestoredWorkspace | null;

  // Connection History
  connectionHistory: ConnectionHistoryEntry[];
  recordConnection: (
    sessionId: string,
    status: ConnectionHistoryEntry['status'],
    message?: string,
  ) => void;
  clearConnectionHistory: () => void;
}

const STORAGE_PATH = 'sessions.bin';

interface PersistedAppData {
  schemaVersion: number;
  sessions: PersistedSession[];
  folders: Folder[];
  snippets: Snippet[];
  workspaces: Workspace[];
  connectionHistory: ConnectionHistoryEntry[];
  lastWorkspace?: Workspace | null;
}

type PersistedSession = Omit<Session, 'status'> & { status?: SessionStatus };

type StoredWorkspace = Partial<Workspace> & {
  sessionIds?: string[];
  activeSessionId?: string | null;
};

const derivedSavedAt = (id: string | undefined): number => {
  const match = id ? /^workspace-(\d+)$/.exec(id) : null;
  if (!match) return 0;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value >= 1_000_000_000_000 ? value : 0;
};

const normalizeSavedAt = (candidate: unknown, id: string | undefined): number => {
  if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
    return Math.trunc(candidate);
  }
  return derivedSavedAt(id);
};

const nextWorkspaceIdentity = (existing: readonly Workspace[]): { id: string; savedAt: number } => {
  const savedAt = Date.now();
  let stamp = savedAt;
  let id = `workspace-${stamp}`;
  while (existing.some((workspace) => workspace.id === id)) {
    stamp += 1;
    id = `workspace-${stamp}`;
  }
  return { id, savedAt };
};

const normalizeWorkspace = (workspace: StoredWorkspace): Workspace => {
  const configIds = workspace.configIds ?? workspace.sessionIds ?? [];
  const activeIndex = workspace.configIds
    ? (workspace.activeIndex ?? 0)
    : Math.max(configIds.indexOf(workspace.activeSessionId ?? ''), 0);
  const boundedActiveIndex = Math.min(Math.max(activeIndex, 0), Math.max(configIds.length - 1, 0));
  const paneIndices = normalizePaneIndices(
    workspace.paneIndices,
    configIds.length,
    boundedActiveIndex,
  );
  return {
    id: workspace.id ?? `workspace-${Date.now()}`,
    name: workspace.name ?? 'Workspace',
    configIds,
    activeIndex: boundedActiveIndex,
    paneIndices,
    activePaneIndex: normalizeActivePaneIndex(workspace.activePaneIndex, paneIndices.length),
    paneLayout: normalizePaneLayout(workspace.paneLayout, paneIndices.length),
    paneSplitRatios: normalizePaneSplitRatios(workspace.paneSplitRatios),
    savedAt: normalizeSavedAt(workspace.savedAt, workspace.id),
  };
};

export const useSessionStore = create<SessionState>((set, get) => ({
  sessions: [{ id: 'local', name: 'Local Terminal', type: 'local', status: 'connected' }],
  openTabs: ['local'],
  activeSessionId: 'local',
  isLoading: true,
  initialized: false,
  folders: [],
  snippets: [],
  workspaces: [],
  lastWorkspace: null,
  connectionHistory: [],

  addSession: (session) => {
    set((state) => ({
      sessions: [...state.sessions, session],
      openTabs: [...state.openTabs, session.id],
      activeSessionId: session.id,
    }));
    get().scheduleSave();
  },

  upsertSession: (session) => {
    set((state) => ({
      sessions: state.sessions.some((entry) => entry.id === session.id)
        ? state.sessions.map((entry) =>
            entry.id === session.id ? { ...entry, ...session } : entry,
          )
        : [...state.sessions, session],
    }));
  },

  updateSession: (id, updates) => {
    set((state) => ({
      sessions: state.sessions.map((s) => (s.id === id ? { ...s, ...updates } : s)),
    }));
    get().scheduleSave();
  },

  deleteSession: (id) => {
    get().deleteSessions([id]);
  },

  deleteSessions: (ids) => {
    const targets = new Set(ids.filter((id) => id && id !== 'local'));
    if (targets.size === 0) return;
    const current = get();
    const configIds = current.sessions
      .filter((session) => !session.ephemeral && targets.has(session.id))
      .map((session) => session.id);
    if (configIds.length === 0) return;
    const configIdSet = new Set(configIds);
    const removedIds = new Set(
      current.sessions
        .filter(
          (session) =>
            configIdSet.has(session.id) || (session.configId && configIdSet.has(session.configId)),
        )
        .map((session) => session.id),
    );
    for (const configId of configIds) removedIds.add(configId);
    disconnectSshInstances(current.sessions, removedIds);
    set((state) => {
      const newSessions = state.sessions.filter((session) => !removedIds.has(session.id));
      const newTabs = state.openTabs.filter((tabId) => !removedIds.has(tabId));
      const newActive =
        state.activeSessionId && removedIds.has(state.activeSessionId)
          ? newTabs[newTabs.length - 1] || 'local'
          : state.activeSessionId;
      return {
        sessions: newSessions,
        openTabs: newTabs,
        activeSessionId: newActive,
        workspaces: state.workspaces.map((workspace) =>
          configIds.reduce(
            (currentWorkspace, configId) => removeConfigFromPaneLayout(currentWorkspace, configId),
            workspace,
          ),
        ),
      };
    });
    get().scheduleSave();
  },

  updateSessionStatus: (id, status, error) =>
    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.id === id
          ? {
              ...s,
              status,
              error,
              lastActivity: Date.now(),
              health: status === 'connected' ? s.health : undefined,
              healthHistory: status === 'connected' ? s.healthHistory : undefined,
            }
          : s,
      ),
    })),

  updateLastActivity: (id) => {
    set((state) => ({
      sessions: state.sessions.map((s) => (s.id === id ? { ...s, lastActivity: Date.now() } : s)),
    }));
  },

  updateSessionHealth: (id, health) => {
    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.id === id && s.status === 'connected' && state.openTabs.includes(id)
          ? {
              ...s,
              health,
              healthHistory: [...(s.healthHistory ?? []), health].slice(-30),
            }
          : s,
      ),
    }));
  },

  clearSessionHealth: (id) => {
    set((state) => ({
      sessions: state.sessions.map((session) =>
        session.id === id ? { ...session, health: undefined, healthHistory: undefined } : session,
      ),
    }));
  },

  updateSessionBell: (id, hasBell) => {
    set((state) => ({
      sessions: state.sessions.map((session) =>
        session.id === id ? { ...session, hasBell } : session,
      ),
    }));
  },

  setActiveSession: (id) => {
    // Alias kept for interface compatibility — delegates to openTab logic
    const state = get();
    if (!state.openTabs.includes(id)) {
      set({
        sessions: state.sessions.map((session) =>
          session.id === id ? { ...session, hasBell: false } : session,
        ),
        openTabs: [...state.openTabs, id],
        activeSessionId: id,
      });
    } else {
      set({
        sessions: state.sessions.map((session) =>
          session.id === id ? { ...session, hasBell: false } : session,
        ),
        activeSessionId: id,
      });
    }
  },

  openTab: (id: string) => {
    const state = get();
    if (!state.openTabs.includes(id)) {
      set({
        sessions: state.sessions.map((session) =>
          session.id === id ? { ...session, hasBell: false } : session,
        ),
        openTabs: [...state.openTabs, id],
        activeSessionId: id,
      });
    } else {
      set({
        sessions: state.sessions.map((session) =>
          session.id === id ? { ...session, hasBell: false } : session,
        ),
        activeSessionId: id,
      });
    }
  },

  openConfig: (configId: string) => {
    const state = get();
    if (!state.sessions.some((session) => session.id === configId && !session.ephemeral)) {
      return;
    }
    const existing = state.openTabs.find((id) => {
      const session = state.sessions.find((entry) => entry.id === id);
      return session ? sessionBelongsToConfig(session, configId) : false;
    });
    if (existing) {
      get().setActiveSession(existing);
      return;
    }
    get().openTab(configId);
  },

  openNewInstance: (configId: string) => {
    const state = get();
    const config = state.sessions.find((session) => session.id === configId && !session.ephemeral);
    const alreadyOpen = state.openTabs.some((tabId) => {
      const tab = state.sessions.find((session) => session.id === tabId);
      return tab ? sessionBelongsToConfig(tab, configId) : false;
    });
    if (!config || config.type === 'local' || !alreadyOpen) {
      get().openConfig(configId);
      return;
    }
    const instance = createSessionInstance(config);
    set({
      sessions: [...state.sessions, instance],
      openTabs: [...state.openTabs, instance.id],
      activeSessionId: instance.id,
    });
  },

  // Folder Actions
  addFolder: (name) => {
    const id = `folder-${Date.now()}`;
    set((state) => ({
      folders: [...state.folders, { id, name, isCollapsed: false }],
    }));
    get().scheduleSave();
  },

  renameFolder: (id, name) => {
    set((state) => ({
      folders: state.folders.map((f) => (f.id === id ? { ...f, name } : f)),
    }));
    get().scheduleSave();
  },

  deleteFolder: (id) => {
    set((state) => ({
      folders: state.folders.filter((f) => f.id !== id),
      sessions: state.sessions.map((s) => (s.folderId === id ? { ...s, folderId: null } : s)),
    }));
    get().scheduleSave();
  },

  toggleFolderCollapse: (id) => {
    set((state) => ({
      folders: state.folders.map((f) => (f.id === id ? { ...f, isCollapsed: !f.isCollapsed } : f)),
    }));
    get().scheduleSave();
  },

  moveSessionToFolder: (sessionId, folderId) => {
    get().moveSessionsToFolder([sessionId], folderId);
  },

  moveSessionsToFolder: (ids, folderId) => {
    const targets = new Set(ids.filter((id) => id && id !== 'local'));
    if (targets.size === 0) return;
    const movable = get().sessions.some((session) => !session.ephemeral && targets.has(session.id));
    if (!movable) return;
    set((state) => ({
      sessions: state.sessions.map((session) =>
        !session.ephemeral && targets.has(session.id) ? { ...session, folderId } : session,
      ),
    }));
    get().scheduleSave();
  },

  closeTab: (id) => {
    const state = get();
    disconnectSshInstances(state.sessions, [id]);
    const idx = state.openTabs.indexOf(id);
    const newTabs = state.openTabs.filter((t) => t !== id);

    let newActive = state.activeSessionId;
    if (state.activeSessionId === id) {
      // Switch to the nearest tab
      if (newTabs.length > 0) {
        newActive = newTabs[Math.min(idx, newTabs.length - 1)];
      } else {
        newActive = null;
      }
    }

    const session = state.sessions.find((s) => s.id === id);
    if (session?.ephemeral) {
      // Runtime instances and quick-connect sessions leave no profile row.
      set({
        sessions: state.sessions.filter((s) => s.id !== id),
        openTabs: newTabs,
        activeSessionId: newActive,
      });
    } else if (session?.type === 'ssh') {
      set({
        sessions: state.sessions.map((s) =>
          s.id === id
            ? {
                ...s,
                status: 'disconnected' as SessionStatus,
                health: undefined,
                healthHistory: undefined,
              }
            : s,
        ),
        openTabs: newTabs,
        activeSessionId: newActive,
      });
    } else {
      set({ openTabs: newTabs, activeSessionId: newActive });
    }
  },

  detachTab: (id) => {
    const state = get();
    const idx = state.openTabs.indexOf(id);
    const newTabs = state.openTabs.filter((tab) => tab !== id);
    let newActive = state.activeSessionId;
    if (state.activeSessionId === id) {
      newActive = newTabs.length > 0 ? newTabs[Math.min(idx, newTabs.length - 1)] : null;
    }
    // The session row stays so the detached window can dock back; only the
    // tab goes away and the connection must not be torn down.
    set({
      sessions: state.sessions.map((session) =>
        session.id === id ? { ...session, hasBell: false } : session,
      ),
      openTabs: newTabs,
      activeSessionId: newActive,
    });
  },

  reorderTabs: (ids) => set({ openTabs: ids }),

  shutdownAll: async () => {
    const { openTabs, sessions } = get();
    // Disconnect every live SSH instance, including clones and quick connects.
    for (const id of openTabs) {
      const session = sessions.find((entry) => entry.id === id);
      if (session?.type !== 'ssh') continue;
      try {
        await (await import('@tauri-apps/api/core')).invoke('ssh_disconnect', { sessionId: id });
      } catch (err) {
        console.warn(`[STORE] Failed to disconnect ${id}:`, err);
      }
    }
    // Drop runtime instances and quick-connect rows; saved profiles remain.
    set((state) => ({
      sessions: state.sessions.filter((session) => !session.ephemeral),
      openTabs: ['local'],
      activeSessionId: 'local',
    }));

    // SFTP store resets automatically when activeSessionId changes in SftpSidebar
  },

  addSnippet: (name, command, parameterized = false) => {
    const id = `snippet-${Date.now()}`;
    set((state) => ({ snippets: [...state.snippets, { id, name, command, parameterized }] }));
    get().scheduleSave();
  },

  updateSnippet: (id, updates) => {
    set((state) => ({
      snippets: state.snippets.map((s) => (s.id === id ? { ...s, ...updates } : s)),
    }));
    get().scheduleSave();
  },

  deleteSnippet: (id) => {
    set((state) => ({ snippets: state.snippets.filter((s) => s.id !== id) }));
    get().scheduleSave();
  },

  addWorkspace: (name, paneIndices, activePaneIndex, paneLayout, paneSplitRatios) => {
    const { openTabs, activeSessionId, sessions, workspaces } = get();
    const configIds = openTabs.map((tabId) => {
      const session = sessions.find((entry) => entry.id === tabId);
      return session ? sessionConfigId(session) : tabId;
    });
    const activeIndex = Math.max(openTabs.indexOf(activeSessionId ?? ''), 0);
    const boundedActiveIndex = Math.min(activeIndex, Math.max(configIds.length - 1, 0));
    const normalizedPanes = normalizePaneIndices(paneIndices, configIds.length, boundedActiveIndex);
    const { id, savedAt } = nextWorkspaceIdentity(workspaces);
    set((state) => ({
      workspaces: [
        ...state.workspaces,
        {
          id,
          name,
          configIds,
          activeIndex: boundedActiveIndex,
          paneIndices: normalizedPanes,
          activePaneIndex: normalizeActivePaneIndex(activePaneIndex, normalizedPanes.length),
          paneLayout: normalizePaneLayout(paneLayout, normalizedPanes.length),
          paneSplitRatios: normalizePaneSplitRatios(paneSplitRatios),
          savedAt,
        },
      ],
    }));
    get().scheduleSave();
  },

  renameWorkspace: (id, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const existing = get().workspaces.find((workspace) => workspace.id === id);
    if (!existing || existing.name === trimmed) return;
    set((state) => ({
      workspaces: state.workspaces.map((workspace) =>
        workspace.id === id ? { ...workspace, name: trimmed } : workspace,
      ),
    }));
    get().scheduleSave();
  },

  duplicateWorkspace: (id, name) => {
    const state = get();
    const source = state.workspaces.find((workspace) => workspace.id === id);
    if (!source) return null;
    const { id: newId, savedAt } = nextWorkspaceIdentity(state.workspaces);
    const copy: Workspace = {
      ...source,
      id: newId,
      name: name.trim() || `${source.name} (copy)`,
      configIds: [...source.configIds],
      paneIndices: [...source.paneIndices],
      paneSplitRatios: { ...source.paneSplitRatios },
      savedAt,
    };
    set({ workspaces: [...state.workspaces, copy] });
    get().scheduleSave();
    return copy;
  },

  deleteWorkspace: (id) => {
    set((state) => ({ workspaces: state.workspaces.filter((workspace) => workspace.id !== id) }));
    get().scheduleSave();
  },

  restoreWorkspace: (id) => {
    const workspace = get().workspaces.find((item) => item.id === id);
    if (!workspace) return null;
    for (const tabId of [...get().openTabs]) {
      get().closeTab(tabId);
    }
    const restored = get().restoreLayout(workspace);
    if (!restored) return null;
    for (const tabId of restored.tabIds) {
      if (tabId !== 'local') markManualConnect(tabId);
    }
    return restored;
  },

  restoreLayout: (workspace) => {
    const state = get();

    const restoredSessions: Session[] = [];
    const restoredTabs: string[] = [];
    const configTabs: (string | null)[] = [];
    const openedConfigs = new Set<string>();
    for (const configId of workspace.configIds) {
      const config = state.sessions.find(
        (session) => session.id === configId && !session.ephemeral,
      );
      if (configId === 'local' || config?.type === 'local') {
        if (!openedConfigs.has('local')) {
          openedConfigs.add('local');
          restoredTabs.push('local');
        }
        configTabs.push('local');
        continue;
      }
      if (!config) {
        configTabs.push(null);
        continue;
      }
      if (!openedConfigs.has(configId)) {
        openedConfigs.add(configId);
        restoredTabs.push(config.id);
        configTabs.push(config.id);
        continue;
      }
      const instance = createSessionInstance(config);
      restoredSessions.push(instance);
      restoredTabs.push(instance.id);
      configTabs.push(instance.id);
    }

    const tabs = restoredTabs.length ? restoredTabs : ['local'];
    const activeIndex = Math.min(Math.max(workspace.activeIndex, 0), tabs.length - 1);
    const mappedPanes = workspace.paneIndices
      .map((index) => configTabs[index])
      .filter((tabId): tabId is string => Boolean(tabId))
      .map((tabId) => tabs.indexOf(tabId))
      .filter((index) => index >= 0);
    const paneIndices = normalizePaneIndices(mappedPanes, tabs.length, activeIndex);
    let activePaneIndex = mappedPanes.indexOf(activeIndex);
    if (activePaneIndex < 0) activePaneIndex = workspace.activePaneIndex;
    activePaneIndex = normalizeActivePaneIndex(activePaneIndex, paneIndices.length);
    const paneLayout = normalizePaneLayout(workspace.paneLayout, paneIndices.length);
    const paneSplitRatios = normalizePaneSplitRatios(workspace.paneSplitRatios);

    disconnectSshInstances(
      state.sessions,
      state.sessions
        .filter((session) => session.ephemeral && !tabs.includes(session.id))
        .map((session) => session.id),
    );
    set((current) => ({
      sessions: [
        ...current.sessions.filter((session) => !session.ephemeral || tabs.includes(session.id)),
        ...restoredSessions,
      ],
      openTabs: tabs,
      activeSessionId: tabs[activeIndex],
    }));
    return { tabIds: tabs, activeIndex, paneIndices, activePaneIndex, paneLayout, paneSplitRatios };
  },

  recordLastWorkspace: (workspace) => {
    set({ lastWorkspace: workspace });
    get().scheduleSave();
  },

  recordConnection: (sessionId, status, message) => {
    const sessions = get().sessions;
    const session = sessions.find((item) => item.id === sessionId);
    if (!session) return;
    const config = session.configId
      ? sessions.find((item) => item.id === session.configId && !item.ephemeral)
      : session;
    const entry: ConnectionHistoryEntry = {
      id: `history-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sessionId: config?.id ?? sessionId,
      sessionName: config?.name ?? session.name,
      host: config?.host ?? session.host,
      status,
      timestamp: Date.now(),
      message,
    };
    set((state) => ({ connectionHistory: [entry, ...state.connectionHistory].slice(0, 200) }));
    get().scheduleSave();
  },

  clearConnectionHistory: () => {
    set({ connectionHistory: [] });
    get().scheduleSave();
  },

  initialize: async () => {
    if (get().initialized) return null;
    set({ initialized: true });
    await get().loadSessions();
    if (typeof localStorage === 'undefined' || localStorage.getItem('restore-workspace') !== '1') {
      return null;
    }
    const snapshot = get().lastWorkspace;
    if (!snapshot || snapshot.configIds.length === 0) return null;
    const restored = get().restoreLayout(snapshot);
    if (!restored) return null;
    for (const tabId of restored.tabIds) {
      if (tabId !== 'local') markManualConnect(tabId);
    }
    return restored;
  },

  loadSessions: async () => {
    try {
      const persisted = await invoke<PersistedAppData | null>('load_app_data');
      let savedSessions: PersistedSession[];
      let savedFolders: Folder[];
      let savedSnippets: Snippet[];
      let savedWorkspaces: Workspace[];
      let savedHistory: ConnectionHistoryEntry[];
      let savedLastWorkspace: Workspace | null = null;

      if (persisted) {
        savedSessions = persisted.sessions;
        savedFolders = persisted.folders;
        savedSnippets = persisted.snippets;
        savedWorkspaces = persisted.workspaces;
        savedHistory = persisted.connectionHistory;
        savedLastWorkspace = persisted.lastWorkspace
          ? normalizeWorkspace(persisted.lastWorkspace)
          : null;
      } else {
        const legacyStore = await load(STORAGE_PATH);
        savedSessions = (await legacyStore.get<Session[]>('sessions')) || [];
        savedFolders = (await legacyStore.get<Folder[]>('folders')) || [];
        savedSnippets = (await legacyStore.get<Snippet[]>('snippets')) || [];
        savedWorkspaces = (await legacyStore.get<Workspace[]>('workspaces')) || [];
        savedHistory = (await legacyStore.get<ConnectionHistoryEntry[]>('connectionHistory')) || [];
      }

      savedWorkspaces = (savedWorkspaces as StoredWorkspace[]).map(normalizeWorkspace);

      const local: Session = {
        id: 'local',
        name: 'Local Terminal',
        type: 'local',
        status: 'connected',
      };

      // Filter out any existing 'local' session from disk to prevent duplicates
      const legacyCredentials = savedSessions
        .filter((session) => session.password)
        .map((session) => ({ id: session.id, password: session.password! }));
      const filteredSaved = savedSessions
        .filter((s) => s.id !== 'local')
        .map(({ password, ...session }) => ({
          ...session,
          savePassword: password ? true : session.savePassword,
          status: 'disconnected' as SessionStatus,
        }));

      set({
        sessions: [local, ...filteredSaved],
        folders: savedFolders,
        snippets: savedSnippets,
        workspaces: savedWorkspaces,
        lastWorkspace: savedLastWorkspace,
        connectionHistory: savedHistory,
        openTabs: ['local'],
        activeSessionId: 'local',
        isLoading: false,
      });

      if (!persisted) {
        await get().saveToDisk();
      }

      // Legacy plaintext credential migration is best-effort and must never
      // block the session list from becoming usable.
      if (legacyCredentials.length) {
        void (async () => {
          const unlocked = await useCredentialStore.getState().unlock();
          if (!unlocked) return;
          for (const credential of legacyCredentials) {
            try {
              await useCredentialStore
                .getState()
                .saveCredential(credential.id, credential.password);
            } catch (err) {
              console.error(`[STORE] Migration failed for session ${credential.id}:`, err);
              return;
            }
          }
          await get().saveToDisk();
        })();
      }
    } catch (err) {
      console.error('Failed to load sessions:', err);
      // Fallback to defaults
      set({
        sessions: [{ id: 'local', name: 'Local Terminal', type: 'local', status: 'connected' }],
        folders: [],
        snippets: [],
        workspaces: [],
        connectionHistory: [],
        isLoading: false,
      });
    }
  },

  saveToDisk: async () => {
    try {
      const state = get();
      const toSave = state.sessions
        .filter((session) => !session.ephemeral)
        .map(
          ({
            status: _status,
            error: _error,
            lastActivity: _lastActivity,
            password: _password,
            hasBell: _hasBell,
            health: _health,
            healthHistory: _healthHistory,
            configId: _configId,
            ...s
          }) => s,
        );
      await invoke('save_app_data', {
        document: {
          schemaVersion: 5,
          sessions: toSave,
          folders: state.folders,
          snippets: state.snippets,
          workspaces: state.workspaces,
          connectionHistory: state.connectionHistory,
          lastWorkspace: state.lastWorkspace,
        } satisfies PersistedAppData,
      });
    } catch (err) {
      console.error('[STORE] Failed to save sessions:', err);
    }
  },

  // Coalesce rapid mutations into one disk write. Every folder/tag/rename
  // edit used to enqueue its own full-document save; the backend write path
  // is serialized, so bursts made the last save wait in line.
  scheduleSave: () => {
    if (saveTimer !== null) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void get().saveToDisk();
    }, SAVE_DEBOUNCE_MS);
  },

  // Force a pending debounced write to run now (used before the app hides).
  flushPendingSave: async () => {
    if (saveTimer === null) {
      await get().saveToDisk();
      return;
    }
    clearTimeout(saveTimer);
    saveTimer = null;
    await get().saveToDisk();
  },
}));

const SAVE_DEBOUNCE_MS = 300;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

// Persist any pending debounced write when the webview loses forward
// visibility (window close, minimize, focus loss), so the last edits are
// never lost because a 300 ms timer never fired.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void useSessionStore.getState().flushPendingSave();
    }
  });
}
