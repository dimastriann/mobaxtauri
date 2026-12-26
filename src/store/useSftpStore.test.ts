import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useSftpStore } from './useSftpStore';
import { FAILED_TRANSFERS_STORAGE_KEY } from '../utils/failedTransfers';

// Mock Tauri's invoke
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

// Mock the dialog plugin used by upload/download flows
vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: vi.fn(),
  save: vi.fn(),
  ask: vi.fn(),
}));

describe('useSftpStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useSftpStore.getState().reset();
  });

  it('should initialize with root path', () => {
    const state = useSftpStore.getState();
    expect(state.currentPath).toBe('/');
  });

  it('should update currentPath when cd is called', async () => {
    const { cd } = useSftpStore.getState();

    // We need to mock the search_dir invoke that fetchDirectory calls
    // But for a simple unit test of 'cd' logic:
    await cd('session-1', '/etc/docker');

    const state = useSftpStore.getState();
    expect(state.currentPath).toBe('/etc/docker');
  });

  it("should handle relative navigation with '..'", async () => {
    const { cd } = useSftpStore.getState();

    await cd('session-1', '/etc/docker');
    await cd('session-1', '..');

    const state = useSftpStore.getState();
    expect(state.currentPath).toBe('/etc');
  });

  it("should not go above root with '..'", async () => {
    const { cd } = useSftpStore.getState();

    await cd('session-1', '/');
    await cd('session-1', '..');

    const state = useSftpStore.getState();
    expect(state.currentPath).toBe('/');
  });

  it('should sort directories first and then alphabetically', async () => {
    const { fetchDirectory } = useSftpStore.getState();
    const { invoke } = await import('@tauri-apps/api/core');

    // Mock files in mixed order
    const mockFiles = [
      { name: 'zebra.txt', is_dir: false, is_file: true, size: 100, modified: 0 },
      { name: 'apple.txt', is_dir: false, is_file: true, size: 200, modified: 0 },
      { name: 'docs', is_dir: true, is_file: false, size: 0, modified: 0 },
      { name: 'apps', is_dir: true, is_file: false, size: 0, modified: 0 },
    ];

    vi.mocked(invoke).mockResolvedValueOnce(mockFiles);

    await fetchDirectory('session-1', '/home');

    const state = useSftpStore.getState();
    expect(state.files[0].name).toBe('apps'); // Dir 1
    expect(state.files[1].name).toBe('docs'); // Dir 2
    expect(state.files[2].name).toBe('apple.txt'); // File 1
    expect(state.files[3].name).toBe('zebra.txt'); // File 2
  });

  it('should set error state when fetch fails', async () => {
    const { fetchDirectory } = useSftpStore.getState();
    const { invoke } = await import('@tauri-apps/api/core');

    vi.mocked(invoke).mockRejectedValueOnce(new Error('Connection lost'));

    await fetchDirectory('session-1', '/home');

    const state = useSftpStore.getState();
    expect(state.error).toContain('Connection lost');
    expect(state.isLoading).toBe(false);
  });

  it('downloads selected remote entries into a local directory', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockResolvedValue(undefined);
    useSftpStore.setState({ currentPath: '/srv' });

    const result = await useSftpStore.getState().downloadEntriesTo(
      'session-1',
      [
        { name: 'report.bin', isDir: false },
        { name: 'logs', isDir: true },
      ],
      '/tmp/out',
    );

    expect(result).toEqual({ downloaded: 2, failures: [] });
    expect(invoke).toHaveBeenCalledWith('sftp_download_file', {
      sessionId: 'session-1',
      remotePath: '/srv/report.bin',
      localPath: '/tmp/out/report.bin',
      transferId: expect.stringMatching(/^download-/),
    });
    expect(invoke).toHaveBeenCalledWith('sftp_download_folder', {
      sessionId: 'session-1',
      remotePath: '/srv/logs',
      localPath: '/tmp/out/logs',
      transferId: expect.stringMatching(/^folder-/),
      conflictPolicy: 'rename',
    });
  });

  it('retries a failed transfer using its remembered request', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    const { save } = await import('@tauri-apps/plugin-dialog');
    vi.mocked(save).mockResolvedValueOnce('/tmp/report.bin');
    vi.mocked(invoke).mockRejectedValueOnce(new Error('network down'));

    await useSftpStore.getState().downloadFile('session-1', 'report.bin');
    const firstCall = vi.mocked(invoke).mock.calls[0];
    const firstArgs = firstCall[1] as { transferId: string };

    vi.mocked(invoke).mockResolvedValueOnce(undefined);
    await useSftpStore.getState().retryTransfer(firstArgs.transferId);

    const retryCall = vi
      .mocked(invoke)
      .mock.calls.find(
        ([command, args]) =>
          command === 'sftp_download_file' &&
          String((args as { transferId?: string }).transferId).includes('download-retry'),
      );
    expect(retryCall?.[1]).toEqual(
      expect.objectContaining({
        sessionId: 'session-1',
        remotePath: '/report.bin',
        localPath: '/tmp/report.bin',
      }),
    );
  });

  it('pauses and resumes an active transfer', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockResolvedValue(true);
    useSftpStore.getState().updateTransfer({
      transferId: 'transfer-1',
      sessionId: 'session-1',
      kind: 'upload',
      label: 'file.bin',
      status: 'running',
      transferred: 64,
      total: 128,
      message: null,
    });

    await useSftpStore.getState().pauseTransfer('transfer-1');
    expect(invoke).toHaveBeenCalledWith('sftp_pause_transfer', { transferId: 'transfer-1' });
    expect(useSftpStore.getState().transfers[0].status).toBe('paused');

    await useSftpStore.getState().resumeTransfer('transfer-1');
    expect(invoke).toHaveBeenCalledWith('sftp_resume_transfer', { transferId: 'transfer-1' });
    expect(useSftpStore.getState().transfers[0].status).toBe('running');
  });

  it('applies the transfer concurrency setting', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockResolvedValueOnce(2);
    await expect(useSftpStore.getState().setTransferConcurrency(2)).resolves.toBe(2);
    expect(invoke).toHaveBeenCalledWith('sftp_set_transfer_concurrency', { limit: 2 });
    expect(useSftpStore.getState().transferConcurrency).toBe(2);
  });

  it('applies the bandwidth limit setting', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockResolvedValueOnce(512);
    await expect(useSftpStore.getState().setBandwidthLimit(512)).resolves.toBe(512);
    expect(invoke).toHaveBeenCalledWith('sftp_set_bandwidth_limit', { limitKbps: 512 });
    expect(useSftpStore.getState().bandwidthLimitKbps).toBe(512);
  });

  it('queues concurrent transfers and delegates cancellation per id', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockResolvedValueOnce(undefined);
    useSftpStore.getState().updateTransfer({
      transferId: 'transfer-1',
      sessionId: 'session-1',
      kind: 'upload',
      label: 'first.bin',
      status: 'running',
      transferred: 64,
      total: 128,
      message: null,
    });
    useSftpStore.getState().updateTransfer({
      transferId: 'transfer-2',
      sessionId: 'session-1',
      kind: 'download',
      label: 'second.bin',
      status: 'running',
      transferred: 10,
      total: 20,
      message: null,
    });

    const transfers = useSftpStore.getState().transfers;
    expect(transfers).toHaveLength(2);
    expect(transfers.find((entry) => entry.transferId === 'transfer-1')?.transferred).toBe(64);

    await useSftpStore.getState().cancelTransfer('transfer-1');

    expect(invoke).toHaveBeenCalledWith('sftp_cancel_transfer', {
      transferId: 'transfer-1',
    });
  });

  it('keeps failed transfers until dismissed and persists the retry request', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    const { save } = await import('@tauri-apps/plugin-dialog');
    vi.mocked(save).mockResolvedValueOnce('/tmp/report.bin');
    vi.mocked(invoke).mockRejectedValueOnce(new Error('network down'));

    await useSftpStore.getState().downloadFile('session-1', 'report.bin');
    const transferId = String(
      (vi.mocked(invoke).mock.calls[0][1] as { transferId: string }).transferId,
    );

    useSftpStore.getState().updateTransfer({
      transferId,
      sessionId: 'session-1',
      kind: 'download',
      label: 'report.bin',
      status: 'failed',
      transferred: 512,
      total: 1024,
      message: 'network down',
    });

    expect(useSftpStore.getState().transfers).toHaveLength(1);
    const stored = JSON.parse(localStorage.getItem(FAILED_TRANSFERS_STORAGE_KEY) ?? '{}');
    expect(stored.entries).toHaveLength(1);
    expect(stored.entries[0].request).toMatchObject({
      kind: 'download',
      sessionId: 'session-1',
      sourcePath: '/report.bin',
      destPath: '/tmp/report.bin',
    });

    useSftpStore.getState().reset();
    expect(useSftpStore.getState().transfers).toHaveLength(1);

    useSftpStore.getState().dismissTransfer(transferId);
    expect(useSftpStore.getState().transfers).toHaveLength(0);
    expect(
      JSON.parse(localStorage.getItem(FAILED_TRANSFERS_STORAGE_KEY) ?? '{}').entries,
    ).toHaveLength(0);
  });

  it('keeps finished transfers briefly and then drops them', async () => {
    vi.useFakeTimers();
    useSftpStore.getState().updateTransfer({
      transferId: 'transfer-1',
      sessionId: 'session-1',
      kind: 'upload',
      label: 'first.bin',
      status: 'completed',
      transferred: 128,
      total: 128,
      message: null,
    });

    expect(useSftpStore.getState().transfers).toHaveLength(1);
    expect(useSftpStore.getState().transfers[0].status).toBe('completed');

    await vi.advanceTimersByTimeAsync(4000);
    expect(useSftpStore.getState().transfers).toHaveLength(0);
    expect(useSftpStore.getState().isLoading).toBe(false);
    vi.useRealTimers();
  });

  it('uploads a picked folder into the current remote path', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    const { open } = await import('@tauri-apps/plugin-dialog');
    vi.mocked(invoke).mockReset();
    // call order: list_dir (cd), upload, list_dir (refresh after upload)
    vi.mocked(invoke).mockResolvedValueOnce([]);
    vi.mocked(invoke).mockResolvedValueOnce(undefined);
    vi.mocked(invoke).mockResolvedValueOnce([]);
    vi.mocked(open).mockResolvedValue('C:\\work\\release');

    await useSftpStore.getState().cd('session-1', '/srv');
    await useSftpStore.getState().uploadFolder('session-1');

    expect(invoke).toHaveBeenCalledWith('sftp_upload_folder', {
      sessionId: 'session-1',
      localPath: 'C:\\work\\release',
      remotePath: '/srv/release',
      transferId: expect.stringMatching(/^folder-upload-\d+$/),
    });
    expect(useSftpStore.getState().conflictPrompt).toBeNull();
    expect(useSftpStore.getState().isLoading).toBe(false);
  });

  it('opens the folder-upload conflict dialog when the target exists', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    const { open } = await import('@tauri-apps/plugin-dialog');
    vi.mocked(invoke).mockReset();
    // call order: list_dir (cd), upload rejected as existing target
    vi.mocked(invoke).mockResolvedValueOnce([]);
    vi.mocked(invoke).mockRejectedValueOnce('SFTP TARGET EXISTS: /srv/release');
    vi.mocked(open).mockResolvedValue('C:\\work\\release');

    await useSftpStore.getState().cd('session-1', '/srv');
    await useSftpStore.getState().uploadFolder('session-1');

    const prompt = useSftpStore.getState().conflictPrompt;
    expect(prompt).toMatchObject({
      kind: 'folder-upload',
      sessionId: 'session-1',
      localPath: 'C:\\work\\release',
      destPath: '/srv/release',
      destName: 'release',
    });
    expect(useSftpStore.getState().isLoading).toBe(false);
  });

  it('resolves a folder-upload conflict through sftp_upload_folder with the policy', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockResolvedValue(undefined);

    useSftpStore.setState({
      conflictPrompt: {
        kind: 'folder-upload',
        sessionId: 'session-1',
        localPath: 'C:\\work\\release',
        destPath: '/srv/release',
        destName: 'release',
      },
    });

    await useSftpStore.getState().resolveConflict('rename');

    expect(invoke).toHaveBeenCalledWith(
      'sftp_upload_folder',
      expect.objectContaining({ conflictPolicy: 'rename', remotePath: '/srv/release' }),
    );
    expect(useSftpStore.getState().conflictPrompt).toBeNull();
  });

  it('dispatches dropped files and folders to the matching upload commands', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockReset();
    // call order: classify, list_dir (after each successful upload), upload x3
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === 'sftp_local_entries') {
        return [
          { path: 'C:\\work\\notes.txt', name: 'notes.txt', isDir: false },
          { path: 'C:\\work\\release', name: 'release', isDir: true },
          { path: 'C:\\work\\img.png', name: 'img.png', isDir: false },
        ];
      }
      return [];
    });

    await useSftpStore.getState().cd('session-1', '/srv');
    await useSftpStore
      .getState()
      .uploadPaths('session-1', ['C:\\work\\notes.txt', 'C:\\work\\release', 'C:\\work\\img.png']);

    const uploads = vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd !== 'sftp_list_dir');
    expect(uploads.map(([cmd]) => cmd)).toEqual([
      'sftp_local_entries',
      'sftp_upload_file',
      'sftp_upload_folder',
      'sftp_upload_file',
    ]);
    expect(uploads[1][1]).toMatchObject({
      localPath: 'C:\\work\\notes.txt',
      remotePath: '/srv/notes.txt',
    });
    expect(uploads[2][1]).toMatchObject({
      localPath: 'C:\\work\\release',
      remotePath: '/srv/release',
    });
    expect(useSftpStore.getState().error).toBeNull();
  });

  it('stops dispatching dropped entries while a conflict dialog is open', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockReset();
    let firstUpload = true;
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === 'sftp_local_entries') {
        return [
          { path: 'C:\\work\\a.txt', name: 'a.txt', isDir: false },
          { path: 'C:\\work\\b.txt', name: 'b.txt', isDir: false },
        ];
      }
      if (cmd === 'sftp_upload_file' && firstUpload) {
        firstUpload = false;
        throw 'SFTP TARGET EXISTS: /srv/a.txt';
      }
      return [];
    });

    await useSftpStore.getState().cd('session-1', '/srv');
    await useSftpStore.getState().uploadPaths('session-1', ['C:\\work\\a.txt', 'C:\\work\\b.txt']);

    const uploadCalls = vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === 'sftp_upload_file');
    expect(uploadCalls).toHaveLength(1);
    expect(useSftpStore.getState().conflictPrompt).toMatchObject({
      kind: 'upload',
      destName: 'a.txt',
    });
  });

  it('creates, renames, and batch-removes explicit remote paths', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockReset();
    useSftpStore.setState({ currentPath: '/srv' });
    vi.mocked(invoke).mockImplementation(async (command: string) => {
      if (command === 'sftp_remove_many') {
        return { removed: ['/srv/a.txt', '/srv/nested'], failures: [] };
      }
      if (command === 'sftp_list_dir') return [];
      return undefined;
    });

    await useSftpStore.getState().createDirPath('session-1', '/srv/new folder');
    await useSftpStore.getState().renamePath('session-1', '/srv/old.txt', '/srv/new.txt');
    const removed = await useSftpStore
      .getState()
      .removePaths('session-1', ['/srv/a.txt', '/srv/nested']);

    expect(invoke).toHaveBeenCalledWith('sftp_create_dir', {
      sessionId: 'session-1',
      path: '/srv/new folder',
    });
    expect(invoke).toHaveBeenCalledWith('sftp_rename', {
      sessionId: 'session-1',
      oldPath: '/srv/old.txt',
      newPath: '/srv/new.txt',
    });
    expect(invoke).toHaveBeenCalledWith('sftp_remove_many', {
      sessionId: 'session-1',
      paths: ['/srv/a.txt', '/srv/nested'],
    });
    expect(removed.removed).toEqual(['/srv/a.txt', '/srv/nested']);
  });

  it('surfaces explicit remote operation errors to callers', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockRejectedValueOnce(new Error('session gone'));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(useSftpStore.getState().removePaths('session-1', ['/srv/a.txt'])).rejects.toThrow(
      'session gone',
    );
    expect(useSftpStore.getState().error).toContain('session gone');
    consoleError.mockRestore();
  });
});
