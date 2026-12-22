import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Provider } from './ui/provider';
import WorkspacesDrawer from './WorkspacesDrawer';
import { useSessionStore, type Session, type Workspace } from '../store/useSessionStore';
import { useLocaleStore } from '../store/useLocaleStore';

const { askMock } = vi.hoisted(() => ({ askMock: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: askMock }));

const sessions: Session[] = [
  { id: 'local', name: 'Local Terminal', type: 'local', status: 'connected' },
  { id: 'ssh-prod', name: 'Production', type: 'ssh', host: 'prod', status: 'disconnected' },
  { id: 'ssh-db', name: 'Database', type: 'ssh', host: 'db', status: 'disconnected' },
];

const workspace = (overrides: Partial<Workspace> = {}): Workspace => ({
  id: 'workspace-1735689600000',
  name: 'Production tabs',
  configIds: ['ssh-prod', 'ssh-db'],
  activeIndex: 0,
  paneIndices: [0, 1],
  activePaneIndex: 0,
  paneLayout: 'columns',
  paneSplitRatios: { columnRatio: 0.5, rowRatio: 0.5 },
  savedAt: 1_735_689_600_000,
  ...overrides,
});

const renderDrawer = (props: Partial<React.ComponentProps<typeof WorkspacesDrawer>> = {}) => {
  const onClose = props.onClose ?? vi.fn();
  const onSaveCurrent = props.onSaveCurrent ?? vi.fn();
  const onRestoreWorkspace = props.onRestoreWorkspace ?? vi.fn();
  render(
    <Provider>
      <WorkspacesDrawer
        isOpen={props.isOpen ?? true}
        onClose={onClose}
        onSaveCurrent={onSaveCurrent}
        onRestoreWorkspace={onRestoreWorkspace}
      />
    </Provider>,
  );
  return { onClose, onSaveCurrent, onRestoreWorkspace };
};

describe('WorkspacesDrawer', () => {
  beforeEach(() => {
    askMock.mockReset();
    useLocaleStore.setState({ locale: 'en' });
    useSessionStore.setState({
      sessions,
      openTabs: ['local'],
      activeSessionId: 'local',
      workspaces: [
        workspace({
          id: 'workspace-1735689600000',
          name: 'Production tabs',
          savedAt: 1_735_689_600_000,
        }),
        workspace({
          id: 'workspace-1735689700000',
          name: 'Legacy layout',
          configIds: ['ssh-prod', 'deleted-profile'],
          savedAt: 1_735_689_700_000,
        }),
      ],
    });
  });

  it('renders sorted workspace cards with previews, chips, and stale profile warnings', () => {
    renderDrawer();

    const dialog = screen.getByRole('dialog', { name: 'Workspaces' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const cards = screen.getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent('Legacy layout');
    expect(cards[0]).toHaveTextContent('1 missing profile');
    expect(cards[1]).toHaveTextContent('Production tabs');
    expect(cards[1]).toHaveTextContent('Production · Database');
    expect(cards[1]).toHaveTextContent('2 panes');
    expect(cards[1]).toHaveTextContent('Columns');
  });

  it('filters cards by workspace name or tab label', () => {
    renderDrawer();
    const search = screen.getByPlaceholderText(/search workspaces/i);

    fireEvent.change(search, { target: { value: 'database' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('listitem')).toHaveTextContent('Production tabs');

    fireEvent.change(search, { target: { value: 'no match here' } });
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.getByText('No workspaces match this search.')).toBeInTheDocument();
  });

  it('invokes restore for the clicked workspace and save for the header action', () => {
    const { onRestoreWorkspace, onSaveCurrent } = renderDrawer();
    const card = screen.getAllByRole('listitem')[1];
    fireEvent.click(card.querySelector('button') as HTMLButtonElement);
    expect(onRestoreWorkspace).toHaveBeenCalledWith('workspace-1735689600000');

    fireEvent.click(screen.getByRole('button', { name: 'Save current layout' }));
    expect(onSaveCurrent).toHaveBeenCalledTimes(1);
  });

  it('duplicates, renames, and deletes workspaces through the store', async () => {
    askMock.mockResolvedValueOnce(true);
    renderDrawer();

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate workspace Production tabs' }));
    expect(useSessionStore.getState().workspaces).toHaveLength(3);
    expect(
      useSessionStore
        .getState()
        .workspaces.some((entry) => entry.name === 'Production tabs (copy)'),
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Rename workspace Production tabs' }));
    const input = await screen.findByDisplayValue('Production tabs');
    fireEvent.change(input, { target: { value: 'Renamed layout' } });
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(
      useSessionStore.getState().workspaces.some((entry) => entry.name === 'Renamed layout'),
    ).toBe(true);
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Rename Workspace' })).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete workspace Legacy layout' }));
    await waitFor(() => expect(useSessionStore.getState().workspaces).toHaveLength(2));
    expect(askMock).toHaveBeenCalledWith('Delete workspace "Legacy layout"?');
  });

  it('keeps a workspace when delete is cancelled', async () => {
    askMock.mockResolvedValueOnce(false);
    renderDrawer();
    fireEvent.click(screen.getByRole('button', { name: 'Delete workspace Legacy layout' }));
    await waitFor(() => expect(askMock).toHaveBeenCalled());
    expect(useSessionStore.getState().workspaces).toHaveLength(2);
  });

  it('closes on backdrop click, Escape, and the close button', () => {
    const { onClose } = renderDrawer();
    fireEvent.click(screen.getByTestId('workspaces-backdrop'));
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('shows an empty state when no workspaces are saved', () => {
    useSessionStore.setState({ workspaces: [] });
    const { onSaveCurrent } = renderDrawer();
    expect(screen.getByText('No saved workspaces')).toBeInTheDocument();
    const saveButtons = screen.getAllByRole('button', { name: 'Save current layout' });
    fireEvent.click(saveButtons[saveButtons.length - 1]);
    expect(onSaveCurrent).toHaveBeenCalledTimes(1);
  });
});
