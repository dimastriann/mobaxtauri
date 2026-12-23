import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Provider } from './ui/provider';
import CommandHistoryModal from './CommandHistoryModal';
import { useCommandHistoryStore } from '../store/useCommandHistoryStore';
import { useSessionStore } from '../store/useSessionStore';
import { useLocaleStore } from '../store/useLocaleStore';
import type { CommandHistoryEntry } from '../types/commandHistory';

const { askMock } = vi.hoisted(() => ({ askMock: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: askMock }));

const invoke = () =>
  (
    window as unknown as {
      __TAURI_INTERNALS__: { invoke: ReturnType<typeof vi.fn> };
    }
  ).__TAURI_INTERNALS__.invoke;

const now = Date.now();
const entries: CommandHistoryEntry[] = [
  {
    id: 'cmd-pinned',
    command: 'docker ps',
    sessionId: 'ssh-prod',
    sessionName: 'Production',
    sessionKind: 'ssh',
    cwd: '/srv/app',
    exitCode: 0,
    pinned: true,
    timestamp: now - 60_000,
  },
  {
    id: 'cmd-git',
    command: 'git status',
    sessionId: 'ssh-prod',
    sessionName: 'Production',
    sessionKind: 'ssh',
    cwd: '/srv/app',
    exitCode: 1,
    pinned: false,
    timestamp: now - 120_000,
  },
  {
    id: 'cmd-ls',
    command: 'ls -la',
    sessionId: 'local',
    sessionName: 'Local Terminal',
    sessionKind: 'local',
    pinned: false,
    timestamp: now - 180_000,
  },
];

const renderModal = () => {
  const onClose = vi.fn();
  const onPaste = vi.fn().mockReturnValue(true);
  const onRun = vi.fn().mockReturnValue(true);
  render(
    <Provider>
      <CommandHistoryModal isOpen onClose={onClose} onPaste={onPaste} onRun={onRun} />
    </Provider>,
  );
  return { onClose, onPaste, onRun };
};

describe('CommandHistoryModal', () => {
  beforeEach(() => {
    askMock.mockReset();
    invoke().mockReset();
    useLocaleStore.setState({ locale: 'en' });
    useSessionStore.setState({
      sessions: [
        {
          id: 'ssh-prod',
          name: 'Production',
          type: 'ssh',
          host: 'prod',
          user: 'deploy',
          status: 'connected',
        },
        { id: 'local', name: 'Local Terminal', type: 'local', status: 'connected' },
      ],
      activeSessionId: 'ssh-prod',
    });
    useCommandHistoryStore.setState({
      enabled: true,
      skipSensitive: true,
      count: 3,
      pinnedCount: 1,
      ready: true,
    });
    invoke().mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      const state = useCommandHistoryStore.getState();
      if (command === 'command_history_status') {
        return {
          enabled: state.enabled,
          skipSensitive: state.skipSensitive,
          count: state.count,
          pinnedCount: state.pinnedCount,
        };
      }
      if (command === 'command_history_set_enabled') {
        return {
          enabled: Boolean(args?.enabled),
          skipSensitive: state.skipSensitive,
          count: state.count,
          pinnedCount: state.pinnedCount,
        };
      }
      if (command === 'command_history_search') return entries;
      if (command === 'command_history_set_pinned') return true;
      if (command === 'command_history_delete') return true;
      if (command === 'command_history_clear_all') return 2;
      return null;
    });
  });

  it('shows the opt-in state and enables capture from the modal', async () => {
    useCommandHistoryStore.setState({
      enabled: false,
      count: 0,
      pinnedCount: 0,
      ready: true,
    });
    renderModal();
    expect(screen.getByText('Command history is off')).toBeInTheDocument();
    expect(
      screen.getByText(/Commands are stored locally on disk when enabled/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Enable command history' }));
    await waitFor(() => expect(useCommandHistoryStore.getState().enabled).toBe(true));
    expect(await screen.findByText('docker ps')).toBeInTheDocument();
  });

  it('renders badges, pins, exit codes, and supports paste/run shortcuts', async () => {
    const { onPaste, onRun, onClose } = renderModal();
    expect(await screen.findByText('docker ps')).toBeInTheDocument();
    expect(screen.getAllByText('Production')).toHaveLength(2);
    expect(screen.getByText('Local Terminal')).toBeInTheDocument();
    expect(screen.getByText('exit 0')).toBeInTheDocument();
    expect(screen.getByText('exit 1')).toBeInTheDocument();
    expect(screen.getAllByText('app')).toHaveLength(2);

    const input = screen.getByPlaceholderText(/Search command history/i);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onPaste).toHaveBeenCalledWith('docker ps');
    expect(onRun).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(onRun).toHaveBeenCalledWith('docker ps');
    expect(onClose).toHaveBeenCalled();
  });

  it('navigates with arrows and reports when no terminal can accept the command', async () => {
    const onPaste = vi.fn().mockReturnValue(false);
    render(
      <Provider>
        <CommandHistoryModal isOpen onClose={vi.fn()} onPaste={onPaste} onRun={vi.fn()} />
      </Provider>,
    );
    await screen.findByText('docker ps');
    const input = screen.getByPlaceholderText(/Search command history/i);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onPaste).toHaveBeenCalledWith('git status');
    expect(
      await screen.findByText(/No connected terminal can accept this command/),
    ).toBeInTheDocument();
  });
  it('sends scope filters and search text to the backend', async () => {
    renderModal();
    await screen.findByText('docker ps');
    const searchQueries = () =>
      invoke()
        .mock.calls.filter((call: unknown[]) => call[0] === 'command_history_search')
        .map(
          (call: unknown[]) =>
            (
              call[1] as {
                query?: { sessionId?: string; pinnedOnly?: boolean; text?: string };
              }
            )?.query ?? {},
        );
    fireEvent.click(screen.getByRole('button', { name: 'This session' }));
    await waitFor(() =>
      expect(
        searchQueries().some((query) => query.sessionId === 'ssh-prod' && !query.pinnedOnly),
      ).toBe(true),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Pinned' }));
    await waitFor(() =>
      expect(searchQueries().some((query) => query.pinnedOnly === true)).toBe(true),
    );

    fireEvent.change(screen.getByPlaceholderText(/Search command history/i), {
      target: { value: 'git status' },
    });
    await waitFor(
      () => expect(searchQueries().some((query) => query.text === 'git status')).toBe(true),
      { timeout: 1200 },
    );
  });
  it('pins, deletes, and clears entries with confirmation', async () => {
    askMock.mockResolvedValueOnce(true);
    renderModal();
    await screen.findByText('docker ps');

    fireEvent.click(screen.getByRole('button', { name: 'Unpin command docker ps' }));
    await waitFor(() =>
      expect(invoke().mock.calls.map((call: unknown[]) => call.slice(0, 2))).toContainEqual([
        'command_history_set_pinned',
        { id: 'cmd-pinned', pinned: false },
      ]),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete command ls -la' }));
    await waitFor(() => expect(screen.queryByText('ls -la')).not.toBeInTheDocument());
    expect(invoke().mock.calls.map((call: unknown[]) => call.slice(0, 2))).toContainEqual([
      'command_history_delete',
      { id: 'cmd-ls' },
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    await waitFor(() =>
      expect(invoke().mock.calls.map((call: unknown[]) => call[0])).toContain(
        'command_history_clear_all',
      ),
    );
    expect(askMock).toHaveBeenCalledWith(
      'Delete all stored command history? This cannot be undone.',
      expect.objectContaining({ kind: 'warning' }),
    );
    await waitFor(() => expect(screen.queryByRole('option')).not.toBeInTheDocument());
    expect(screen.getByText('No commands recorded yet')).toBeInTheDocument();
  });
});
