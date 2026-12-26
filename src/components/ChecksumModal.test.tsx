import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Provider } from './ui/provider';
import ChecksumModal from './ChecksumModal';
import { useLocaleStore } from '../store/useLocaleStore';
import type { ChecksumResult } from '../types/fileChecksum';

const { writeTextMock } = vi.hoisted(() => ({ writeTextMock: vi.fn() }));
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({
  writeText: writeTextMock,
}));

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

const digest = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const result: ChecksumResult = {
  algorithm: 'SHA-256',
  digest,
  size: 2048,
  path: '/srv/a.txt',
};

const renderModal = (
  overrides: Partial<React.ComponentProps<typeof ChecksumModal>> = {},
  onClose = vi.fn(),
) => {
  render(
    <Provider>
      <ChecksumModal
        isOpen
        scope="local"
        sessionId={null}
        filePath={'C:\\demo\\a.txt'}
        fileName="a.txt"
        onClose={onClose}
        {...overrides}
      />
    </Provider>,
  );
  return { onClose };
};

describe('ChecksumModal', () => {
  beforeEach(() => {
    invoke().mockReset();
    writeTextMock.mockReset();
    writeTextMock.mockResolvedValue(undefined);
    useLocaleStore.setState({ locale: 'en' });
  });

  it('calculates, copies, and verifies a local checksum', async () => {
    invoke().mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      if (command === 'local_checksum') return result;
      if (command === 'checksum_verify') {
        return {
          validFormat: true,
          normalizedExpected: String(args?.expected ?? '').toLowerCase(),
          matches: true,
        };
      }
      return null;
    });
    const { onClose } = renderModal();

    await waitFor(() => expect(screen.getByText(digest)).toBeInTheDocument());
    expect(callsFor('local_checksum')[0]?.[1]).toEqual({ path: 'C:\\demo\\a.txt' });
    expect(screen.getByText('Size: 2 KB')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Copy digest' }));
    await waitFor(() => expect(writeTextMock).toHaveBeenCalledWith(digest));
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Expected SHA-256'), {
      target: { value: digest.toUpperCase() },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(screen.getByText('Checksums match.')).toBeInTheDocument());
    expect(callsFor('checksum_verify')[0]?.[1]).toEqual({
      expected: digest.toUpperCase(),
      actual: digest,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('loads a remote checksum and reports mismatch and invalid input', async () => {
    const pending = deferred<ChecksumResult>();
    invoke().mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      if (command === 'sftp_checksum') return pending.promise;
      if (command === 'checksum_verify') {
        const expected = String(args?.expected ?? '');
        if (expected === '0'.repeat(64)) {
          return { validFormat: true, normalizedExpected: expected, matches: false };
        }
        return { validFormat: false, normalizedExpected: null, matches: false };
      }
      return null;
    });
    renderModal({
      scope: 'remote',
      sessionId: 'ssh-prod',
      filePath: '/srv/a.txt',
      fileName: 'a.txt',
    });

    expect(screen.getByRole('status')).toHaveTextContent('Calculating SHA-256...');
    expect(callsFor('sftp_checksum')[0]?.[1]).toEqual({
      sessionId: 'ssh-prod',
      remotePath: '/srv/a.txt',
    });

    pending.resolve(result);
    await waitFor(() => expect(screen.getByText(digest)).toBeInTheDocument());

    const expectedInput = screen.getByLabelText('Expected SHA-256');
    fireEvent.change(expectedInput, { target: { value: '0'.repeat(64) } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(screen.getByText('Checksums do not match.')).toBeInTheDocument());

    fireEvent.change(expectedInput, { target: { value: 'abc' } });
    expect(screen.queryByText('Checksums do not match.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() =>
      expect(screen.getByText('Enter a 64-character SHA-256 hex digest.')).toBeInTheDocument(),
    );
  });

  it('surfaces checksum errors and retries', async () => {
    invoke().mockRejectedValueOnce(new Error('remote read failed')).mockResolvedValueOnce(result);
    renderModal({
      scope: 'remote',
      sessionId: 'ssh-prod',
      filePath: '/srv/a.txt',
      fileName: 'a.txt',
    });

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Checksum failed'));
    expect(screen.getByRole('alert')).toHaveTextContent('remote read failed');

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText(digest)).toBeInTheDocument());
    expect(callsFor('sftp_checksum')).toHaveLength(2);
  });

  it('rejects a remote checksum without a session', async () => {
    renderModal({
      scope: 'remote',
      sessionId: null,
      filePath: '/srv/a.txt',
      fileName: 'a.txt',
    });
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The SSH session is no longer available.',
      ),
    );
    expect(invoke()).not.toHaveBeenCalled();
  });
});
