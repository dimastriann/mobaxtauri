import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { emit } from '@tauri-apps/api/event';
import { sendSnippet } from '../utils/sendSnippet';
import { Provider } from './ui/provider';
import { SnippetPreview } from './SnippetPreview';
import { useSessionStore, type Session } from '../store/useSessionStore';
import { useLocaleStore } from '../store/useLocaleStore';

vi.mock('@tauri-apps/api/event', () => ({ emit: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const target: Session = { id: 'local', name: 'Local', type: 'local', status: 'connected' };
const snippet = { id: 'test', name: 'Test', command: 'echo {{word}}', parameterized: true };

beforeEach(() => {
  vi.resetAllMocks();
  useLocaleStore.setState({ locale: 'en' });
  useSessionStore.setState({
    sessions: [target],
    activeSessionId: target.id,
    openTabs: [target.id],
  });
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.mocked(invoke).mockResolvedValueOnce(['word']);
});

async function openPreview() {
  const onClose = vi.fn();
  render(
    <Provider>
      <SnippetPreview send={sendSnippet} target={target} snippet={snippet} onClose={onClose} />
    </Provider>,
  );
  const input = await screen.findByLabelText('word');
  const run = screen.getByRole('button', { name: 'Run' });
  return { input, run, onClose };
}

it('runs only the latest preview once', async () => {
  const { input, run } = await openPreview();
  let resolveOld!: (value: string) => void;
  vi.mocked(invoke)
    .mockReturnValueOnce(
      new Promise<string>((resolve) => {
        resolveOld = resolve;
      }),
    )
    .mockResolvedValueOnce('echo new');
  fireEvent.change(input, { target: { value: 'old' } });
  fireEvent.change(input, { target: { value: 'new' } });
  await screen.findByDisplayValue('echo new');
  await act(async () => resolveOld('echo old'));
  fireEvent.click(run);
  fireEvent.click(run);
  expect(emit).toHaveBeenCalledTimes(1);
  expect(emit).toHaveBeenCalledWith('snippet-execute-local', 'echo new\n');
});

it('invalidates a preview on session change and cancels without sending', async () => {
  const { input, run, onClose } = await openPreview();
  vi.mocked(invoke).mockResolvedValueOnce('echo word');
  fireEvent.change(input, { target: { value: 'word' } });
  await screen.findByDisplayValue('echo word');
  act(() => useSessionStore.setState({ activeSessionId: 'another' }));
  act(() => useSessionStore.setState({ activeSessionId: target.id }));
  await waitFor(() => expect(run).toHaveProperty('disabled', true));
  fireEvent.click(run);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(emit).not.toHaveBeenCalled();
});
