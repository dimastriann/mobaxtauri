import React, { useEffect, useRef, useCallback, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebglAddon } from '@xterm/addon-webgl';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { invoke } from '@tauri-apps/api/core';
import { readText, writeText } from '@tauri-apps/plugin-clipboard-manager';
import { save } from '@tauri-apps/plugin-dialog';
import { canConnectDirectly } from '../utils/connectEligibility';
import { connectedBroadcastTargets } from '../utils/broadcastInput';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import { useSessionStore, Session, SessionStatus, sessionConfigId } from '../store/useSessionStore';
import {
  getSshConnectionTimeoutSeconds,
  SSH_AUTH_PROMPT_EVENT,
  SSH_HOST_KEY_EVENT,
  SSH_SESSION_STATE_EVENT,
  type SshAuthPromptEvent,
  type SshConnectRequest,
  type SshHostKeyEvent,
  type SshSessionStateEvent,
} from '../types/ssh';
import HostKeyModal from './HostKeyModal';
import SshAuthPromptModal from './SshAuthPromptModal';
import TerminalContextMenu from './TerminalContextMenu';
import { Box, HStack, Input, IconButton, Icon, Text } from '@chakra-ui/react';
import { useColorMode } from './ui/color-mode';
import { useTerminalAppearanceStore } from '../store/useTerminalAppearanceStore';
import { useTranslation } from '../store/useLocaleStore';
import { resolveTerminalTheme, toXtermTheme } from '../utils/terminalAppearance';
import { loadReconnectSettings, reconnectDelayMs } from '../utils/reconnectPolicy';
import type { WorkspacePaneLayout } from '../utils/workspacePanes';
import { consumeDetached, consumePendingAttach } from '../utils/detachedSessions';
import { consumeManualConnect, isSafeMode } from '../utils/runtimeMode';
import { loadLocalShellProfile } from '../utils/localShell';
import { appSkinTerminalTheme } from '../utils/appThemes';
import { useAppThemeStore } from '../store/useAppThemeStore';
import { useAppearancePrefsStore } from '../store/useAppearancePrefsStore';
import {
  DEFAULT_PANE_SPLIT_RATIOS,
  MAX_PANE_RATIO,
  MIN_PANE_RATIO,
  SESSION_DRAG_MIME,
  paneGridTemplate,
  movePaneSession,
  type PaneSplitRatios,
} from '../utils/workspacePanes';
import { toaster } from './ui/toaster';
import { LuSearch, LuChevronUp, LuChevronDown, LuX, LuCircle, LuSquare } from 'react-icons/lu';
import '@xterm/xterm/css/xterm.css';
import {
  appendPendingOutput,
  takeWriteSlice,
  TERM_WRITE_BUDGET_CHARS,
} from '../utils/terminalOutput';
import { parseOsc7, parseShellMarker, TerminalCommandCapture } from '../utils/commandCapture';
import { useCommandHistoryStore } from '../store/useCommandHistoryStore';
import { registerTerminalInsert } from '../utils/terminalInsert';
import { httpTerminalLinkTarget, isTerminalLinkModifierClick } from '../utils/terminalLinks';
import {
  describeTerminalSearch,
  TERMINAL_SEARCH_OPTIONS,
  type TerminalSearchResult,
} from '../utils/terminalSearch';

// ── XTerm colour themes ────────────────────────────────────────
const XTERM_THEME_LIGHT: XTerm['options']['theme'] = {
  background: '#ffffff',
  foreground: '#1e293b',
  cursor: '#38bdf8',
  cursorAccent: '#ffffff',
  selectionBackground: 'rgba(56, 189, 248, 0.3)',
  black: '#1e293b',
  red: '#ef4444',
  green: '#22c55e',
  yellow: '#eab308',
  blue: '#3b82f6',
  magenta: '#a855f7',
  cyan: '#06b6d4',
  white: '#f8fafc',
  brightBlack: '#64748b',
  brightRed: '#f87171',
  brightGreen: '#4ade80',
  brightYellow: '#facc15',
  brightBlue: '#60a5fa',
  brightMagenta: '#c084fc',
  brightCyan: '#22d3ee',
  brightWhite: '#ffffff',
};

const XTERM_THEME_DARK: XTerm['options']['theme'] = {
  background: '#0f172a',
  foreground: '#f1f5f9',
  cursor: '#38bdf8',
  cursorAccent: '#0f172a',
  selectionBackground: 'rgba(56, 189, 248, 0.3)',
  black: '#1e293b',
  red: '#ef4444',
  green: '#22c55e',
  yellow: '#eab308',
  blue: '#3b82f6',
  magenta: '#a855f7',
  cyan: '#06b6d4',
  white: '#f8fafc',
  brightBlack: '#64748b',
  brightRed: '#f87171',
  brightGreen: '#4ade80',
  brightYellow: '#facc15',
  brightBlue: '#60a5fa',
  brightMagenta: '#c084fc',
  brightCyan: '#22d3ee',
  brightWhite: '#ffffff',
};

interface TerminalInstanceProps {
  sessionId: string;
  isVisible: boolean;
  isFocused: boolean;
  broadcastTargets?: string[];
  onActivate: () => void;
  /** Skip the connect flow and attach to the already connected backend
   * session (detached windows and docked-back tabs). */
  attachOnly?: boolean;
}

const TerminalInstance: React.FC<TerminalInstanceProps> = ({
  sessionId,
  isVisible,
  isFocused,
  broadcastTargets = [],
  onActivate,
  attachOnly = false,
}) => {
  const terminalRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const hoveredLinkRef = useRef<{ uri: string; x: number; y: number } | null>(null);
  const menuLinkSnapshotRef = useRef<string | null>(null);
  const unlistenDataRef = useRef<UnlistenFn | null>(null);
  const isDisconnectedRef = useRef(false);
  const lastActivityUpdateRef = useRef(0);
  const isPasswordModeRef = useRef(false);
  const passwordBufRef = useRef('');
  // Passphrase mode reuses the masked-intake machinery but submits into
  // the private-key passphrase prompt for the next connect attempt.
  const isPassphraseModeRef = useRef(false);
  const passphraseBufRef = useRef('');
  const passphraseRetryRef = useRef(0);
  const bellTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFocusedRef = useRef(isFocused);
  const broadcastTargetsRef = useRef(broadcastTargets);
  const wasOfflineRef = useRef(!navigator.onLine);
  const networkReconnectRef = useRef(false);
  const connectionAttemptRef = useRef(false);
  const closedRef = useRef(false);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef(0);
  const autoReconnectRef = useRef<(term: XTerm) => boolean>(() => false);
  const recordingRef = useRef(false);
  const recordingStartLineRef = useRef(0);
  const { t } = useTranslation();
  const { colorMode } = useColorMode();
  const themes = useTerminalAppearanceStore((state) => state.themes);
  const selectedThemeId = useTerminalAppearanceStore((state) => state.selectedThemeId);
  const fontPreferences = useTerminalAppearanceStore((state) => state.fontPreferences);
  const appThemeId = useAppThemeStore((state) => state.themeId);
  const syncTerminalSkin = useAppearancePrefsStore((state) => state.syncTerminalSkin);

  const [showSearch, setShowSearch] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [searchResult, setSearchResult] = useState<TerminalSearchResult | null>(null);
  const [hoveredLink, setHoveredLink] = useState<{ uri: string; x: number; y: number } | null>(
    null,
  );
  const [terminalMenu, setTerminalMenu] = useState<{
    x: number;
    y: number;
    selection: string;
    linkUri: string | null;
  } | null>(null);
  const searchFeedback = describeTerminalSearch(searchText, searchResult);

  const closeTerminalSearch = useCallback(() => {
    setShowSearch(false);
    setSearchText('');
    setSearchResult(null);
    searchAddonRef.current?.clearDecorations();
  }, []);

  const findInTerminal = useCallback(
    (text: string, direction: 'next' | 'previous', incremental = false) => {
      const addon = searchAddonRef.current;
      if (!addon) return;
      if (!text) {
        addon.clearDecorations();
        setSearchResult(null);
        return;
      }
      const options = { ...TERMINAL_SEARCH_OPTIONS, incremental };
      if (direction === 'next') addon.findNext(text, options);
      else addon.findPrevious(text, options);
    },
    [],
  );

  const openExternalLink = useCallback(
    (rawUri: string) => {
      const target = httpTerminalLinkTarget(rawUri);
      if (!target) return;
      void invoke('terminal_open_http_url', { url: target }).catch((error: unknown) => {
        toaster.create({
          title: t('terminal.linkOpenFailed'),
          description: String(error),
          type: 'error',
        });
      });
    },
    [t],
  );

  const copyTerminalText = async (text: string, successTitle: string) => {
    try {
      await writeText(text);
      toaster.create({ title: successTitle, type: 'success' });
    } catch (error) {
      toaster.create({
        title: t('terminal.copyFailed'),
        description: String(error),
        type: 'error',
      });
    }
  };

  const pasteIntoTerminal = async () => {
    try {
      const text = await readText();
      if (text) xtermRef.current?.paste(text);
    } catch (error) {
      toaster.create({
        title: t('terminal.pasteFailed'),
        description: String(error),
        type: 'error',
      });
    }
  };
  const [hostKeyPrompt, setHostKeyPrompt] = useState<SshHostKeyEvent | null>(null);
  const [authPrompt, setAuthPrompt] = useState<SshAuthPromptEvent | null>(null);
  const [showBellFlash, setShowBellFlash] = useState(false);
  const [isRecording, setIsRecording] = useState(false);

  const RECORDING_PILL_KEY = 'mobaxtauri-recording-pill-pos';
  const [pillPos, setPillPos] = useState<{ x: number; y: number }>(() => {
    try {
      const raw = localStorage.getItem(RECORDING_PILL_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { x: number; y: number };
        if (typeof parsed.x === 'number' && typeof parsed.y === 'number') return parsed;
      }
    } catch {
      // malformed storage → fall back to default corner
    }
    return { x: 16, y: 8 };
  });
  const wasDragRef = useRef(false);
  const pillPosRef = useRef(pillPos);

  useEffect(() => {
    pillPosRef.current = pillPos;
  }, [pillPos]);

  useEffect(() => {
    isFocusedRef.current = isFocused;
  }, [isFocused]);

  useEffect(() => {
    broadcastTargetsRef.current = broadcastTargets;
  }, [broadcastTargets]);

  const getSession = useCallback((): Session | undefined => {
    return useSessionStore.getState().sessions.find((s) => s.id === sessionId);
  }, [sessionId]);

  const toggleRecording = async () => {
    if (!recordingRef.current) {
      const buffer = xtermRef.current?.buffer.active;
      recordingStartLineRef.current = buffer ? buffer.baseY + buffer.cursorY : 0;
      recordingRef.current = true;
      setIsRecording(true);
      toaster.create({
        title: t('terminal.recordingStarted'),
        description: 'Capturing terminal output from this point.',
        type: 'info',
      });
      return;
    }
    recordingRef.current = false;
    setIsRecording(false);
    const session = getSession();
    try {
      const path = await save({
        defaultPath: `${(session?.name ?? 'terminal').replace(/[^a-z0-9_-]+/gi, '-')}-recording.svg`,
        filters: [{ name: 'SVG terminal recording', extensions: ['svg'] }],
      });
      if (!path) return;
      const buffer = xtermRef.current?.buffer.active;
      const recordedLines: string[] = [];
      if (buffer) {
        for (let index = recordingStartLineRef.current; index < buffer.length; index += 1) {
          recordedLines.push(buffer.getLine(index)?.translateToString(true) ?? '');
        }
      }
      await invoke('export_terminal_recording', {
        path,
        title: `${session?.name ?? 'Terminal'} · ${new Date().toLocaleString()}`,
        lines: recordedLines,
      });
      toaster.create({
        title: t('terminal.recordingSaved'),
        description: path.split(/[\\/]/).pop() ?? path,
        type: 'success',
      });
    } catch (error) {
      toaster.create({
        title: t('terminal.recordingExportFailed'),
        description: String(error),
        type: 'error',
      });
    }
  };

  const handlePillPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.currentTarget.parentElement) return;
    const pill = event.currentTarget;
    const bounds = pill.parentElement?.getBoundingClientRect();
    if (!bounds) return;
    // Set up window-level drag listeners instead of pointer capture:
    // capturing on the pill retargets the later click to the pill, so the
    // record button's onClick would never fire.
    const start = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      pillX: pillPosRef.current.x,
      pillY: pillPosRef.current.y,
      boundWidth: bounds.width,
      boundHeight: bounds.height,
      pillWidth: pill.getBoundingClientRect().width,
      pillHeight: pill.getBoundingClientRect().height,
    };
    wasDragRef.current = false;

    const onMove = (move: PointerEvent) => {
      const offsetX = move.clientX - start.pointerX;
      const offsetY = move.clientY - start.pointerY;
      if (!wasDragRef.current && Math.abs(offsetX) + Math.abs(offsetY) <= 3) return;
      wasDragRef.current = true;
      const nextX = Math.min(
        Math.max(start.pillX + offsetX, 0),
        start.boundWidth - start.pillWidth,
      );
      const nextY = Math.min(
        Math.max(start.pillY + offsetY, 0),
        start.boundHeight - start.pillHeight,
      );
      setPillPos({ x: Math.round(nextX), y: Math.round(nextY) });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (wasDragRef.current) {
        try {
          localStorage.setItem(RECORDING_PILL_KEY, JSON.stringify(pillPosRef.current));
        } catch {
          // persistence failure must not break the pill
        }
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const updateStatus = useCallback(
    (status: SessionStatus, error?: string) => {
      useSessionStore.getState().updateSessionStatus(sessionId, status, error);
    },
    [sessionId],
  );

  const cancelAutoReconnect = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  // ── Private-key passphrase prompt inside terminal ────────────
  // Reuses the masked-intake machinery of the password prompt: keystrokes
  // stay in refs, backend only ever receives the final attempt payload.
  const promptPassphrase = useCallback(
    (hint: string | null) => {
      const term = xtermRef.current;
      if (!term) return;
      isPassphraseModeRef.current = true;
      passphraseBufRef.current = '';
      if (hint) {
        term.write(`\x1b[33m${hint}\x1b[0m\r\n`);
      }
      term.write(`\x1b[33m${t('terminal.privateKeyPassphrase')}\x1b[0m`);
    },
    [t],
  );

  // ── Password prompt inside terminal ─────────────────────────
  const promptPassword = useCallback(() => {
    const term = xtermRef.current;
    const diagnostics = window as unknown as Record<string, unknown>;
    const diagConsole = (diagnostics.__MOBAXTERM_CONSOLE ??= []) as string[];
    diagConsole.push(`${new Date().toISOString()} promptPassword: term=${!!term}`);
    if (diagConsole.length > 200) diagConsole.splice(0, diagConsole.length - 200);
    if (!term) return;
    const session = getSession();
    isPasswordModeRef.current = true;
    passwordBufRef.current = '';
    term.write(
      `\x1b[33m${t('terminal.passwordFor', { user: session?.user || 'user', host: session?.host || 'host' })}\x1b[0m`,
    );
  }, [getSession, t]);

  // ── Reconnect / disconnect banner ────────────────────────────
  const showReconnectBanner = useCallback(
    (term: XTerm) => {
      if (isDisconnectedRef.current) return;
      isDisconnectedRef.current = true;
      term.writeln('');
      term.writeln('\x1b[33m──────────────────────────────────────────────────────\x1b[0m');
      term.writeln(`\x1b[33m  ⚠  ${t('terminal.disconnected')}\x1b[0m`);
      term.writeln(`\x1b[33m  ${t('terminal.reconnectHint')}\x1b[0m`);
      term.writeln('\x1b[33m──────────────────────────────────────────────────────\x1b[0m');
    },
    [t],
  );

  // ── Reconnect logic ────────────────────────────────────────────────────────
  const doConnect = useCallback(
    async (password?: string, keyPassphrase?: string) => {
      if (connectionAttemptRef.current) return;
      const session = getSession();
      if (!session || session.type !== 'ssh') return;
      const { host, user } = session;
      if (!host || !user) return;

      const term = xtermRef.current;
      if (!term) return;

      connectionAttemptRef.current = true;

      try {
        updateStatus('connecting');
        term.writeln(
          `\r\n\x1b[38;5;81m�-? Connecting to ${user}@${host}:${session.port || 22}...\x1b[0m`,
        );

        const jumpConfigId = session.jumpSessionId;
        const jumpInstance = jumpConfigId
          ? (useSessionStore
              .getState()
              .sessions.find(
                (entry) => entry.id === jumpConfigId && entry.status === 'connected',
              ) ??
            useSessionStore
              .getState()
              .sessions.find(
                (entry) => entry.configId === jumpConfigId && entry.status === 'connected',
              ))
          : undefined;

        await invoke('ssh_connect', {
          request: {
            sessionId,
            host,
            port: session.port || 22,
            user,
            password: password ?? session.password ?? null,
            privateKeyPath: session.privateKeyPath ?? null,
            keyPassphrase: keyPassphrase ?? null,
            useAgent: session.useAgent ?? false,
            allowKeyboardInteractive: session.allowKeyboardInteractive ?? true,
            credentialSessionId: session.configId ?? session.id,
            jumpSessionId: jumpInstance?.id ?? session.jumpSessionId ?? null,
            startupCommand: session.startupCommand ?? null,
            logOutput: session.logOutput ?? false,
            useSavedCredential: Boolean(session.savePassword && !password && !session.password),
            connectionTimeoutSecs: getSshConnectionTimeoutSeconds(),
          } satisfies SshConnectRequest,
        });
        updateStatus('connected');
        useSessionStore.getState().recordConnection(sessionId, 'connected');
        isDisconnectedRef.current = false;
        reconnectAttemptRef.current = 0;
        cancelAutoReconnect();
        passphraseRetryRef.current = 0;
        term.writeln(`\x1b[32m✔ Connected.\x1b[0m\r\n`);

        // Detect OS if not already set
        if (!session.os) {
          try {
            const detectedOs = await invoke<string>('ssh_detect_os', { sessionId });
            useSessionStore.getState().updateSession(sessionId, { os: detectedOs });
          } catch (osErr) {
            console.warn('OS detection failed:', osErr);
          }
        }
      } catch (err) {
        const errMsg = String(err);
        updateStatus('error', errMsg);
        useSessionStore.getState().recordConnection(sessionId, 'failed', errMsg);
        term.writeln(`\x1b[31m✘ Connection failed: ${errMsg}\x1b[0m`);
        if (errMsg.includes('Saved credential is unavailable')) {
          promptPassword();
          return;
        }
        if (errMsg.includes('Password authentication was rejected')) {
          // Wrong credential is the movable part here: let the user retype
          // instead of forcing a reconnect cycle.
          promptPassword();
          return;
        }
        if (errMsg.includes('KEY PASSPHRASE REQUIRED')) {
          promptPassphrase(null);
          return;
        }
        if (
          errMsg.includes('Authentication prompt cancelled') ||
          errMsg.includes('Authentication prompt timed out') ||
          errMsg.includes('Keyboard-interactive authentication was rejected')
        ) {
          showReconnectBanner(term);
          return;
        }
        if (errMsg.includes('passphrase is incorrect')) {
          if (++passphraseRetryRef.current >= 3) {
            term.writeln(
              `\x1b[33m${t('terminal.passphraseAttempts', { count: passphraseRetryRef.current })}\x1b[0m`,
            );
            passphraseRetryRef.current = 0;
            showReconnectBanner(term);
            return;
          }
          promptPassphrase(t('terminal.passphraseRejected'));
          return;
        }
        if (!autoReconnectRef.current(term)) showReconnectBanner(term);
      } finally {
        connectionAttemptRef.current = false;
      }
    },
    [
      sessionId,
      getSession,
      updateStatus,
      promptPassword,
      promptPassphrase,
      showReconnectBanner,
      cancelAutoReconnect,
      t,
    ],
  );

  const scheduleAutoReconnect = useCallback(
    (term: XTerm): boolean => {
      if (closedRef.current) return false;
      const session = getSession();
      if (!session || session.type !== 'ssh' || !canConnectDirectly(session)) return false;
      const settings = loadReconnectSettings();
      if (!settings.enabled || wasOfflineRef.current) return false;
      if (reconnectTimerRef.current !== null) return true;

      isDisconnectedRef.current = true;
      reconnectAttemptRef.current += 1;
      const delay = reconnectDelayMs(reconnectAttemptRef.current, settings.maxDelaySecs);
      const seconds = Math.max(1, Math.round(delay / 1000));
      term.writeln(`\x1b[33m${t('terminal.autoReconnectIn', { seconds })}\x1b[0m`);
      term.writeln(`\x1b[90m${t('terminal.autoReconnectCancelHint')}\x1b[0m`);
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        if (!useSessionStore.getState().sessions.some((entry) => entry.id === sessionId)) return;
        void doConnect();
      }, delay);
      return true;
    },
    [doConnect, getSession, sessionId, t],
  );

  useEffect(() => {
    autoReconnectRef.current = scheduleAutoReconnect;
    return () => cancelAutoReconnect();
  }, [scheduleAutoReconnect, cancelAutoReconnect]);

  // Store the presented key and retry the connection (Trust and connect).
  const acceptHostKey = useCallback(
    async (prompt: SshHostKeyEvent) => {
      setHostKeyPrompt(null);
      try {
        await invoke('ssh_trust_host_key', {
          host: prompt.host,
          port: prompt.port,
          keyType: prompt.keyType,
          fingerprint: prompt.fingerprint,
        });
        void doConnect();
      } catch (err) {
        console.error('Failed to store host key:', err);
      }
    },
    [doConnect, setHostKeyPrompt],
  );

  // Reconnect open SSH terminals when the operating system reports that the
  // network is available again. This reuses the normal credential and key path.
  useEffect(() => {
    const handleOffline = () => {
      const session = getSession();
      if (session?.type !== 'ssh') return;
      wasOfflineRef.current = true;
      networkReconnectRef.current = false;
      reconnectAttemptRef.current = 0;
      cancelAutoReconnect();
      isDisconnectedRef.current = true;
      updateStatus('disconnected', 'Network unavailable');
      xtermRef.current?.writeln('\r\n\x1b[33m● Network unavailable. Waiting to reconnect…\x1b[0m');
      invoke('ssh_disconnect', { sessionId }).catch(() => {});
    };

    const handleOnline = async () => {
      const session = getSession();
      if (session?.type !== 'ssh' || !wasOfflineRef.current || networkReconnectRef.current) return;
      wasOfflineRef.current = false;
      networkReconnectRef.current = true;
      xtermRef.current?.writeln('\r\n\x1b[38;5;81m● Network restored. Reconnecting…\x1b[0m');
      try {
        await doConnect();
      } finally {
        networkReconnectRef.current = false;
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [doConnect, getSession, sessionId, updateStatus, cancelAutoReconnect]);

  // ── Mount: create XTerm, wire up SSH events ──────────────────
  useEffect(() => {
    if (!terminalRef.current) return;

    const isLight = colorMode === 'light';
    const appearance = useTerminalAppearanceStore.getState();
    // Safe mode skips user themes: a bad theme or GPU path must not be able
    // to break the recovery launch.
    const selectedTheme = isSafeMode()
      ? null
      : resolveTerminalTheme(appearance.themes, appearance.selectedThemeId, colorMode);
    const syncedTheme =
      !selectedTheme && !isSafeMode() && useAppearancePrefsStore.getState().syncTerminalSkin
        ? appSkinTerminalTheme(useAppThemeStore.getState().themeId, colorMode)
        : null;
    const fontPreferences = appearance.fontPreferences;
    const savedScrollback = Math.min(
      Math.max(parseInt(localStorage.getItem('terminal-scrollback') || '10000', 10), 1000),
      200000,
    );
    const positionLinkTooltip = (event: MouseEvent) => ({
      x: Math.min(Math.max(event.clientX + 12, 8), Math.max(window.innerWidth - 440, 8)),
      y: Math.max(event.clientY - 52, 8),
    });
    const showTerminalLink = (event: MouseEvent, rawUri: string) => {
      const target = httpTerminalLinkTarget(rawUri);
      if (!target) return;
      const hovered = { uri: target, ...positionLinkTooltip(event) };
      hoveredLinkRef.current = hovered;
      setHoveredLink(hovered);
    };
    const leaveTerminalLink = () => {
      hoveredLinkRef.current = null;
      setHoveredLink(null);
    };
    const activateTerminalLink = (event: MouseEvent, rawUri: string) => {
      if (!isTerminalLinkModifierClick(event)) return;
      const target = httpTerminalLinkTarget(rawUri);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      hoveredLinkRef.current = null;
      setHoveredLink(null);
      openExternalLink(target);
    };

    const term = new XTerm({
      cursorBlink: true,
      fontSize: fontPreferences.size,
      fontFamily: fontPreferences.family,
      lineHeight: fontPreferences.lineHeight,
      fontWeight: fontPreferences.weight,
      theme: selectedTheme
        ? toXtermTheme(selectedTheme)
        : (syncedTheme ?? (isLight ? XTERM_THEME_LIGHT : XTERM_THEME_DARK)),
      allowProposedApi: true,
      scrollback: savedScrollback,
      linkHandler: {
        activate: activateTerminalLink,
        hover: showTerminalLink,
        leave: leaveTerminalLink,
        allowNonHttpProtocols: false,
      },
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);

    const searchAddon = new SearchAddon();
    term.loadAddon(searchAddon);
    searchAddonRef.current = searchAddon;
    const searchResultsDisposable = searchAddon.onDidChangeResults(({ resultIndex, resultCount }) =>
      setSearchResult({ resultIndex, resultCount }),
    );

    term.open(terminalRef.current);
    // Built-in OSC 8 links and printed HTTP(S) URLs share one guarded handler.
    term.loadAddon(
      new WebLinksAddon(activateTerminalLink, {
        hover: showTerminalLink,
        leave: leaveTerminalLink,
      }),
    );

    const captureTarget = () => {
      const current = getSession();
      if (!current) {
        return { sessionId, sessionName: sessionId, sessionKind: 'ssh' };
      }
      return {
        sessionId: sessionConfigId(current),
        sessionName: current.name,
        sessionKind: current.type === 'local' ? 'local' : 'ssh',
      };
    };
    const commandCapture = new TerminalCommandCapture({
      getBuffer: () => {
        const active = term.buffer.active;
        return {
          type: active.type === 'alternate' ? 'alternate' : 'normal',
          cursorRow: active.baseY + active.cursorY,
          cursorCol: active.cursorX,
          getLine(row) {
            const line = active.getLine(row);
            if (!line) return undefined;
            return { text: line.translateToString(true), isWrapped: line.isWrapped };
          },
        };
      },
      target: captureTarget,
      onCommand: (entry) => {
        const history = useCommandHistoryStore.getState();
        if (!history.enabled) return;
        void history.record({
          command: entry.command,
          sessionId: entry.sessionId,
          sessionName: entry.sessionName,
          sessionKind: entry.sessionKind,
          cwd: entry.cwd ?? null,
          exitCode: entry.exitCode ?? null,
        });
      },
    });
    const oscDisposables = [
      ...[133, 633].map((protocol) =>
        term.parser.registerOscHandler(protocol as 133 | 633, (data) => {
          const event = parseShellMarker(protocol as 133 | 633, data);
          if (event) commandCapture.handleMarker(event);
          return true;
        }),
      ),
      term.parser.registerOscHandler(7, (data) => {
        const cwd = parseOsc7(data);
        if (cwd) commandCapture.handleMarker({ protocol: 7, cwd });
        return true;
      }),
    ];

    // GPU-accelerated rendering; fall back to the DOM renderer when a
    // WebGL context cannot be created (e.g. missing GPU or blocked driver).
    // Contexts are also lost at runtime under sustained heavy output on
    // some Windows/WebView2 GPU stacks; an unrecovered loss presents as a
    // terminal that stops repainting entirely, so dispose on loss and let
    // xterm drop back to its DOM renderer. Safe mode starts on the DOM
    // renderer because a crashing GPU stack is a common startup failure.
    if (!isSafeMode()) {
      try {
        const webglAddon = new WebglAddon();
        webglAddon.onContextLoss(() => {
          try {
            webglAddon.dispose();
          } catch {
            // already disposed / detached
          }
        });
        term.loadAddon(webglAddon);
      } catch {
        // keep default renderer
      }
    }

    // Unicode 11 width rules keep wide chars/emoji and the cursor aligned
    // in TUIs such as vim and htop.
    const unicode11Addon = new Unicode11Addon();
    term.loadAddon(unicode11Addon);
    term.unicode.activeVersion = '11';

    term.onBell(() => {
      if (bellTimerRef.current) clearTimeout(bellTimerRef.current);
      setShowBellFlash(true);
      bellTimerRef.current = setTimeout(() => setShowBellFlash(false), 700);
      if (!isFocusedRef.current) {
        useSessionStore.getState().updateSessionBell(sessionId, true);
      }
    });

    // Ctrl/Cmd+F opens search; Ctrl+Shift+F stays the session-search shortcut.
    term.attachCustomKeyEventHandler((e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        if (e.type === 'keydown') {
          e.preventDefault();
          setShowSearch(true);
          requestAnimationFrame(() => {
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
          });
        }
        return false;
      }
      if (e.key === 'Escape' && e.type === 'keydown') {
        closeTerminalSearch();
        return true;
      }
      return true;
    });
    fitAddon.fit();

    xtermRef.current = term;
    fitRef.current = fitAddon;

    // Diagnostic hook for external tooling (WebDriver stress runs): the
    // buffer stays queryable regardless of the active renderer. Not part
    // of the app API; harmless when unused.
    const diagnostics = window as unknown as Record<string, unknown>;
    const registry = (diagnostics.__MOBAXTERM_TERMS ??= {}) as Record<string, XTerm>;
    registry[sessionId] = term;
    diagnostics.__MOBAXTERM_STORE = useSessionStore;
    // Mirror terminal-lifecycle console failures into an in-memory ring so
    // WebDriver tooling can inspect them; bounded and silent.
    const diagConsole = (diagnostics.__MOBAXTERM_CONSOLE ??= []) as string[];
    const mirror = (label: string, detail: string = '') => {
      diagConsole.push(`${new Date().toISOString()} ${label}: ${detail}`);
      if (diagConsole.length > 200) diagConsole.splice(0, diagConsole.length - 200);
    };
    mirror('mount');

    const session = getSession();
    let disposed = false;
    let pendingOutput: string[] = [];
    let pendingOutputChars = 0;
    let outputWriteInProgress = false;
    let outputFrame: number | null = null;
    let inputChain: Promise<void> = Promise.resolve();

    const flushOutput = () => {
      outputFrame = null;
      if (disposed || outputWriteInProgress || pendingOutput.length === 0) return;

      // Hand xterm at most one frame's worth per write: a single multi-MB
      // term.write parses synchronously and freezes the tab, which is
      // exactly what cat/tail/less bursts escalated into.
      const sliced = takeWriteSlice(pendingOutput, TERM_WRITE_BUDGET_CHARS);
      pendingOutput = sliced.remaining;
      pendingOutputChars = sliced.remainingChars;
      outputWriteInProgress = true;
      term.write(sliced.text, () => {
        outputWriteInProgress = false;
        if (!disposed && pendingOutput.length > 0 && outputFrame === null) {
          outputFrame = requestAnimationFrame(flushOutput);
        }
      });
    };

    const queueOutput = (data: string) => {
      // Render-pace the backlog: an unbounded array under a sustained
      // multi-MB burst grew until GC froze the tab. Bounding it replaces
      // old queued bytes with a drop notice — the same trade scrollback
      // already makes.
      const bounded = appendPendingOutput(pendingOutput, pendingOutputChars, data);
      pendingOutput = bounded.items;
      pendingOutputChars = bounded.totalChars;
      if (!outputWriteInProgress && outputFrame === null) {
        outputFrame = requestAnimationFrame(flushOutput);
      }
    };

    // Broadcast keystrokes only from the focused pane, and only to visible
    // panes that are still connected. Authentication input never reaches this
    // path because password/passphrase modes return earlier.
    const sendBroadcastData = (data: string, targets: string[]) => {
      const recipients = [sessionId, ...targets].filter(
        (id, index, ids) => ids.indexOf(id) === index,
      );
      inputChain = inputChain
        .then(async () => {
          if (disposed) return;
          await Promise.all(
            recipients.map((id) => invoke('ssh_send_data', { sessionId: id, data })),
          );
        })
        .catch((err: unknown) => {
          if (disposed) return;
          console.error('Failed to broadcast terminal input:', err);
        });
    };

    const sendSshData = (data: string, source = 'terminal') => {
      inputChain = inputChain
        .then(async () => {
          if (disposed) return;
          await invoke('ssh_send_data', { sessionId, data });
        })
        .catch((err: unknown) => {
          if (disposed) return;
          console.error(`Failed to send ${source} data:`, err);
          const errStr = String(err);
          if (
            errStr.includes('Send failed') ||
            errStr.includes('Send timed out') ||
            errStr.includes('Session not found')
          ) {
            updateStatus('disconnected', errStr);
            showReconnectBanner(term);
          }
        });
    };

    // Local (non-SSH) shells: keystrokes go to the pty and output arrives on
    // the same terminal-data event as SSH sessions.
    const sendLocalData = (data: string, source = 'terminal') => {
      inputChain = inputChain
        .then(async () => {
          if (disposed) return;
          await invoke('local_shell_write', { sessionId, data });
        })
        .catch((err: unknown) => {
          if (disposed) return;
          console.error(`Failed to send ${source} data to local shell:`, err);
        });
    };

    const spawnLocalShell = () => {
      if (disposed) return;
      isDisconnectedRef.current = false;
      updateStatus('connecting');
      const snapshot = useSessionStore.getState().sessions.find((entry) => entry.id === sessionId);
      const localShell = snapshot?.type === 'local' ? snapshot.localShell : undefined;
      void invoke('local_shell_open', {
        sessionId,
        request: {
          cols: term.cols || 80,
          rows: term.rows || 24,
          profile: localShell
            ? localShell.program
              ? null
              : (localShell.id ?? null)
            : loadLocalShellProfile(),
          shell: localShell?.program ?? null,
          args: localShell?.args ?? null,
        },
      })
        .then(() => {
          if (disposed) return;
          updateStatus('connected');
          useSessionStore.getState().recordConnection(sessionId, 'connected');
          requestAnimationFrame(() => xtermRef.current?.focus());
        })
        .catch((error: unknown) => {
          if (disposed) return;
          const message = String(error);
          term.writeln(`\r\n\x1b[31m${message}\x1b[0m`);
          updateStatus('error', message);
          isDisconnectedRef.current = true;
          showReconnectBanner(term);
        });
    };

    const setupLocalListeners = async () => {
      const [unOutput, unExit] = await Promise.all([
        listen<string>(`terminal-data-${sessionId}`, (event) => {
          queueOutput(event.payload);
        }),
        listen<number>(`local-shell-exit-${sessionId}`, (event) => {
          if (disposed) return;
          const code = event.payload;
          updateStatus('disconnected', `Shell exited with code ${code}`);
          useSessionStore.getState().recordConnection(sessionId, 'disconnected');
          term.writeln(`\r\n\x1b[33m${t('terminal.shellExited', { code })}\x1b[0m`);
          isDisconnectedRef.current = true;
        }),
      ]);
      unlistenDataRef.current = () => {
        unOutput();
        unExit();
      };
      if (disposed) unlistenDataRef.current();
    };

    // ── Welcome banner ─────────────────────────────────────
    term.writeln(`\x1b[38;5;81m● MobaxTauri\x1b[0m v0.24.0`);
    if (session?.type === 'ssh') {
      term.writeln(
        `  Session: \x1b[32m${session.name}\x1b[0m  → \x1b[36m${session.user}@${session.host}:${session.port || 22}\x1b[0m`,
      );
    } else {
      term.writeln(
        `  ${t('terminal.session')}: \x1b[32m${session?.name || t('terminal.localTerminal')}\x1b[0m`,
      );
    }
    term.writeln('');

    // ── SSH data listener (from backend) ───────────────────
    const setupListeners = async () => {
      const [unData, unState, unHostKey, unAuthPrompt] = await Promise.all([
        listen<string>(`terminal-data-${sessionId}`, (event) => {
          queueOutput(event.payload);
          const now = Date.now();
          if (now - lastActivityUpdateRef.current >= 1000) {
            lastActivityUpdateRef.current = now;
            useSessionStore.getState().updateLastActivity(sessionId);
          }
        }),
        listen<SshSessionStateEvent>(SSH_SESSION_STATE_EVENT, (event) => {
          if (event.payload.sessionId !== sessionId || event.payload.status !== 'disconnected') {
            return;
          }
          updateStatus('disconnected');
          useSessionStore.getState().recordConnection(sessionId, 'disconnected');
          if (event.payload.reason === 'requested') return;
          if (event.payload.reason === 'idle_timeout') {
            // Reconnecting would immediately idle out again, so the idle
            // close never auto-reconnects; it just informs the user.
            term.writeln(`\r\n\x1b[33m● ${t('terminal.idleClosed')}\x1b[0m`);
            invoke('ssh_disconnect', { sessionId }).catch(() => {});
            return;
          }
          if (!autoReconnectRef.current(term)) showReconnectBanner(term);
          invoke('ssh_disconnect', { sessionId }).catch(() => {});
        }),
        listen<SshHostKeyEvent>(SSH_HOST_KEY_EVENT, (event) => {
          if (event.payload.sessionId !== sessionId) return;
          setHostKeyPrompt(event.payload);
        }),
        listen<SshAuthPromptEvent>(SSH_AUTH_PROMPT_EVENT, (event) => {
          if (event.payload.sessionId !== sessionId) return;
          setAuthPrompt(event.payload);
        }),
      ]);
      unlistenDataRef.current = () => {
        unData();
        unState();
        unHostKey();
        unAuthPrompt();
      };
      if (disposed) unlistenDataRef.current();
    };

    if (session?.type === 'ssh') {
      const attachOnMount = attachOnly || consumePendingAttach(sessionId);
      void setupListeners()
        .then(async () => {
          if (disposed) {
            mirror('listeners ready but disposed', session?.type);
            return;
          }
          if (attachOnMount) {
            // Detach/dock reattach: the backend session is (still) live, so
            // only the listeners are needed. If it dropped in between, fall
            // back to the normal connect flow.
            const connected = await invoke<boolean>('ssh_is_connected', { sessionId }).catch(
              () => false,
            );
            if (disposed) return;
            if (connected) {
              mirror('attached to live session');
              updateStatus('connected');
              isDisconnectedRef.current = false;
              term.writeln(`\x1b[32m● ${t('terminal.attached')}\x1b[0m\r\n`);
              return;
            }
            mirror('attach target lost, falling back to connect');
          }
          mirror('listeners ready, branching', canConnectDirectly(session) ? 'saved-c' : 'prompt');
          if (isSafeMode() || consumeManualConnect(sessionId)) {
            // Safe mode and restored workspaces never auto-connect: the
            // user opts in per tab.
            mirror('waiting for manual reconnect');
            updateStatus('disconnected', 'Waiting for reconnect');
            showReconnectBanner(term);
            return;
          }
          if (canConnectDirectly(session)) {
            void doConnect();
          } else {
            promptPassword();
          }
        })
        .catch((error: unknown) => {
          if (!disposed) {
            mirror(
              'listener setup failed',
              typeof error === 'string' ? error : JSON.stringify(error),
            );
            console.error('Failed to attach SSH terminal listeners:', error);
          }
        });
    }

    if (session?.type === 'local') {
      void setupLocalListeners()
        .then(() => {
          if (disposed) return;
          spawnLocalShell();
        })
        .catch((error: unknown) => {
          if (!disposed) console.error('Failed to attach local terminal listeners:', error);
        });
    }

    // ── Terminal input handler ──────────────────────────────
    const handleTerminalData = (data: string) => {
      // Passphrase mode: masked intake like password mode, submitted to
      // the private-key passphrase retry path.
      if (isPassphraseModeRef.current) {
        if (data === '\r' || data === '\n') {
          term.writeln('');
          isPassphraseModeRef.current = false;
          const passphrase = passphraseBufRef.current;
          passphraseBufRef.current = '';
          doConnect(undefined, passphrase);
        } else if (data === '\x7f' || data === '\b') {
          if (passphraseBufRef.current.length > 0) {
            passphraseBufRef.current = passphraseBufRef.current.slice(0, -1);
            term.write('\b \b');
          }
        } else if (data === '\x03') {
          // Ctrl+C: cancel prompting, return to the reconnect state
          term.writeln(`\r\n\x1b[90m${t('terminal.cancelled')}\x1b[0m`);
          isPassphraseModeRef.current = false;
          passphraseBufRef.current = '';
          showReconnectBanner(term);
        } else {
          passphraseBufRef.current += data;
          term.write('*');
        }
        return;
      }

      // Password mode: capture locally, don't send to backend
      if (isPasswordModeRef.current) {
        if (data === '\r' || data === '\n') {
          // Submit password
          term.writeln('');
          isPasswordModeRef.current = false;
          const pwd = passwordBufRef.current;
          passwordBufRef.current = '';
          doConnect(pwd);
        } else if (data === '\x7f' || data === '\b') {
          // Backspace
          if (passwordBufRef.current.length > 0) {
            passwordBufRef.current = passwordBufRef.current.slice(0, -1);
            term.write('\b \b');
          }
        } else if (data === '\x03') {
          // Ctrl+C: cancel
          term.writeln(`\r\n\x1b[90m${t('terminal.cancelled')}\x1b[0m`);
          isPasswordModeRef.current = false;
          passwordBufRef.current = '';
          showReconnectBanner(term);
        } else {
          passwordBufRef.current += data;
          term.write('*');
        }
        return;
      }

      const currentSession = getSession();

      // Handle stale/disconnected sessions even if the backend event arrived
      // before this terminal finished attaching its listener.
      if (isDisconnectedRef.current || currentSession?.status !== 'connected') {
        if (reconnectTimerRef.current !== null) {
          cancelAutoReconnect();
          term.writeln(`\r\n\x1b[90m${t('terminal.autoReconnectCancelled')}\x1b[0m`);
        }
        if (data === '\x03' && currentSession?.status === 'connecting') {
          invoke('ssh_disconnect', { sessionId }).catch(() => {});
          updateStatus('disconnected', 'Connection cancelled');
          isDisconnectedRef.current = true;
          return;
        }
        if (data === 'r' || data === 'R') {
          isDisconnectedRef.current = false;
          reconnectAttemptRef.current = 0;
          if (currentSession?.type === 'local') {
            spawnLocalShell();
          } else if (currentSession && canConnectDirectly(currentSession)) {
            doConnect();
          } else {
            promptPassword();
          }
          return;
        }
        if (data === 'q' || data === 'Q') {
          useSessionStore.getState().closeTab(sessionId);
          return;
        }
        return; // Ignore other keys in disconnected mode
      }

      // Normal mode: send data to SSH backend. Broadcast only from the
      // focused pane and only to visible, connected SSH panes. Local shells
      // receive raw keystrokes.
      commandCapture.handleInput(data);
      if (currentSession?.type === 'ssh') {
        const targets = isFocusedRef.current
          ? connectedBroadcastTargets(
              broadcastTargetsRef.current,
              sessionId,
              useSessionStore.getState().sessions,
            )
          : [];
        if (targets.length > 0) sendBroadcastData(data, targets);
        else sendSshData(data);
      } else if (currentSession?.type === 'local') {
        sendLocalData(data);
      }
    };
    term.onData(handleTerminalData);

    // Diagnostic hook: external tooling feeds text through the exact same
    // onData path as real keystrokes (password prompts included).
    const sendHook = (diagnostics.__MOBAXTERM_SEND ??= {}) as Record<
      string,
      (text: string) => void
    >;
    sendHook[sessionId] = handleTerminalData;
    const unregisterInsert = registerTerminalInsert(sessionId, (text, run) => {
      if (
        disposed ||
        isPasswordModeRef.current ||
        isPassphraseModeRef.current ||
        isDisconnectedRef.current
      ) {
        return false;
      }
      const current = getSession();
      if (!current || current.status !== 'connected') return false;
      const command = run ? text.replace(/[\r\n]+$/, '') : text;
      if (!command) return false;
      handleTerminalData(command);
      if (run) handleTerminalData('\r');
      requestAnimationFrame(() => xtermRef.current?.focus());
      return true;
    });

    // ── Resize handler ─────────────────────────────────────
    const handleResize = () => {
      fitAddon.fit();
    };
    window.addEventListener('resize', handleResize);

    // ── Notify backend of terminal resize ──────────────────
    term.onResize(({ cols, rows }) => {
      if (session?.type === 'ssh') {
        invoke('ssh_resize', { sessionId, cols, rows }).catch(() => {});
      } else if (session?.type === 'local') {
        invoke('local_shell_resize', { sessionId, cols, rows }).catch(() => {});
      }
    });

    // ── Snippet execution listener (Tauri native event) ────
    const unlistenSnippet = listen<string>(`snippet-execute-${sessionId}`, (event) => {
      const data = event.payload;
      const currentSession = useSessionStore.getState().sessions.find((s) => s.id === sessionId);
      if (currentSession) {
        const history = useCommandHistoryStore.getState();
        if (history.enabled && !commandCapture.hasShellIntegration) {
          const target = captureTarget();
          void history.record({
            command: data.replace(/[\r\n]+$/, ''),
            sessionId: target.sessionId,
            sessionName: target.sessionName,
            sessionKind: target.sessionKind,
          });
        }
      }
      if (currentSession?.type === 'ssh') {
        sendSshData(data, 'snippet');
      } else if (currentSession?.type === 'local') {
        sendLocalData(data, 'snippet');
      } else {
        term.write(data);
      }
    });

    // ── Cleanup on tab close ───────────────────────────────
    return () => {
      disposed = true;
      if (outputFrame !== null) cancelAnimationFrame(outputFrame);
      pendingOutput = [];
      pendingOutputChars = 0;
      delete (window as unknown as Record<string, Record<string, unknown>>).__MOBAXTERM_SEND?.[
        sessionId
      ];
      unregisterInsert();
      searchResultsDisposable.dispose();
      hoveredLinkRef.current = null;
      oscDisposables.forEach((disposable) => disposable.dispose());
      commandCapture.reset();
      window.removeEventListener('resize', handleResize);
      unlistenSnippet.then((fn) => fn());
      unlistenDataRef.current?.();

      closedRef.current = true;
      if (bellTimerRef.current) {
        clearTimeout(bellTimerRef.current);
        bellTimerRef.current = null;
      }
      cancelAutoReconnect();

      // Disconnect SSH when tab is closed, unless the terminal moved into a
      // detached window, which keeps the backend session alive.
      const sess = getSession();
      if (sess?.type === 'ssh' && !consumeDetached(sessionId)) {
        invoke('ssh_auth_cancel', { sessionId }).catch(() => {});
        invoke('ssh_disconnect', { sessionId }).catch(() => {});
      } else if (sess?.type === 'local') {
        invoke('local_shell_close', { sessionId }).catch(() => {});
      }

      term.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // ── Fit when becoming visible (tab switch or view switch) ──
  useEffect(() => {
    if (!terminalMenu) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-terminal-menu]')) return;
      setTerminalMenu(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setTerminalMenu(null);
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [terminalMenu]);

  useEffect(() => {
    if (isVisible && fitRef.current && xtermRef.current) {
      // Use longer delay and retry to handle layout transitions
      // (e.g. parent container switching from display:none to display:flex)
      let cancelled = false;
      const doFit = (attempt: number) => {
        if (cancelled) return;
        fitRef.current?.fit();
        if (isFocused) xtermRef.current?.focus();
        // Retry up to 3 times in case layout isn't settled
        if (attempt < 3) {
          setTimeout(() => doFit(attempt + 1), 100 * (attempt + 1));
        }
      };
      const timer = setTimeout(() => doFit(1), 100);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }
  }, [isVisible, isFocused]);

  // Splitting a flex container changes pane width without firing a window
  // resize event. Observe the real host size so xterm and the PTY stay aligned.
  useEffect(() => {
    const host = terminalRef.current;
    if (!host || !isVisible) return;

    let frame: number | null = null;
    const fitToHost = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        if (host.clientWidth > 0 && host.clientHeight > 0) fitRef.current?.fit();
      });
    };
    const observer = new ResizeObserver(fitToHost);
    observer.observe(host);
    fitToHost();

    return () => {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [isVisible]);

  // Apply theme and font preferences immediately, including when the
  // catalogue finishes loading or the settings change while open.
  useEffect(() => {
    const term = xtermRef.current;
    if (!term) return;
    const theme = isSafeMode() ? null : resolveTerminalTheme(themes, selectedThemeId, colorMode);
    const synced = theme
      ? null
      : !isSafeMode() && syncTerminalSkin
        ? appSkinTerminalTheme(appThemeId, colorMode)
        : null;
    term.options.theme = theme
      ? toXtermTheme(theme)
      : (synced ?? (colorMode === 'light' ? XTERM_THEME_LIGHT : XTERM_THEME_DARK));
    term.options.fontFamily = fontPreferences.family;
    term.options.fontSize = fontPreferences.size;
    term.options.lineHeight = fontPreferences.lineHeight;
    term.options.fontWeight = fontPreferences.weight;
    // Font metrics changed: refit, which also resizes the PTY.
    fitRef.current?.fit();
  }, [colorMode, themes, selectedThemeId, fontPreferences, appThemeId, syncTerminalSkin]);

  const submitAuthPrompt = (responses: string[]) => {
    const prompt = authPrompt;
    setAuthPrompt(null);
    if (!prompt) return;
    void invoke('ssh_auth_respond', { sessionId, responses }).catch((error) => {
      xtermRef.current?.writeln(`\r\n\x1b[31mAuthentication prompt failed: ${error}\x1b[0m`);
    });
  };

  const cancelAuthPrompt = () => {
    setAuthPrompt(null);
    void invoke('ssh_auth_cancel', { sessionId }).catch(() => {});
  };

  const handleTerminalContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!terminalRef.current?.contains(event.target as Node)) return;
    event.preventDefault();
    const selection = xtermRef.current?.getSelection() ?? '';
    const linkUri = menuLinkSnapshotRef.current ?? hoveredLinkRef.current?.uri ?? null;
    menuLinkSnapshotRef.current = null;
    hoveredLinkRef.current = null;
    setHoveredLink(null);
    setTerminalMenu({ x: event.clientX, y: event.clientY, selection, linkUri });
  };

  return (
    <Box
      h="full"
      w="full"
      bg="bg.panel"
      overflow="hidden"
      visibility={isVisible ? 'visible' : 'hidden'}
      position={isVisible ? 'relative' : 'absolute'}
      top={0}
      left={0}
      right={0}
      bottom={0}
      onPointerDownCapture={(event) => {
        if (event.button !== 0) return;
        const target = event.target as Element | null;
        if (
          target?.closest(
            'input, textarea, button, [role="dialog"], [data-terminal-menu], .xterm-helper-textarea',
          )
        ) {
          return;
        }
        if (!isFocused) onActivate();
        requestAnimationFrame(() => xtermRef.current?.focus());
      }}
      onMouseDownCapture={(event) => {
        if (event.button === 2) {
          menuLinkSnapshotRef.current = hoveredLinkRef.current?.uri ?? null;
        }
      }}
      onContextMenu={handleTerminalContextMenu}
      onMouseLeave={() => {
        hoveredLinkRef.current = null;
        setHoveredLink(null);
      }}
    >
      <Box
        position="absolute"
        inset={0}
        zIndex={5}
        pointerEvents="none"
        border="2px solid"
        borderColor="orange.400"
        boxShadow="inset 0 0 28px rgba(251, 146, 60, 0.22)"
        opacity={showBellFlash ? 1 : 0}
        transition="opacity 180ms ease"
      />
      <Box
        css={{
          position: 'absolute',
          top: `${pillPos.y}px`,
          left: `${pillPos.x}px`,
          zIndex: 30,
          cursor: 'grab',
          userSelect: 'none',
        }}
        bg="bg.panel"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="full"
        px={1.5}
        py={1}
        boxShadow="sm"
        onPointerDown={handlePillPointerDown}
      >
        <HStack gap={1}>
          <IconButton
            aria-label={isRecording ? 'Stop and export recording' : 'Start terminal recording'}
            title={
              isRecording
                ? 'Stop and export recording'
                : 'Start terminal recording (drag the pill to move it)'
            }
            size="2xs"
            variant="subtle"
            colorPalette={isRecording ? 'red' : 'gray'}
            onClick={() => {
              if (wasDragRef.current) {
                wasDragRef.current = false;
                return;
              }
              void toggleRecording();
            }}
          >
            {isRecording ? <LuSquare /> : <LuCircle />}
          </IconButton>
          {isRecording && (
            <Text fontSize="10px" color="red.fg" fontWeight="bold" pr={1}>
              REC
            </Text>
          )}
        </HStack>
      </Box>
      {hoveredLink && (
        <Box
          className="xterm-hover"
          role="tooltip"
          position="fixed"
          top={`${hoveredLink.y}px`}
          left={`${hoveredLink.x}px`}
          zIndex={40}
          pointerEvents="none"
          bg="bg.panel"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          boxShadow="lg"
          px={2}
          py={1.5}
          maxW="420px"
        >
          <Text fontSize="11px" color="fg.default" fontFamily="monospace" wordBreak="break-all">
            {hoveredLink.uri}
          </Text>
          <Text fontSize="10px" color="fg.subtle" mt={1}>
            {t('terminal.linkOpenHint')}
          </Text>
        </Box>
      )}
      {showSearch && (
        <Box
          position="absolute"
          top={2}
          right={4}
          zIndex={10}
          bg="bg.panel"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          boxShadow="lg"
          p={2}
        >
          <HStack gap={2}>
            <Icon as={LuSearch} color="fg.subtle" boxSize="14px" />
            <Input
              ref={searchInputRef}
              autoFocus
              size="xs"
              w="150px"
              placeholder={t('terminal.searchPlaceholder')}
              value={searchText}
              onChange={(e) => {
                const text = e.target.value;
                setSearchText(text);
                findInTerminal(text, 'next', true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  findInTerminal(searchText, e.shiftKey ? 'previous' : 'next');
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  closeTerminalSearch();
                  xtermRef.current?.focus();
                }
              }}
            />
            {searchFeedback && (
              <Text
                role="status"
                aria-live="polite"
                fontSize="10px"
                fontWeight={searchFeedback.kind === 'none' ? '600' : '400'}
                color={searchFeedback.kind === 'none' ? 'red.fg' : 'fg.subtle'}
                whiteSpace="nowrap"
                minW="52px"
              >
                {searchFeedback.kind === 'none'
                  ? t('terminal.searchNoResults')
                  : t('terminal.searchResults', {
                      current: searchFeedback.current,
                      total: searchFeedback.total,
                    })}
              </Text>
            )}
            <IconButton
              aria-label={t('terminal.previous')}
              size="xs"
              variant="ghost"
              onClick={() => findInTerminal(searchText, 'previous')}
            >
              <LuChevronUp />
            </IconButton>
            <IconButton
              aria-label={t('terminal.next')}
              size="xs"
              variant="ghost"
              onClick={() => findInTerminal(searchText, 'next')}
            >
              <LuChevronDown />
            </IconButton>
            <IconButton
              aria-label={t('terminal.closeSearch')}
              size="xs"
              variant="ghost"
              onClick={() => {
                closeTerminalSearch();
                xtermRef.current?.focus();
              }}
            >
              <LuX />
            </IconButton>
          </HStack>
        </Box>
      )}
      {terminalMenu && (
        <TerminalContextMenu
          x={terminalMenu.x}
          y={terminalMenu.y}
          linkUri={terminalMenu.linkUri}
          hasSelection={terminalMenu.selection.length > 0}
          onClose={() => setTerminalMenu(null)}
          onOpenLink={openExternalLink}
          onCopyLink={(uri) => void copyTerminalText(uri, t('terminal.linkCopied'))}
          onCopySelection={() =>
            void copyTerminalText(terminalMenu.selection, t('terminal.selectionCopied'))
          }
          onPaste={() => void pasteIntoTerminal()}
          onSelectAll={() => xtermRef.current?.selectAll()}
        />
      )}
      <SshAuthPromptModal
        prompt={authPrompt}
        onSubmit={submitAuthPrompt}
        onCancel={cancelAuthPrompt}
      />

      <HostKeyModal
        prompt={hostKeyPrompt}
        onAccept={acceptHostKey}
        onReject={() => setHostKeyPrompt(null)}
      />
      <div ref={terminalRef} style={{ height: '100%', width: '100%' }} />
    </Box>
  );
};

export { TerminalInstance };

// ─────────────────────────────────────────────────────────────
// Multi-terminal container — renders ALL open tabs, hiding
// the inactive ones so they stay alive in the background.
// ─────────────────────────────────────────────────────────────

interface TerminalContainerProps {
  isViewVisible?: boolean;
  paneSessionIds: string[];
  paneLayout: WorkspacePaneLayout;
  broadcastInput?: boolean;
  onActivateSession: (sessionId: string) => void;
  splitRatios?: PaneSplitRatios;
  onSplitRatioChange?: (axis: 'column' | 'row', ratio: number) => void;
  onPaneSessionChange?: (panes: string[]) => void;
}

interface PanePlacement {
  gridColumn: string;
  gridRow: string;
}

const panePlacement = (
  index: number,
  paneCount: number,
  layout: WorkspacePaneLayout,
): PanePlacement => {
  if (layout === 'rows' && paneCount === 2) {
    return { gridColumn: '1', gridRow: `${index + 1}` };
  }
  if (layout === 'grid' && paneCount >= 3) {
    return { gridColumn: `${(index % 2) + 1}`, gridRow: `${Math.floor(index / 2) + 1}` };
  }
  return { gridColumn: `${index + 1}`, gridRow: '1' };
};

const TerminalContainer: React.FC<TerminalContainerProps> = ({
  isViewVisible = true,
  paneSessionIds,
  paneLayout,
  broadcastInput = false,
  onActivateSession,
  splitRatios = DEFAULT_PANE_SPLIT_RATIOS,
  onSplitRatioChange,
  onPaneSessionChange,
}) => {
  const { t } = useTranslation();
  const openTabs = useSessionStore((state) => state.openTabs);
  const activeSessionId = useSessionStore((state) => state.activeSessionId);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const visibleIds = paneSessionIds
    .filter((id, index, ids) => openTabs.includes(id) && ids.indexOf(id) === index)
    .slice(0, 4);
  if (visibleIds.length === 0 && activeSessionId && openTabs.includes(activeSessionId)) {
    visibleIds.push(activeSessionId);
  }
  const hasColumns = paneLayout !== 'rows' && visibleIds.length > 1;
  const hasRows = (paneLayout === 'rows' || paneLayout === 'grid') && visibleIds.length > 1;
  const gridTemplateColumns = hasColumns ? paneGridTemplate(splitRatios.columnRatio) : '1fr';
  const gridTemplateRows = hasRows ? paneGridTemplate(splitRatios.rowRatio) : '1fr';

  // Dragging a divider reports the pointer position as a share of the grid
  // track; the clamped ratio flows into the grid templates and the xterm
  // ResizeObserver refits both terminals live.
  const beginDividerDrag = (axis: 'column' | 'row') => (event: React.PointerEvent) => {
    if (!onSplitRatioChange || event.button !== 0) return;
    event.preventDefault();
    const bounds = gridRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const move = (clientPosition: number) => {
      const share =
        axis === 'column'
          ? (clientPosition - bounds.left) / bounds.width
          : (clientPosition - bounds.top) / bounds.height;
      onSplitRatioChange(axis, Math.min(MAX_PANE_RATIO, Math.max(MIN_PANE_RATIO, share)));
    };
    move(axis === 'column' ? event.clientX : event.clientY);
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const onMove = (moveEvent: PointerEvent) => {
      move(axis === 'column' ? moveEvent.clientX : moveEvent.clientY);
    };
    const onEnd = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onEnd);
      target.removeEventListener('pointercancel', onEnd);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onEnd);
    target.addEventListener('pointercancel', onEnd);
  };

  return (
    <Box
      ref={gridRef}
      flex={1}
      display="grid"
      position="relative"
      h="full"
      w="full"
      bg="border.subtle"
      gap="1px"
      overflow="hidden"
      gridTemplateColumns={gridTemplateColumns}
      gridTemplateRows={gridTemplateRows}
    >
      {hasColumns && (
        <Box
          position="absolute"
          top={0}
          bottom={0}
          left={`calc(${splitRatios.columnRatio * 100}% - 2px)`}
          w="4px"
          cursor="col-resize"
          zIndex={2}
          _hover={{ bg: 'blue.muted' }}
          aria-label={t('terminal.resizeColumnsDivider')}
          role="separator"
          aria-orientation="vertical"
          onPointerDown={beginDividerDrag('column')}
        />
      )}
      {hasRows && (
        <Box
          position="absolute"
          left={0}
          right={0}
          top={`calc(${splitRatios.rowRatio * 100}% - 2px)`}
          h="4px"
          cursor="row-resize"
          zIndex={2}
          _hover={{ bg: 'blue.muted' }}
          aria-label={t('terminal.resizeRowsDivider')}
          role="separator"
          aria-orientation="horizontal"
          onPointerDown={beginDividerDrag('row')}
        />
      )}
      {openTabs.map((tabId) => {
        const paneIndex = visibleIds.indexOf(tabId);
        const isPaneVisible = paneIndex >= 0 && isViewVisible;
        const placement =
          paneIndex >= 0 ? panePlacement(paneIndex, visibleIds.length, paneLayout) : undefined;
        return (
          <Box
            key={tabId}
            position={isPaneVisible ? 'relative' : 'absolute'}
            inset={isPaneVisible ? undefined : 0}
            visibility={isPaneVisible ? 'visible' : 'hidden'}
            gridColumn={isPaneVisible ? placement?.gridColumn : undefined}
            gridRow={isPaneVisible ? placement?.gridRow : undefined}
            minW={0}
            minH={0}
            h="full"
            w="full"
            bg="bg.panel"
            overflow="hidden"
            onDragOver={(event) => {
              if (!onPaneSessionChange || paneIndex < 0) return;
              if (!event.dataTransfer.types.includes(SESSION_DRAG_MIME)) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
            }}
            onDrop={(event) => {
              if (!onPaneSessionChange || paneIndex < 0) return;
              const raw = event.dataTransfer.getData(SESSION_DRAG_MIME);
              if (!raw) return;
              event.preventDefault();
              try {
                const dragged = JSON.parse(raw) as { sessionId?: unknown };
                if (typeof dragged.sessionId !== 'string') return;
                onPaneSessionChange(movePaneSession(visibleIds, paneIndex, dragged.sessionId));
              } catch {
                // Ignore malformed drag payloads.
              }
            }}
          >
            <TerminalInstance
              sessionId={tabId}
              isVisible={isPaneVisible}
              isFocused={tabId === activeSessionId && isViewVisible}
              broadcastTargets={
                broadcastInput && visibleIds.length > 1
                  ? visibleIds.filter((id) => id !== tabId)
                  : []
              }
              onActivate={() => onActivateSession(tabId)}
            />
          </Box>
        );
      })}
      {openTabs.length === 0 && (
        <Box
          display="flex"
          alignItems="center"
          justifyContent="center"
          h="full"
          w="full"
          color="fg.subtle"
          bg="bg.panel"
        >
          <Box textAlign="center">
            <Box fontSize="48px" mb={4} opacity={0.3}>
              ?
            </Box>
            <Box fontSize="14px" fontWeight="500">
              {t('terminal.noOpenSessions')}
            </Box>
            <Box fontSize="12px" mt={1} opacity={0.6}>
              {t('terminal.noOpenHint')}
            </Box>
          </Box>
        </Box>
      )}
    </Box>
  );
};

export default TerminalContainer;
