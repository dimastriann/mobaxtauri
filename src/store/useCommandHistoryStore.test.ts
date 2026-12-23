import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCommandHistoryStore } from './useCommandHistoryStore';

const invokeMock = () =>
  (
    window as unknown as {
      __TAURI_INTERNALS__: { invoke: ReturnType<typeof vi.fn> };
    }
  ).__TAURI_INTERNALS__.invoke;

describe('useCommandHistoryStore', () => {
  beforeEach(() => {
    invokeMock().mockReset();
    useCommandHistoryStore.setState({
      enabled: false,
      skipSensitive: true,
      count: 0,
      pinnedCount: 0,
      ready: false,
    });
  });

  it('loads status and updates enabled/sensitive settings', async () => {
    invokeMock().mockResolvedValueOnce({
      enabled: false,
      skipSensitive: true,
      count: 3,
      pinnedCount: 1,
    });
    await useCommandHistoryStore.getState().loadStatus();
    expect(useCommandHistoryStore.getState()).toMatchObject({
      enabled: false,
      skipSensitive: true,
      count: 3,
      pinnedCount: 1,
      ready: true,
    });

    invokeMock().mockResolvedValueOnce({
      enabled: true,
      skipSensitive: false,
      count: 3,
      pinnedCount: 1,
    });
    await useCommandHistoryStore.getState().setEnabled(true);
    expect(useCommandHistoryStore.getState().enabled).toBe(true);

    invokeMock().mockResolvedValueOnce({
      enabled: true,
      skipSensitive: true,
      count: 3,
      pinnedCount: 1,
    });
    await useCommandHistoryStore.getState().setSkipSensitive(true);
    expect(useCommandHistoryStore.getState().skipSensitive).toBe(true);
    const calls = invokeMock().mock.calls;
    expect(calls[calls.length - 1].slice(0, 2)).toEqual([
      'command_history_set_skip_sensitive',
      { skipSensitive: true },
    ]);
  });

  it('does not record while disabled and increments count when stored', async () => {
    const input = {
      command: 'ls',
      sessionId: 'ssh-1',
      sessionName: 'Production',
      sessionKind: 'ssh',
    };
    expect(await useCommandHistoryStore.getState().record(input)).toBeNull();
    expect(invokeMock()).not.toHaveBeenCalled();

    useCommandHistoryStore.setState({ enabled: true, count: 0 });
    invokeMock().mockResolvedValueOnce({
      id: 'cmd-1',
      command: 'ls',
      sessionId: 'ssh-1',
      sessionName: 'Production',
      sessionKind: 'ssh',
      pinned: false,
      timestamp: 100,
    });
    const entry = await useCommandHistoryStore.getState().record(input);
    expect(entry?.id).toBe('cmd-1');
    expect(useCommandHistoryStore.getState().count).toBe(1);
  });

  it('searches, deletes, pins, and clears through the backend', async () => {
    invokeMock().mockResolvedValueOnce([]);
    expect(await useCommandHistoryStore.getState().search({ text: 'git' })).toEqual([]);
    const calls = invokeMock().mock.calls;
    expect(calls[calls.length - 1].slice(0, 2)).toEqual([
      'command_history_search',
      { query: { text: 'git' } },
    ]);

    invokeMock().mockResolvedValueOnce(true);
    invokeMock().mockResolvedValueOnce({
      enabled: true,
      skipSensitive: true,
      count: 1,
      pinnedCount: 1,
    });
    expect(await useCommandHistoryStore.getState().setPinned('cmd-1', true)).toBe(true);
    expect(invokeMock().mock.calls.map((call: unknown[]) => call.slice(0, 2))).toContainEqual([
      'command_history_set_pinned',
      { id: 'cmd-1', pinned: true },
    ]);

    invokeMock().mockResolvedValueOnce(true);
    invokeMock().mockResolvedValueOnce({
      enabled: true,
      skipSensitive: true,
      count: 0,
      pinnedCount: 0,
    });
    expect(await useCommandHistoryStore.getState().deleteEntry('cmd-1')).toBe(true);

    invokeMock().mockResolvedValueOnce(2);
    invokeMock().mockResolvedValueOnce({
      enabled: true,
      skipSensitive: true,
      count: 0,
      pinnedCount: 0,
    });
    expect(await useCommandHistoryStore.getState().clearAll()).toBe(2);
    expect(useCommandHistoryStore.getState().count).toBe(0);
  });
});
