import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Provider } from './ui/provider';
import { CommandHistorySettings } from './SettingsModal';
import { useCommandHistoryStore } from '../store/useCommandHistoryStore';
import { useLocaleStore } from '../store/useLocaleStore';

const { askMock, writeTextMock } = vi.hoisted(() => ({
  askMock: vi.fn(),
  writeTextMock: vi.fn(),
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({
  ask: askMock,
  open: vi.fn(),
  save: vi.fn(),
}));
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({
  writeText: writeTextMock,
}));

const invoke = () =>
  (
    window as unknown as {
      __TAURI_INTERNALS__: { invoke: ReturnType<typeof vi.fn> };
    }
  ).__TAURI_INTERNALS__.invoke;

describe('CommandHistorySettings', () => {
  beforeEach(() => {
    askMock.mockReset();
    writeTextMock.mockReset();
    invoke().mockReset();
    useLocaleStore.setState({ locale: 'en' });
    useCommandHistoryStore.setState({
      enabled: false,
      skipSensitive: true,
      count: 0,
      pinnedCount: 0,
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
        return { ...state, enabled: Boolean(args?.enabled) };
      }
      if (command === 'command_history_set_skip_sensitive') {
        return { ...state, skipSensitive: Boolean(args?.skipSensitive) };
      }
      if (command === 'command_history_clear_all') return 2;
      return null;
    });
  });

  it('toggles capture and sensitive filtering through the backend', async () => {
    render(
      <Provider>
        <CommandHistorySettings />
      </Provider>,
    );
    expect(screen.getByText('Command History')).toBeInTheDocument();
    expect(screen.getByText(/stored locally in plain text/)).toBeInTheDocument();
    expect(screen.getByText('0 stored')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Capture command history' }));
    await waitFor(() => expect(useCommandHistoryStore.getState().enabled).toBe(true));
    expect(invoke().mock.calls.map((call: unknown[]) => call[0])).toContain(
      'command_history_set_enabled',
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Skip sensitive-looking commands' }));
    await waitFor(() => expect(useCommandHistoryStore.getState().skipSensitive).toBe(false));
    expect(invoke().mock.calls.map((call: unknown[]) => call[0])).toContain(
      'command_history_set_skip_sensitive',
    );
  });

  it('copies shell integration snippets and clears history with confirmation', async () => {
    askMock.mockResolvedValueOnce(true);
    useCommandHistoryStore.setState({ count: 2, ready: true });
    render(
      <Provider>
        <CommandHistorySettings />
      </Provider>,
    );

    expect(screen.getByText('Shell integration')).toBeInTheDocument();
    const select = screen.getByLabelText('Shell for integration snippet');
    const bashSnippet = screen.getByText(/133;A/);
    expect(bashSnippet.textContent).toContain('PROMPT_COMMAND=');
    expect(screen.getByText('Add to ~/.bashrc')).toBeInTheDocument();

    fireEvent.change(select, { target: { value: 'zsh' } });
    expect(screen.getByText(/add-zsh-hook/)).toBeInTheDocument();
    expect(screen.getByText('Add to ~/.zshrc')).toBeInTheDocument();

    writeTextMock.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Copy snippet' }));
    await waitFor(() => expect(writeTextMock).toHaveBeenCalled());
    expect(writeTextMock.mock.calls[0][0]).toContain('add-zsh-hook');

    fireEvent.click(screen.getByRole('button', { name: 'Clear command history' }));
    await waitFor(() =>
      expect(invoke().mock.calls.map((call: unknown[]) => call[0])).toContain(
        'command_history_clear_all',
      ),
    );
    expect(askMock).toHaveBeenCalledWith(
      'Delete all stored command history? This cannot be undone.',
      expect.objectContaining({ kind: 'warning' }),
    );
  });
});
