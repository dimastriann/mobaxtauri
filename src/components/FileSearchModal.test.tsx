import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Provider } from './ui/provider';
import FileSearchModal from './FileSearchModal';
import { useLocaleStore } from '../store/useLocaleStore';
import type { FileSearchResult, SearchOutcome } from '../types/fileSearch';

const invoke = () =>
  (
    window as unknown as {
      __TAURI_INTERNALS__: { invoke: ReturnType<typeof vi.fn> };
    }
  ).__TAURI_INTERNALS__.invoke;

const callsFor = (command: string) =>
  invoke().mock.calls.filter(([calledCommand]) => calledCommand === command);

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

const folderResult: FileSearchResult = {
  name: 'Report Folder',
  path: '/srv/Report Folder',
  parentPath: '/srv',
  relativePath: 'Report Folder',
  isDir: true,
  size: 0,
  modified: 1_700_000_000,
};

const fileResult: FileSearchResult = {
  name: 'report.txt',
  path: '/srv/nested/report.txt',
  parentPath: '/srv/nested',
  relativePath: 'nested/report.txt',
  isDir: false,
  size: 2048,
  modified: 1_700_000_100,
};

const doneOutcome = (results: FileSearchResult[]): SearchOutcome => ({
  results,
  cancelled: false,
  truncated: false,
  scannedDirectories: 4,
  scannedEntries: 12,
  skippedDirectories: 0,
});

const renderModal = (
  overrides: Partial<React.ComponentProps<typeof FileSearchModal>> = {},
  onReveal = vi.fn(),
  onClose = vi.fn(),
) => {
  render(
    <Provider>
      <FileSearchModal
        isOpen
        scope="local"
        rootPath={'C:\\Users\\demo'}
        sessionId={null}
        onClose={onClose}
        onReveal={onReveal}
        {...overrides}
      />
    </Provider>,
  );
  return { onReveal, onClose };
};

describe('FileSearchModal', () => {
  beforeEach(() => {
    invoke().mockReset();
    useLocaleStore.setState({ locale: 'en' });
  });

  it('starts a local recursive search and reveals a result', async () => {
    const outcome = doneOutcome([folderResult, fileResult]);
    invoke().mockImplementation(async (command: string) => {
      if (command === 'local_search_files') return outcome;
      return null;
    });
    const { onReveal } = renderModal();

    const searchButton = screen.getByRole('button', { name: 'Search' });
    expect(searchButton).toBeDisabled();
    const input = screen.getByLabelText('Filename search');
    fireEvent.change(input, { target: { value: '  REPORT  ' } });
    expect(searchButton).toBeEnabled();
    fireEvent.click(searchButton);

    await waitFor(() => expect(screen.getByText('Results: 2')).toBeInTheDocument());
    const call = invoke().mock.calls.find(([command]) => command === 'local_search_files');
    expect(call?.[1]).toEqual({
      searchId: expect.any(String),
      rootPath: 'C:\\Users\\demo',
      query: 'REPORT',
    });
    expect(screen.getByText('Scanned 4 folders and 12 entries')).toBeInTheDocument();
    expect(screen.getByText('nested/report.txt')).toBeInTheDocument();

    const row = screen.getByText('report.txt').closest<HTMLElement>('[role="option"]');
    expect(row).not.toBeNull();
    fireEvent.click(row!);
    expect(row).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Reveal in folder' }));
    expect(onReveal).toHaveBeenCalledWith(fileResult);
  });

  it('searches remote folders and supports keyboard and double-click reveal', async () => {
    const outcome = doneOutcome([folderResult, fileResult]);
    invoke().mockImplementation(async (command: string) => {
      if (command === 'sftp_search_files') return outcome;
      return null;
    });
    const onEditRemote = vi.fn();
    const { onReveal } = renderModal({
      scope: 'remote',
      rootPath: '/srv',
      sessionId: 'ssh-prod',
      onEditRemote,
    });

    fireEvent.change(screen.getByLabelText('Filename search'), { target: { value: 'report' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => expect(screen.getByText('Results: 2')).toBeInTheDocument());
    expect(callsFor('sftp_search_files')[0]?.[1]).toEqual({
      searchId: expect.any(String),
      sessionId: 'ssh-prod',
      rootPath: '/srv',
      query: 'report',
    });

    const listbox = screen.getByRole('listbox', { name: 'Search results' });
    fireEvent.keyDown(listbox, { key: 'ArrowDown' });
    fireEvent.keyDown(listbox, { key: 'Enter' });
    expect(onReveal).toHaveBeenLastCalledWith(fileResult);

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onEditRemote).toHaveBeenCalledWith(fileResult);

    fireEvent.doubleClick(screen.getAllByRole('option')[0]);
    expect(onReveal).toHaveBeenLastCalledWith(folderResult);
  });

  it('cancels an in-flight search and renders partial results', async () => {
    const pending = deferred<SearchOutcome>();
    invoke().mockImplementation(async (command: string) => {
      if (command === 'local_search_files') return pending.promise;
      if (command === 'file_search_cancel') return true;
      return null;
    });
    renderModal();

    fireEvent.change(screen.getByLabelText('Filename search'), { target: { value: 'rep' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(screen.getByRole('status')).toHaveTextContent('Searching folders...');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel search' }));
    await waitFor(() =>
      expect(callsFor('file_search_cancel')[0]?.[1]).toEqual({
        searchId: expect.any(String),
      }),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Cancelling...');

    pending.resolve({
      results: [fileResult],
      cancelled: true,
      truncated: false,
      scannedDirectories: 1,
      scannedEntries: 2,
      skippedDirectories: 0,
    });

    await waitFor(() =>
      expect(screen.getByText('Search cancelled. Partial results are shown.')).toBeInTheDocument(),
    );
    expect(screen.getByText('report.txt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reveal in folder' })).toBeEnabled();
  });

  it('shows empty, truncated and error states with retry', async () => {
    invoke().mockImplementationOnce(async () => {
      throw new Error('SFTP session not found');
    });
    const { onReveal } = renderModal();

    fireEvent.change(screen.getByLabelText('Filename search'), { target: { value: 'log' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Search failed'));
    expect(screen.getByRole('alert')).toHaveTextContent('SFTP session not found');

    invoke().mockImplementationOnce(async () => ({
      results: [fileResult],
      cancelled: false,
      truncated: true,
      scannedDirectories: 2000,
      scannedEntries: 9000,
      skippedDirectories: 1,
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(
        screen.getByText('Search hit the safety limit; results may be incomplete.'),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText('report.txt')).toBeInTheDocument();
    expect(onReveal).not.toHaveBeenCalled();

    invoke().mockImplementationOnce(async () => doneOutcome([]));
    fireEvent.change(screen.getByLabelText('Filename search'), { target: { value: 'nothing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() =>
      expect(screen.getByText('No matching files or folders in this folder.')).toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Reveal in folder' })).toBeDisabled();
  });

  it('cancels an active search when closed', async () => {
    const pending = deferred<SearchOutcome>();
    invoke().mockImplementation(async (command: string) => {
      if (command === 'local_search_files') return pending.promise;
      if (command === 'file_search_cancel') return true;
      return null;
    });
    const { onClose } = renderModal();

    fireEvent.change(screen.getByLabelText('Filename search'), { target: { value: 'rep' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).toHaveBeenCalled();
    expect(callsFor('file_search_cancel')[0]?.[1]).toEqual({
      searchId: expect.any(String),
    });
    pending.resolve(doneOutcome([fileResult]));
  });

  it('disables search when the pane has no folder', () => {
    renderModal({ rootPath: null });
    expect(screen.getByText('This pane has no folder to search.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filename search'), { target: { value: 'rep' } });
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reveal in folder' })).toBeDisabled();
  });
});
