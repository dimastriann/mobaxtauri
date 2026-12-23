import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { Flex, Box, Text } from '@chakra-ui/react';
import {
  LuPlus,
  LuPencil,
  LuX,
  LuFolderPlus,
  LuFolderTree,
  LuCode,
  LuTag,
  LuCopy,
  LuDownload,
  LuScissors,
  LuClipboard,
  LuMousePointer2,
  LuTerminal,
  LuMonitor,
  LuLayoutDashboard,
  LuStethoscope,
  LuSettings,
} from 'react-icons/lu';
import TerminalContainer from './components/Terminal';
import Dashboard from './components/Dashboard';
import SftpWorkspace from './components/SftpWorkspace';
import TabBar from './components/TabBar';
import Sidebar from './components/Sidebar';
import TitleBar from './components/TitleBar';
import HealthBar from './components/HealthBar';
import StatusBar from './components/StatusBar';
import { useAppearancePrefsStore } from './store/useAppearancePrefsStore';
import { useCommandHistoryStore } from './store/useCommandHistoryStore';
import NewSessionModal from './components/NewSessionModal';
import PromptModal from './components/PromptModal';
import SettingsModal from './components/SettingsModal';
import ConnectionDiagnosticsModal from './components/ConnectionDiagnosticsModal';
import CommandPalette from './components/CommandPalette';
import WorkspacesDrawer from './components/WorkspacesDrawer';
import CommandHistoryModal from './components/CommandHistoryModal';
import { useExportImport } from './hooks/useExportImport';
import { useIdleLock } from './hooks/useIdleLock';
import { useSftpTransferEvents } from './hooks/useSftpTransferEvents';
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from './components/ContextMenu';
import {
  findOpenInstanceId,
  Session,
  sessionConfigId,
  useSessionStore,
} from './store/useSessionStore';
import { useTerminalAppearanceStore } from './store/useTerminalAppearanceStore';
import { useCredentialStore } from './store/useCredentialStore';
import {
  DEFAULT_PANE_SPLIT_RATIOS,
  MAX_WORKSPACE_PANES,
  normalizePaneLayout,
  normalizeRuntimePanes,
  paneOrderedTabs,
  type PaneSplitRatios,
  type WorkspacePaneLayout,
} from './utils/workspacePanes';
import { useTranslation } from './store/useLocaleStore';
import { workspaceView } from './utils/workspaceLibrary';
import { invoke } from '@tauri-apps/api/core';
import { ask } from '@tauri-apps/plugin-dialog';
import { emit, listen } from '@tauri-apps/api/event';
import { consumeDetached, markDetached, markPendingAttach } from './utils/detachedSessions';
import { loadDetachedGeometry, saveDetachedGeometry } from './utils/detachedGeometry';
import { setSafeMode } from './utils/runtimeMode';
import {
  getSshConnectionTimeoutSeconds,
  SSH_HEALTH_EVENT,
  type SshConnectRequest,
  type SshHealthEvent,
} from './types/ssh';
import type { StartupReport } from './types/startup';
import { localProfileShortName, parseShellArgs, type LocalShellOption } from './utils/localShell';
import { readText, writeText } from '@tauri-apps/plugin-clipboard-manager';
import { insertIntoTerminal } from './utils/terminalInsert';
import {
  KeyboardShortcuts,
  loadKeyboardShortcuts,
  matchesShortcut,
  SHORTCUTS_CHANGED_EVENT,
} from './utils/keyboardShortcuts';

type SidebarMenuType = 'folder' | 'session' | 'empty' | 'snippet' | 'input' | 'import';

const createQuickSessionId = () => `quick-${Date.now()}`;

interface PromptConfig {
  title: string;
  fields: { key: string; label: string; placeholder?: string }[];
  onConfirm: (values: Record<string, string>) => void;
}

function App() {
  const { t } = useTranslation();
  useIdleLock();
  useSftpTransferEvents();
  const [isModalOpen, setModalOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<Session | undefined>(undefined);
  const [duplicateSource, setDuplicateSource] = useState<Session | undefined>(undefined);
  const sessions = useSessionStore((state) => state.sessions);
  const snippets = useSessionStore((state) => state.snippets);
  const workspaces = useSessionStore((state) => state.workspaces);
  const activeSessionId = useSessionStore((state) => state.activeSessionId);
  const openTabs = useSessionStore((state) => state.openTabs);
  const openNewInstance = useSessionStore((state) => state.openNewInstance);
  const closeTab = useSessionStore((state) => state.closeTab);
  const deleteSessions = useSessionStore((state) => state.deleteSessions);
  const updateSession = useSessionStore((state) => state.updateSession);
  const initialize = useSessionStore((state) => state.initialize);
  const addFolder = useSessionStore((state) => state.addFolder);
  const renameFolder = useSessionStore((state) => state.renameFolder);
  const deleteFolder = useSessionStore((state) => state.deleteFolder);
  const addSnippet = useSessionStore((state) => state.addSnippet);
  const updateSnippet = useSessionStore((state) => state.updateSnippet);
  const deleteSnippet = useSessionStore((state) => state.deleteSnippet);
  const addWorkspace = useSessionStore((state) => state.addWorkspace);
  const restoreWorkspace = useSessionStore((state) => state.restoreWorkspace);

  const showStatusBar = useAppearancePrefsStore((state) => state.showStatusBar);
  const [sidebarTab, setSidebarTab] = useState<'sessions' | 'sftp' | 'snippets' | 'tunnels'>(
    'sessions',
  );

  // Quick-connect autocomplete from saved SSH profiles.
  const quickConnectSuggestions = useMemo(() => {
    const seen = new Set<string>();
    for (const session of sessions) {
      if (session.type !== 'ssh' || !session.host || !session.user) continue;
      seen.add(`${session.user}@${session.host}:${session.port || 22}`);
    }
    return [...seen].slice(0, 10);
  }, [sessions]);
  const [mainView, setMainView] = useState<'dashboard' | 'terminals' | 'files'>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [diagnosticsSession, setDiagnosticsSession] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [workspacesOpen, setWorkspacesOpen] = useState(false);
  const [commandHistoryOpen, setCommandHistoryOpen] = useState(false);
  const [shortcuts, setShortcuts] = useState<KeyboardShortcuts>(loadKeyboardShortcuts);
  const [paneSessionIds, setPaneSessionIds] = useState<string[]>([]);
  const [paneLayout, setPaneLayout] = useState<WorkspacePaneLayout>('columns');
  const [paneSplitRatios, setPaneSplitRatios] =
    useState<PaneSplitRatios>(DEFAULT_PANE_SPLIT_RATIOS);
  const [broadcastInput, setBroadcastInput] = useState(false);
  const [paneSyncSource, setPaneSyncSource] = useState({ openTabs, activeSessionId });

  const [sidebarMenu, setSidebarMenu] = useState<{
    x: number;
    y: number;
    type: SidebarMenuType;
    id?: string;
    name?: string;
    command?: string;
  } | null>(null);

  const [promptConfig, setPromptConfig] = useState<PromptConfig | null>(null);
  const [quickConnectStr, setQuickConnectStr] = useState('');
  const quickConnectRef = useRef<HTMLInputElement>(null);
  const {
    handleImportJSON,
    handleImportSSHConfig,
    handleImportMobaXterm,
    handleExportSession,
    handleExportFolder,
  } = useExportImport();

  // ── Connection Logic ───────────────────────────────────────
  const activateTerminalSession = useCallback((sessionId: string) => {
    const current = useSessionStore.getState();
    setPaneSessionIds((panes) => {
      const visible = panes
        .filter((id) => current.openTabs.includes(id))
        .slice(0, MAX_WORKSPACE_PANES);
      if (visible.includes(sessionId)) return visible;
      if (visible.length === 0) return [sessionId];
      const activeIndex = visible.indexOf(current.activeSessionId ?? sessionId);
      visible[activeIndex >= 0 ? activeIndex : visible.length - 1] = sessionId;
      return visible;
    });
    current.setActiveSession(sessionId);
  }, []);

  // Move a connected SSH tab into its own window; the backend session stays
  // alive because the unmounting terminal consumes the detach mark instead of
  // disconnecting.
  const handleDetachSession = useCallback(async (sessionId: string) => {
    const session = useSessionStore.getState().sessions.find((entry) => entry.id === sessionId);
    if (!session || session.type !== 'ssh') return;
    const geometry = loadDetachedGeometry(sessionConfigId(session));
    markDetached(sessionId);
    try {
      await invoke('ssh_detach_window', {
        sessionId,
        title: session.name,
        width: geometry?.width ?? null,
        height: geometry?.height ?? null,
        x: geometry?.x ?? null,
        y: geometry?.y ?? null,
      });
    } catch (error) {
      consumeDetached(sessionId);
      console.error('Failed to detach session', error);
      return;
    }
    useSessionStore.getState().detachTab(sessionId);
  }, []);

  // Remember how the user left a pop-out window so the next detach of the
  // same profile opens at the same size and position.
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    listen<{ configId: string; width: number; height: number; x?: number; y?: number }>(
      'detached-geometry',
      (event) => {
        saveDetachedGeometry(event.payload.configId, event.payload);
      },
    ).then((dispose) => {
      unlisten = dispose;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  // A detached window can hand its session back; reopen the tab and let the
  // mounting terminal attach to the live backend session.
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    listen<string>('detached-dock', (event) => {
      const sessionId = event.payload;
      const state = useSessionStore.getState();
      if (!state.sessions.some((entry) => entry.id === sessionId)) return;
      markPendingAttach(sessionId);
      state.openTab(sessionId);
    }).then((dispose) => {
      unlisten = dispose;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  // Local terminal profiles: open a fresh ephemeral local tab for a detected
  // shell profile or a custom executable.
  const openLocalSession = useCallback(
    (shell: LocalShellOption) => {
      const state = useSessionStore.getState();
      const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const name =
        shell.kind === 'wsl'
          ? `WSL · ${shell.id.replace(/^wsl:/, '')}`
          : shell.kind === 'auto'
            ? t('terminal.localTerminal')
            : `Local · ${localProfileShortName(shell)}`;
      state.upsertSession({
        id,
        name,
        type: 'local',
        status: 'disconnected',
        ephemeral: true,
        localShell:
          shell.kind === 'custom'
            ? { program: shell.program, args: shell.args }
            : { id: shell.id, args: shell.args },
      });
      setMainView('terminals');
      activateTerminalSession(id);
    },
    [activateTerminalSession, t],
  );

  const handleOpenLocalProfile = useCallback(
    (profile: LocalShellOption) => openLocalSession(profile),
    [openLocalSession],
  );

  const handleCustomLocalShell = useCallback(() => {
    setPromptConfig({
      title: t('localMenu.customTitle'),
      fields: [
        {
          key: 'program',
          label: t('localMenu.customProgram'),
          placeholder: 'C:\\Program Files\\Git\\bin\\bash.exe',
        },
        {
          key: 'args',
          label: t('localMenu.customArgs'),
          placeholder: '--login -i',
        },
      ],
      onConfirm: ({ program, args }) => {
        const trimmed = (program ?? '').trim();
        if (!trimmed) return;
        openLocalSession({
          id: 'custom',
          kind: 'custom',
          program: trimmed,
          args: parseShellArgs(args ?? ''),
        });
      },
    });
  }, [openLocalSession, t]);

  const handleQuickConnect = async (
    e: React.KeyboardEvent<HTMLInputElement>,
    valueOverride?: string,
  ) => {
    if (e.key === 'Enter') {
      const str = (valueOverride ?? quickConnectStr).trim();
      if (!str) return;

      const match = str.match(/^([^@]+)@([^:]+)(?::(\d+))?$/);
      if (!match) {
        alert(t('app.invalidQuickConnect'));
        return;
      }

      const user = match[1];
      const host = match[2];
      const port = match[3] ? parseInt(match[3], 10) : 22;
      const sessionId = createQuickSessionId();

      useSessionStore.getState().addSession({
        id: sessionId,
        name: `${user}@${host}`,
        type: 'ssh',
        host,
        user,
        port,
        status: 'connecting',
        ephemeral: true,
      });

      if (mainView === 'dashboard') {
        setMainView('terminals');
      }
      activateTerminalSession(sessionId);

      try {
        await invoke('ssh_connect', {
          request: {
            sessionId,
            host,
            port,
            user,
            password: null,
            privateKeyPath: null,
            useSavedCredential: false,
            connectionTimeoutSecs: getSshConnectionTimeoutSeconds(),
          } satisfies SshConnectRequest,
        });
        useSessionStore.getState().updateSessionStatus(sessionId, 'connected');
        setQuickConnectStr('');

        // Detect OS
        try {
          const detectedOs = await invoke<string>('ssh_detect_os', { sessionId });
          useSessionStore.getState().updateSession(sessionId, { os: detectedOs });
        } catch (osErr) {
          console.warn('OS detection failed:', osErr);
        }
      } catch (err) {
        useSessionStore.getState().updateSessionStatus(sessionId, 'error', String(err));
      }
    }
  };

  const handleConnectSession = (session: Session) => {
    setMainView('terminals');
    const state = useSessionStore.getState();
    const existing = findOpenInstanceId(state.sessions, state.openTabs, session.id);
    if (existing) {
      activateTerminalSession(existing);
      return;
    }
    state.openTab(session.id);
    activateTerminalSession(session.id);
  };

  // ── Context Menu Handlers ──────────────────────────────────
  const handleInputContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setSidebarMenu({ x: e.clientX, y: e.clientY, type: 'input' });
  };

  const onSidebarContextMenu = (
    e: React.MouseEvent,
    type: 'folder' | 'session' | 'empty' | 'snippet' | 'input' | 'import',
    id?: string,
    name?: string,
    command?: string,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setSidebarMenu({ x: e.clientX, y: e.clientY, type, id, name, command });
  };

  const handleCopy = async () => {
    const el = quickConnectRef.current;
    if (!el) return;
    const selectedText = el.value.substring(el.selectionStart ?? 0, el.selectionEnd ?? 0);
    if (selectedText) await writeText(selectedText);
    setSidebarMenu(null);
  };

  const handleCut = async () => {
    const el = quickConnectRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const selectedText = el.value.substring(start, end);
    if (selectedText) {
      await writeText(selectedText);
      setQuickConnectStr(el.value.substring(0, start) + el.value.substring(end));
    }
    setSidebarMenu(null);
  };

  const handlePaste = async () => {
    const el = quickConnectRef.current;
    if (!el) return;
    try {
      const text = await readText();
      if (text) {
        const start = el.selectionStart ?? 0;
        const end = el.selectionEnd ?? 0;
        setQuickConnectStr(el.value.substring(0, start) + text + el.value.substring(end));
        setTimeout(() => {
          el.focus();
          el.setSelectionRange(start + text.length, start + text.length);
        }, 0);
      }
    } catch (err) {
      console.error('Paste failed:', err);
    }
    setSidebarMenu(null);
  };

  const handleSelectAll = () => {
    const el = quickConnectRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(0, el.value.length);
    setSidebarMenu(null);
  };

  // ── Effects ────────────────────────────────────────────────
  // Re-apply the user's saved health polling interval on startup; the
  // backend only keeps it in memory between runs.
  // Load the terminal theme catalogue once so terminals paint with the
  // selected scheme as soon as they mount.
  useEffect(() => {
    void useTerminalAppearanceStore.getState().fetchThemes();
    void useCommandHistoryStore.getState().loadStatus();
  }, []);

  useEffect(() => {
    const seconds = Number(localStorage.getItem('health-interval') ?? '5');
    if (Number.isFinite(seconds) && seconds > 0) {
      void invoke('set_health_interval', { seconds }).catch(() => {});
    }
    // Re-apply the idle-session close timeout (stored in minutes).
    const idleMinutes = Number(localStorage.getItem('ssh-idle-timeout') ?? '0');
    if (Number.isFinite(idleMinutes) && idleMinutes > 0) {
      void invoke('ssh_set_idle_timeout', { seconds: idleMinutes * 60 }).catch(() => {});
    }
  }, []);

  // Startup beacon: surface a launch that died before the UI mounted, then
  // mark this launch as complete.
  const [startupReport, setStartupReport] = useState<StartupReport | null>(null);
  const [safeMode, setSafeModeActive] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void invoke<StartupReport | null>('startup_report')
      .then((report) => {
        if (!cancelled && report) setStartupReport(report);
      })
      .catch(() => {});
    void invoke<boolean>('startup_safe_mode')
      .then((enabled) => {
        if (cancelled || !enabled) return;
        setSafeMode(true);
        setSafeModeActive(true);
      })
      .catch(() => {});
    void invoke('startup_phase', { phase: 'ready' }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // The backend blocks window close while SSH sessions are live and emits
  // this event; confirm before quitting so sessions are not dropped silently.
  useEffect(() => {
    let dialogOpen = false;
    let unlisten: (() => void) | null = null;
    listen('app-close-requested', async () => {
      if (dialogOpen) return;
      dialogOpen = true;
      try {
        const confirmed = await ask(t('app.closeConfirm'), {
          title: t('app.activeSessionsTitle'),
          kind: 'warning',
          okLabel: t('app.close'),
          cancelLabel: t('app.stay'),
        });
        if (confirmed) {
          await invoke('quit_app');
        }
      } catch (error) {
        console.error('Close confirmation failed', error);
      } finally {
        dialogOpen = false;
      }
    }).then((dispose) => {
      unlisten = dispose;
    });
    return () => {
      unlisten?.();
    };
  }, [t]);

  useEffect(() => {
    const handleGlobalClick = () => setSidebarMenu(null);
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, []);

  useEffect(() => {
    const updateShortcuts = (event: Event) =>
      setShortcuts((event as CustomEvent<KeyboardShortcuts>).detail);
    window.addEventListener(SHORTCUTS_CHANGED_EVENT, updateShortcuts);
    return () => window.removeEventListener(SHORTCUTS_CHANGED_EVENT, updateShortcuts);
  }, []);

  const handleNewSession = useCallback(() => {
    setEditingSession(undefined);
    setDuplicateSource(undefined);
    setModalOpen(true);
  }, []);

  useEffect(() => {
    const handleShortcut = async (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditing = target?.matches('input, textarea, select, [contenteditable="true"]');
      if (
        isEditing &&
        !matchesShortcut(event, shortcuts.commandPalette) &&
        !matchesShortcut(event, shortcuts.commandHistory)
      )
        return;

      const action = (Object.keys(shortcuts) as (keyof KeyboardShortcuts)[]).find((key) =>
        matchesShortcut(event, shortcuts[key]),
      );
      if (!action) return;
      event.preventDefault();

      if (action === 'commandPalette') setCommandPaletteOpen((open) => !open);
      else if (action === 'commandHistory') setCommandHistoryOpen((open) => !open);
      else if (action === 'newSession') handleNewSession();
      else if (action === 'settings') setSettingsOpen(true);
      else if (action === 'workspaces') setWorkspacesOpen((open) => !open);
      else if (action === 'sessionSearch') {
        setMainView('terminals');
        setSidebarCollapsed(false);
        setSidebarTab('sessions');
        setTimeout(() => window.dispatchEvent(new Event('focus-session-search')), 0);
      } else if (action === 'closeTab' && activeSessionId) {
        const session = sessions.find((item) => item.id === activeSessionId);
        if (
          session?.type === 'ssh' &&
          session.status === 'connected' &&
          !(await ask(`Disconnect "${session.name}" and close the tab?`, {
            title: t('tabs.closeTitle'),
            kind: 'warning',
          }))
        )
          return;
        closeTab(activeSessionId);
      } else if ((action === 'nextTab' || action === 'previousTab') && openTabs.length > 1) {
        const currentIndex = Math.max(openTabs.indexOf(activeSessionId ?? ''), 0);
        const offset = action === 'nextTab' ? 1 : -1;
        const nextIndex = (currentIndex + offset + openTabs.length) % openTabs.length;
        activateTerminalSession(openTabs[nextIndex]);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [
    shortcuts,
    activeSessionId,
    sessions,
    openTabs,
    closeTab,
    activateTerminalSession,
    handleNewSession,
    t,
  ]);

  useEffect(() => {
    void initialize().then((restored) => {
      if (!restored) return;
      const panes = restored.paneIndices
        .map((index) => restored.tabIds[index])
        .filter((id): id is string => Boolean(id));
      setPaneSessionIds(panes.length ? panes : [restored.tabIds[restored.activeIndex]]);
      setPaneLayout(restored.paneLayout);
      setPaneSplitRatios(restored.paneSplitRatios);
    });
  }, [initialize]);

  // Remember the live layout so the optional restore-on-launch setting can
  // rebuild it. Skipped until sessions load, and a bare boot state never
  // overwrites a richer snapshot.
  useEffect(() => {
    const state = useSessionStore.getState();
    if (state.isLoading) return;
    if (
      openTabs.length === 1 &&
      openTabs[0] === 'local' &&
      (state.lastWorkspace?.configIds.length ?? 0) > 1
    ) {
      return;
    }
    const configIds = openTabs.map((tabId) => {
      const session = state.sessions.find((entry) => entry.id === tabId);
      return session ? sessionConfigId(session) : tabId;
    });
    const paneIndices = paneSessionIds
      .map((tabId) => openTabs.indexOf(tabId))
      .filter((index) => index >= 0);
    const activeIndex = Math.max(openTabs.indexOf(activeSessionId ?? ''), 0);
    const activePaneIndex = Math.max(paneIndices.indexOf(activeIndex), 0);
    state.recordLastWorkspace({
      id: 'last-workspace',
      name: 'Last workspace',
      configIds,
      activeIndex,
      paneIndices,
      activePaneIndex,
      paneLayout: normalizePaneLayout(paneLayout, paneSessionIds.length),
      paneSplitRatios,
      savedAt: Date.now(),
    });
  }, [openTabs, paneSessionIds, activeSessionId, paneLayout, paneSplitRatios]);

  // Keep the pane grid aligned with open tabs and the active session. This
  // renders the sync rather than scheduling an effect, so a closed tab never
  // leaves a stale pane for a frame.
  if (paneSyncSource.openTabs !== openTabs || paneSyncSource.activeSessionId !== activeSessionId) {
    setPaneSyncSource({ openTabs, activeSessionId });
    setPaneSessionIds((current) => {
      const next = normalizeRuntimePanes(current, openTabs, activeSessionId);
      if (next.length === current.length && next.every((id, index) => id === current[index])) {
        return current;
      }
      return next;
    });
  }
  const effectivePaneLayout = normalizePaneLayout(paneLayout, paneSessionIds.length);
  if (broadcastInput && paneSessionIds.length < 2) {
    setBroadcastInput(false);
  }

  // While a split layout is active the tab strip mirrors the pane positions:
  // pane N's tab sits at strip position N and paneless tabs trail after.
  // Single-pane keeps the plain open order (clicking tabs would jump them).
  const orderedTabIds =
    paneSessionIds.length > 1 ? paneOrderedTabs(openTabs, paneSessionIds) : openTabs;
  const orderedTabKey = orderedTabIds.join('\u0000');
  useEffect(() => {
    const current = useSessionStore.getState().openTabs;
    if (current.join('\u0000') !== orderedTabKey) {
      useSessionStore.getState().reorderTabs(orderedTabIds);
    }
    // orderedTabKey fully identifies the target order.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderedTabKey]);

  useEffect(() => {
    const unlisten = listen<SshHealthEvent>(SSH_HEALTH_EVENT, ({ payload }) => {
      if (payload.health) {
        useSessionStore.getState().updateSessionHealth(payload.sessionId, payload.health);
      } else {
        useSessionStore.getState().clearSessionHealth(payload.sessionId);
      }
    });

    return () => {
      unlisten.then((dispose) => dispose());
    };
  }, []);

  // ── UI Handlers ─────────────────────────────────────────────────
  const handleAddFolder = () => {
    setPromptConfig({
      title: t('app.newFolderTitle'),
      fields: [
        { key: 'name', label: t('app.folderName'), placeholder: t('app.folderPlaceholder') },
      ],
      onConfirm: ({ name }) => addFolder(name),
    });
  };
  const handleAddSnippet = () => {
    setPromptConfig({
      title: t('app.newSnippetTitle'),
      fields: [
        { key: 'name', label: t('app.snippetName'), placeholder: t('app.snippetPlaceholder') },
        { key: 'command', label: 'Command', placeholder: 'e.g. df -h' },
      ],
      onConfirm: ({ name, command }) => addSnippet(name, command),
    });
  };
  const setPaneLayoutChoice = useCallback((layout: WorkspacePaneLayout | 'single') => {
    const current = useSessionStore.getState();
    const active = current.activeSessionId ?? current.openTabs[0];
    if (!active) return;
    if (layout === 'single') {
      setPaneSessionIds([active]);
      return;
    }
    const required = layout === 'grid' ? 4 : 2;
    const candidates = [active, ...current.openTabs.filter((id) => id !== active)].slice(
      0,
      required,
    );
    if (candidates.length < required) return;
    setPaneSessionIds(candidates);
    setPaneLayout(layout);
  }, []);

  const handleSaveWorkspace = () => {
    if (openTabs.length === 0) return;
    setPromptConfig({
      title: t('app.saveWorkspaceTitle'),
      fields: [
        { key: 'name', label: t('app.workspaceName'), placeholder: t('app.workspacePlaceholder') },
      ],
      onConfirm: ({ name }) => {
        const paneIds = paneSessionIds.filter((id) => openTabs.includes(id));
        const paneIndices = paneIds.map((id) => openTabs.indexOf(id)).filter((index) => index >= 0);
        const activePaneIndex = Math.max(paneIds.indexOf(activeSessionId ?? ''), 0);
        addWorkspace(name, paneIndices, activePaneIndex, effectivePaneLayout, paneSplitRatios);
      },
    });
  };

  const handleDeleteSessions = useCallback(
    async (ids: string[]): Promise<boolean> => {
      const state = useSessionStore.getState();
      const targets = ids.filter((id) => {
        if (!id || id === 'local') return false;
        const session = state.sessions.find((entry) => entry.id === id);
        return Boolean(session && !session.ephemeral);
      });
      if (targets.length === 0) return false;
      const message =
        targets.length === 1
          ? t('sidebar.selection.deleteConfirmOne')
          : t('sidebar.selection.deleteConfirm', { count: targets.length });
      const confirmed = await ask(message, { title: t('common.delete'), kind: 'warning' });
      if (!confirmed) return false;
      const sshConfigIds = targets.filter(
        (id) => state.sessions.find((entry) => entry.id === id)?.type === 'ssh',
      );
      deleteSessions(targets);
      for (const id of sshConfigIds) {
        try {
          await useCredentialStore.getState().deleteCredential(id);
        } catch (error) {
          console.warn(`[APP] Failed to delete saved credential for ${id}:`, error);
        }
      }
      return true;
    },
    [deleteSessions, t],
  );

  const handleRestoreWorkspace = async (workspaceId: string) => {
    const state = useSessionStore.getState();
    const workspace = state.workspaces.find((entry) => entry.id === workspaceId);
    if (!workspace) return;
    const view = workspaceView(workspace, state.sessions);
    if (view.missingConfigIds.length > 0) {
      const confirmed = await ask(
        t('workspaces.missingConfirm', { names: view.missingConfigIds.join(', ') }),
        { title: t('workspaces.title'), kind: 'warning' },
      );
      if (!confirmed) return;
    }
    const restored = restoreWorkspace(workspaceId);
    if (!restored) return;
    const panes = restored.paneIndices
      .map((index) => restored.tabIds[index])
      .filter((id): id is string => Boolean(id));
    setPaneSessionIds(panes.length ? panes : [restored.tabIds[restored.activeIndex]]);
    setPaneLayout(restored.paneLayout);
    setPaneSplitRatios(restored.paneSplitRatios);
    setWorkspacesOpen(false);
    setMainView('terminals');
  };

  return (
    <Flex h="100vh" direction="column" bg="bg.panel" color="fg" overflow="hidden">
      <TitleBar
        quickConnectRef={quickConnectRef}
        quickConnectStr={quickConnectStr}
        setQuickConnectStr={setQuickConnectStr}
        onQuickConnect={handleQuickConnect}
        onContextMenu={handleInputContextMenu}
        suggestions={quickConnectSuggestions}
        onOpenLocalProfile={handleOpenLocalProfile}
        onCustomLocalShell={handleCustomLocalShell}
        onNewSession={handleNewSession}
        onOpenWorkspaces={() => setWorkspacesOpen(true)}
      />

      {startupReport && !safeMode && (
        <Box
          px={3}
          py="6px"
          bg="orange.subtle"
          borderBottom="1px solid"
          borderColor="orange.muted"
          display="flex"
          alignItems="center"
          gap={3}
          flexShrink={0}
        >
          <Text flex={1} fontSize="12px" color="orange.fg">
            {t('startup.previousCrash', {
              phase: startupReport.phase,
              time: new Date(startupReport.since_ms).toLocaleString(),
              version: startupReport.app_version,
            })}
          </Text>
          <Box
            as="button"
            fontSize="12px"
            px="8px"
            py="2px"
            borderRadius="4px"
            color="orange.fg"
            border="1px solid"
            borderColor="orange.muted"
            _hover={{ bg: 'orange.muted' }}
            onClick={() => setStartupReport(null)}
          >
            {t('startup.dismiss')}
          </Box>
        </Box>
      )}

      {safeMode && (
        <Box
          px={3}
          py="6px"
          bg="yellow.subtle"
          borderBottom="1px solid"
          borderColor="yellow.muted"
          display="flex"
          alignItems="center"
          gap={3}
          flexShrink={0}
        >
          <Text flex={1} fontSize="12px" color="yellow.fg">
            {t('startup.safeMode')} {t('startup.safeModeHint')}
          </Text>
          <Box
            as="button"
            fontSize="12px"
            px="8px"
            py="2px"
            borderRadius="4px"
            color="yellow.fg"
            border="1px solid"
            borderColor="yellow.muted"
            _hover={{ bg: 'yellow.muted' }}
            onClick={() => {
              setSafeMode(false);
              setSafeModeActive(false);
            }}
          >
            {t('startup.safeModeDisable')}
          </Box>
        </Box>
      )}

      <Flex flex={1} overflow="hidden">
        {/* Navigation Rail */}
        <Flex
          direction="column"
          w="60px"
          bg="bg.surface"
          borderRight="1px solid"
          borderColor="border.subtle"
          py={4}
          align="center"
          gap={4}
        >
          <Flex
            p={3}
            borderRadius="xl"
            cursor="pointer"
            color={mainView === 'dashboard' ? 'brand.500' : 'fg.muted'}
            bg={mainView === 'dashboard' ? 'brand.subtle' : 'transparent'}
            _hover={{
              bg: mainView === 'dashboard' ? 'brand.subtle' : 'bg.muted',
              color: mainView === 'dashboard' ? 'brand.500' : 'fg',
            }}
            onClick={() => setMainView('dashboard')}
            title={t('app.viewDashboard')}
          >
            <LuLayoutDashboard size={22} />
          </Flex>
          <Flex
            p={3}
            borderRadius="xl"
            cursor="pointer"
            color={mainView === 'terminals' ? 'brand.500' : 'fg.muted'}
            bg={mainView === 'terminals' ? 'brand.subtle' : 'transparent'}
            _hover={{
              bg: mainView === 'terminals' ? 'brand.subtle' : 'bg.muted',
              color: mainView === 'terminals' ? 'brand.500' : 'fg',
            }}
            onClick={() => setMainView('terminals')}
            title={t('app.viewTerminals')}
          >
            <LuTerminal size={22} />
          </Flex>
          <Flex
            p={3}
            borderRadius="xl"
            cursor="pointer"
            color={mainView === 'files' ? 'brand.500' : 'fg.muted'}
            bg={mainView === 'files' ? 'brand.subtle' : 'transparent'}
            _hover={{
              bg: mainView === 'files' ? 'brand.subtle' : 'bg.muted',
              color: mainView === 'files' ? 'brand.500' : 'fg',
            }}
            onClick={() => setMainView('files')}
            title={t('files.title')}
          >
            <LuFolderTree size={22} />
          </Flex>
          <Flex flex={1} />
          <Flex
            p={3}
            borderRadius="xl"
            cursor="pointer"
            color="fg.muted"
            _hover={{ bg: 'bg.muted', color: 'fg' }}
            title={t('app.viewSettings')}
            onClick={() => setSettingsOpen(true)}
          >
            <LuSettings size={22} />
          </Flex>
        </Flex>

        <Box
          display={mainView === 'dashboard' ? 'block' : 'none'}
          flex={1}
          minH={0}
          overflowY="auto"
        >
          <Dashboard
            onQuickConnect={(str) => {
              setQuickConnectStr(str);
              void handleQuickConnect(
                { key: 'Enter' } as React.KeyboardEvent<HTMLInputElement>,
                str,
              );
            }}
            onConnectSession={handleConnectSession}
            onNewSession={handleNewSession}
          />
        </Box>

        <Box display={mainView === 'files' ? 'flex' : 'none'} flex={1} minH={0}>
          <SftpWorkspace />
        </Box>

        <Flex flex={1} overflow="hidden" display={mainView === 'terminals' ? 'flex' : 'none'}>
          <Sidebar
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
            sidebarTab={sidebarTab}
            setSidebarTab={setSidebarTab}
            onNewSession={handleNewSession}
            onAddFolder={handleAddFolder}
            onSaveWorkspace={handleSaveWorkspace}
            onOpenWorkspaces={() => setWorkspacesOpen(true)}
            onDeleteSessions={handleDeleteSessions}
            onAddSnippet={handleAddSnippet}
            onExecuteSnippet={(c) => {
              if (activeSessionId)
                emit(`snippet-execute-${activeSessionId}`, c.endsWith('\n') ? c : c + '\n');
            }}
            onContextMenu={onSidebarContextMenu}
          />

          <Flex flex={1} direction="column" overflow="hidden">
            <TabBar
              onNewSession={handleNewSession}
              paneCount={paneSessionIds.length}
              paneSessionIds={paneSessionIds}
              paneLayout={effectivePaneLayout}
              splitRatios={paneSplitRatios}
              broadcastInput={broadcastInput && paneSessionIds.length > 1}
              onSetPaneLayout={setPaneLayoutChoice}
              onToggleBroadcast={() => setBroadcastInput((enabled) => !enabled)}
              onActivateSession={activateTerminalSession}
              onDetachSession={handleDetachSession}
            />
            <TerminalContainer
              isViewVisible={mainView === 'terminals'}
              paneSessionIds={paneSessionIds}
              paneLayout={effectivePaneLayout}
              broadcastInput={broadcastInput && paneSessionIds.length > 1}
              onActivateSession={activateTerminalSession}
              splitRatios={paneSplitRatios}
              onSplitRatioChange={(axis, ratio) =>
                setPaneSplitRatios((current) =>
                  axis === 'column'
                    ? { ...current, columnRatio: ratio }
                    : { ...current, rowRatio: ratio },
                )
              }
              onPaneSessionChange={setPaneSessionIds}
            />
            <HealthBar />
          </Flex>
        </Flex>
      </Flex>

      {showStatusBar && (
        <StatusBar
          paneCount={paneSessionIds.length}
          viewName={
            mainView === 'dashboard'
              ? t('app.viewDashboard')
              : mainView === 'terminals'
                ? t('app.viewTerminals')
                : t('files.title')
          }
        />
      )}

      <NewSessionModal
        isOpen={isModalOpen}
        onClose={() => setModalOpen(false)}
        editingSession={editingSession}
        duplicateSource={duplicateSource}
      />

      <SettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />

      <ConnectionDiagnosticsModal
        isOpen={diagnosticsSession !== null}
        sessionId={diagnosticsSession?.id ?? null}
        sessionName={diagnosticsSession?.name ?? ''}
        onClose={() => setDiagnosticsSession(null)}
      />

      <CommandPalette
        isOpen={commandPaletteOpen}
        sessions={sessions}
        snippets={snippets}
        workspaces={workspaces}
        canExecuteSnippet={Boolean(activeSessionId)}
        onClose={() => setCommandPaletteOpen(false)}
        onOpenSession={(sessionId) => {
          setMainView('terminals');
          activateTerminalSession(sessionId);
        }}
        onExecuteSnippet={(command) => {
          if (activeSessionId)
            emit(
              `snippet-execute-${activeSessionId}`,
              command.endsWith('\n') ? command : `${command}\n`,
            );
        }}
        onRestoreWorkspace={(workspaceId) => {
          void handleRestoreWorkspace(workspaceId);
        }}
        onOpenWorkspaces={() => setWorkspacesOpen(true)}
        onSaveWorkspace={handleSaveWorkspace}
        onOpenCommandHistory={() => setCommandHistoryOpen(true)}
        onNewSession={handleNewSession}
        onOpenSettings={() => setSettingsOpen(true)}
        onShowDashboard={() => setMainView('dashboard')}
        onShowTerminals={() => setMainView('terminals')}
      />

      <WorkspacesDrawer
        isOpen={workspacesOpen}
        onClose={() => setWorkspacesOpen(false)}
        onSaveCurrent={handleSaveWorkspace}
        onRestoreWorkspace={(workspaceId) => void handleRestoreWorkspace(workspaceId)}
      />

      <CommandHistoryModal
        isOpen={commandHistoryOpen}
        onClose={() => setCommandHistoryOpen(false)}
        onPaste={(command) =>
          insertIntoTerminal(useSessionStore.getState().activeSessionId, command, false)
        }
        onRun={(command) =>
          insertIntoTerminal(useSessionStore.getState().activeSessionId, command, true)
        }
      />

      <PromptModal
        isOpen={!!promptConfig}
        title={promptConfig?.title ?? ''}
        fields={promptConfig?.fields ?? []}
        onConfirm={(values) => promptConfig?.onConfirm(values)}
        onClose={() => setPromptConfig(null)}
      />

      {sidebarMenu && (
        <ContextMenu x={sidebarMenu.x} y={sidebarMenu.y} onClose={() => setSidebarMenu(null)}>
          {sidebarMenu.type === 'empty' && (
            <>
              <ContextMenuItem
                icon={LuPlus}
                label={t('sidebar.newSession')}
                onClick={() => {
                  setSidebarMenu(null);
                  handleNewSession();
                }}
              />
              <ContextMenuItem
                icon={LuFolderPlus}
                label={t('sidebar.newFolder')}
                onClick={() => {
                  setSidebarMenu(null);
                  handleAddFolder();
                }}
              />
              <ContextMenuItem
                icon={LuCode}
                label={t('sidebar.newSnippet')}
                onClick={() => {
                  setSidebarMenu(null);
                  handleAddSnippet();
                }}
              />
            </>
          )}
          {sidebarMenu.type === 'folder' && (
            <>
              <ContextMenuItem
                icon={LuPencil}
                label={t('app.renameFolderTitle')}
                onClick={() => {
                  const id = sidebarMenu.id!;
                  const old = sidebarMenu.name;
                  setSidebarMenu(null);
                  setPromptConfig({
                    title: t('app.renameFolderTitle'),
                    fields: [{ key: 'name', label: t('app.folderName'), placeholder: old }],
                    onConfirm: ({ name }) => renameFolder(id, name),
                  });
                }}
              />
              <ContextMenuItem
                icon={LuX}
                label={t('common.delete')}
                color="red.fg"
                onClick={async () => {
                  const id = sidebarMenu.id!;
                  setSidebarMenu(null);
                  if (await ask(t('common.delete'))) deleteFolder(id);
                }}
              />
              <ContextMenuSeparator />
              <ContextMenuItem
                icon={LuDownload}
                label={t('app.exportFolder')}
                onClick={() => {
                  const id = sidebarMenu.id!;
                  const name = sidebarMenu.name ?? 'folder';
                  setSidebarMenu(null);
                  void handleExportFolder(id, name);
                }}
              />
            </>
          )}
          {sidebarMenu.type === 'session' && (
            <>
              <ContextMenuItem
                icon={LuPencil}
                label={t('app.editSession')}
                onClick={() => {
                  const id = sidebarMenu.id!;
                  setSidebarMenu(null);
                  setEditingSession(sessions.find((s) => s.id === id));
                  setDuplicateSource(undefined);
                  setModalOpen(true);
                }}
              />
              <ContextMenuItem
                icon={LuTerminal}
                label={t('session.openNewConnection')}
                onClick={() => {
                  const id = sidebarMenu.id!;
                  setSidebarMenu(null);
                  openNewInstance(id);
                  setMainView('terminals');
                }}
              />
              <ContextMenuItem
                icon={LuStethoscope}
                label={t('diagnostics.open')}
                onClick={() => {
                  const configId = sidebarMenu.id!;
                  const name = sidebarMenu.name ?? configId;
                  const current = useSessionStore.getState();
                  const openId =
                    findOpenInstanceId(current.sessions, current.openTabs, configId) ?? configId;
                  setSidebarMenu(null);
                  setDiagnosticsSession({ id: openId, name });
                }}
              />
              <ContextMenuItem
                icon={LuCopy}
                label={t('app.duplicateSession')}
                onClick={() => {
                  const id = sidebarMenu.id!;
                  setSidebarMenu(null);
                  setEditingSession(undefined);
                  setDuplicateSource(sessions.find((s) => s.id === id));
                  setModalOpen(true);
                }}
              />
              <ContextMenuItem
                icon={LuTag}
                label={t('app.tagProd')}
                color="red.400"
                onClick={() => {
                  const id = sidebarMenu.id!;
                  setSidebarMenu(null);
                  updateSession(id, { tag: 'prod' });
                }}
              />
              <ContextMenuItem
                icon={LuTag}
                label={t('app.tagStaging')}
                color="orange.400"
                onClick={() => {
                  const id = sidebarMenu.id!;
                  setSidebarMenu(null);
                  updateSession(id, { tag: 'staging' });
                }}
              />
              <ContextMenuItem
                icon={LuTag}
                label={t('app.tagDev')}
                color="green.400"
                onClick={() => {
                  const id = sidebarMenu.id!;
                  setSidebarMenu(null);
                  updateSession(id, { tag: 'dev' });
                }}
              />
              <ContextMenuItem
                icon={LuTag}
                label={t('app.tagNone')}
                color="fg.muted"
                onClick={() => {
                  const id = sidebarMenu.id!;
                  setSidebarMenu(null);
                  updateSession(id, { tag: undefined });
                }}
              />
              <ContextMenuSeparator />
              <ContextMenuItem
                icon={LuDownload}
                label={t('app.exportSession')}
                onClick={() => {
                  const id = sidebarMenu.id!;
                  const name = sidebarMenu.name ?? 'session';
                  setSidebarMenu(null);
                  void handleExportSession(id, name);
                }}
              />
              <ContextMenuItem
                icon={LuX}
                label={t('app.deleteSession')}
                color="red.fg"
                onClick={() => {
                  const id = sidebarMenu.id!;
                  setSidebarMenu(null);
                  void handleDeleteSessions([id]);
                }}
              />
            </>
          )}
          {sidebarMenu.type === 'snippet' && (
            <>
              <ContextMenuItem
                icon={LuPencil}
                label={t('app.editSnippet')}
                onClick={() => {
                  const id = sidebarMenu.id!;
                  const oldN = sidebarMenu.name;
                  const oldC = sidebarMenu.command;
                  setSidebarMenu(null);
                  setPromptConfig({
                    title: t('app.editSnippet'),
                    fields: [
                      { key: 'name', label: t('app.snippetName'), placeholder: oldN },
                      { key: 'command', label: 'Command', placeholder: oldC },
                    ],
                    onConfirm: ({ name, command }) => updateSnippet(id, { name, command }),
                  });
                }}
              />
              <ContextMenuItem
                icon={LuX}
                label={t('app.deleteSnippet')}
                color="red.fg"
                onClick={() => {
                  const id = sidebarMenu.id!;
                  setSidebarMenu(null);
                  deleteSnippet(id);
                }}
              />
            </>
          )}
          {sidebarMenu.type === 'input' && (
            <>
              <ContextMenuItem
                icon={LuScissors}
                label={t('app.cut')}
                onClick={() => {
                  setSidebarMenu(null);
                  handleCut();
                }}
              />
              <ContextMenuItem
                icon={LuCopy}
                label={t('app.copy')}
                onClick={() => {
                  setSidebarMenu(null);
                  handleCopy();
                }}
              />
              <ContextMenuItem
                icon={LuClipboard}
                label={t('app.paste')}
                onClick={() => {
                  setSidebarMenu(null);
                  handlePaste();
                }}
              />
              <ContextMenuSeparator />
              <ContextMenuItem
                icon={LuMousePointer2}
                label={t('app.selectAll')}
                onClick={() => {
                  setSidebarMenu(null);
                  handleSelectAll();
                }}
              />
            </>
          )}
          {sidebarMenu.type === 'import' && (
            <>
              <ContextMenuItem
                icon={LuCode}
                label={t('app.importBackup')}
                onClick={() => {
                  setSidebarMenu(null);
                  handleImportJSON();
                }}
              />
              <ContextMenuItem
                icon={LuTerminal}
                label={t('app.importSshConfig')}
                onClick={() => {
                  setSidebarMenu(null);
                  handleImportSSHConfig();
                }}
              />
              <ContextMenuItem
                icon={LuMonitor}
                label={t('app.importMobaXterm')}
                onClick={() => {
                  setSidebarMenu(null);
                  handleImportMobaXterm();
                }}
              />
            </>
          )}
        </ContextMenu>
      )}

      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: var(--chakra-colors-border-subtle); border-radius: 10px; }
      `}</style>
    </Flex>
  );
}

export default App;
