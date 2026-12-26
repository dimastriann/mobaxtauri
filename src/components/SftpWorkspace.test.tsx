import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Provider } from './ui/provider';
import SftpWorkspace from './SftpWorkspace';
import { useSftpStore, type SftpFile } from '../store/useSftpStore';
import { useLocalFilesStore } from '../store/useLocalFilesStore';
import { useSessionStore } from '../store/useSessionStore';
import { useLocaleStore } from '../store/useLocaleStore';
import type { LocalFileEntry } from '../types/localFiles';
import type { FileSearchResult } from '../types/fileSearch';

const { askMock, writeTextMock } = vi.hoisted(() => ({
  askMock: vi.fn(),
  writeTextMock: vi.fn(),
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: askMock }));
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ writeText: writeTextMock }));

const invoke = () =>
  (
    window as unknown as {
      __TAURI_INTERNALS__: { invoke: ReturnType<typeof vi.fn> };
    }
  ).__TAURI_INTERNALS__.invoke;

const callsFor = (command: string) =>
  invoke().mock.calls.filter(([calledCommand]) => calledCommand === command);

const localEntries: LocalFileEntry[] = [
  {
    name: 'local-folder',
    path: 'C:\\work\\local-folder',
    isDir: true,
    isFile: false,
    isSymlink: false,
    size: 0,
    modified: 1_700_000_000,
  },
  {
    name: 'local-notes.txt',
    path: 'C:\\work\\local-notes.txt',
    isDir: false,
    isFile: true,
    isSymlink: false,
    size: 12,
    modified: 1_700_000_100,
  },
];

const remoteFiles: SftpFile[] = [
  {
    name: 'remote-dir',
    is_dir: true,
    is_file: false,
    size: 0,
    modified: 1_700_000_000,
    uid: 1000,
    gid: 1000,
    permissions: 'drwxr-xr-x',
    mode: 0o755,
  },
  {
    name: 'remote-report.txt',
    is_dir: false,
    is_file: true,
    size: 25,
    modified: 1_700_000_100,
    uid: 1000,
    gid: 1000,
    permissions: '-rw-r--r--',
    mode: 0o644,
  },
  {
    name: 'server.js',
    is_dir: false,
    is_file: true,
    size: 40,
    modified: 1_700_000_200,
    uid: 1000,
    gid: 1000,
    permissions: '-rw-r--r--',
    mode: 0o644,
  },
];

const searchResult: FileSearchResult = {
  name: 'remote-edit.txt',
  path: '/nested/remote-edit.txt',
  parentPath: '/nested',
  relativePath: 'nested/remote-edit.txt',
  isDir: false,
  size: 10,
  modified: 1_700_000_300,
};

const digest = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

const renderWorkspace = () =>
  render(
    <Provider>
      <SftpWorkspace />
    </Provider>,
  );

const waitForPanes = async () => {
  expect(await screen.findByText('local-notes.txt')).toBeInTheDocument();
  expect(await screen.findByText('remote-report.txt')).toBeInTheDocument();
};

const rowFor = (name: string): HTMLElement => {
  const row = screen.getByText(name).closest<HTMLElement>('[data-pane-row]');
  expect(row).not.toBeNull();
  return row!;
};

describe('SftpWorkspace file tools', () => {
  beforeEach(() => {
    localStorage.clear();
    askMock.mockReset();
    askMock.mockResolvedValue(true);
    writeTextMock.mockReset();
    writeTextMock.mockResolvedValue(undefined);
    invoke().mockReset();
    useLocaleStore.setState({ locale: 'en' });
    useLocalFilesStore.setState({
      currentPath: null,
      parent: null,
      entries: [],
      isLoading: false,
      error: null,
    });
    useSftpStore.getState().reset();
    useSessionStore.setState({
      sessions: [
        {
          id: 'ssh-prod',
          name: 'Production',
          type: 'ssh',
          host: 'prod.example',
          user: 'deploy',
          status: 'connected',
        },
      ],
      openTabs: ['ssh-prod'],
      activeSessionId: 'ssh-prod',
    });
    invoke().mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      if (command === 'local_list_dir') {
        return { path: 'C:\\work', parent: null, entries: localEntries };
      }
      if (command === 'sftp_list_dir') return remoteFiles;
      if (command === 'sftp_remove_many') {
        return { removed: (args?.paths as string[]) ?? [], failures: [] };
      }
      if (command === 'sftp_read_file_content') {
        return { content: 'hello = true;\n', mtime: 1_700_000_000 };
      }
      if (command === 'sftp_checksum') {
        return {
          algorithm: 'SHA-256',
          digest,
          size: 25,
          path: String(args?.remotePath ?? ''),
        };
      }
      if (command === 'sftp_search_files') {
        return {
          results: [searchResult],
          cancelled: false,
          truncated: false,
          scannedDirectories: 2,
          scannedEntries: 3,
          skippedDirectories: 0,
        };
      }
      if (command === 'file_search_cancel') return true;
      return undefined;
    });
  });

  it('creates, renames, copies paths, and batch-deletes remote entries', async () => {
    renderWorkspace();
    await waitForPanes();

    fireEvent.click(screen.getByRole('button', { name: 'New remote folder' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByPlaceholderText('Folder name'), {
      target: { value: 'releases' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() =>
      expect(callsFor('sftp_create_dir')[0]?.[1]).toEqual({
        sessionId: 'ssh-prod',
        path: '/releases',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(rowFor('remote-report.txt'));
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Rename remote entry')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByPlaceholderText('remote-report.txt'), {
      target: { value: 'archive.txt' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() =>
      expect(callsFor('sftp_rename')[0]?.[1]).toEqual({
        sessionId: 'ssh-prod',
        oldPath: '/remote-report.txt',
        newPath: '/archive.txt',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(rowFor('remote-dir'), { ctrlKey: true });
    expect(screen.getByRole('button', { name: 'Copy paths (2)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy paths (2)' }));
    await waitFor(() =>
      expect(writeTextMock).toHaveBeenCalledWith('/remote-dir\n/remote-report.txt'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(askMock).toHaveBeenCalledWith(
        'Delete 2 selected remote entries? Folders and their contents are removed.',
        expect.objectContaining({ title: 'Delete remote entries', kind: 'warning' }),
      ),
    );
    await waitFor(() =>
      expect(callsFor('sftp_remove_many')[0]?.[1]).toEqual({
        sessionId: 'ssh-prod',
        paths: ['/remote-dir', '/remote-report.txt'],
      }),
    );
  });

  it('opens the built-in editor and checksum modal from the remote pane', async () => {
    renderWorkspace();
    await waitForPanes();
    fireEvent.click(rowFor('remote-report.txt'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    await waitFor(() =>
      expect(callsFor('sftp_read_file_content')[0]?.[1]).toEqual({
        sessionId: 'ssh-prod',
        remotePath: '/remote-report.txt',
      }),
    );
    await waitFor(() => expect(document.querySelector('textarea')?.value).toBe('hello = true;\n'));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(rowFor('remote-report.txt'));
    fireEvent.click(screen.getByRole('button', { name: 'Checksum' }));
    await waitFor(() =>
      expect(callsFor('sftp_checksum')[0]?.[1]).toEqual({
        sessionId: 'ssh-prod',
        remotePath: '/remote-report.txt',
      }),
    );
    await waitFor(() => expect(screen.getByText(digest)).toBeInTheDocument());
  });

  it('opens the built-in editor from a remote search result', async () => {
    renderWorkspace();
    await waitForPanes();

    const searchButtons = screen.getAllByRole('button', { name: 'Search' });
    fireEvent.click(searchButtons[1]);
    const searchDialog = await screen.findByRole('dialog');
    fireEvent.change(within(searchDialog).getByLabelText('Filename search'), {
      target: { value: 'remote-edit' },
    });
    fireEvent.click(within(searchDialog).getByRole('button', { name: 'Search' }));

    await waitFor(() =>
      expect(within(searchDialog).getByText('nested/remote-edit.txt')).toBeInTheDocument(),
    );
    fireEvent.click(within(searchDialog).getByRole('button', { name: 'Edit' }));

    await waitFor(() =>
      expect(callsFor('sftp_read_file_content')[0]?.[1]).toEqual({
        sessionId: 'ssh-prod',
        remotePath: '/nested/remote-edit.txt',
      }),
    );
    expect(callsFor('sftp_search_files')[0]?.[1]).toEqual({
      searchId: expect.any(String),
      sessionId: 'ssh-prod',
      rootPath: '/',
      query: 'remote-edit',
    });
  });
});
