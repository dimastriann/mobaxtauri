import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import Sidebar, { SidebarPanelTabs } from './Sidebar';
import { Provider } from './ui/provider';
import { useSessionStore } from '../store/useSessionStore';
import { useLocaleStore } from '../store/useLocaleStore';

describe('SidebarPanelTabs', () => {
  it('renders all four panels with accessible names', () => {
    render(
      <Provider>
        <SidebarPanelTabs active="sessions" onSelect={vi.fn()} showLabels />
      </Provider>,
    );

    expect(screen.getByRole('tablist', { name: 'Sidebar panels' })).toBeInTheDocument();
    for (const name of ['Sessions', 'SFTP', 'Snippets', 'Tunnels']) {
      expect(screen.getByRole('tab', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('tab', { name: 'Sessions' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Tunnels' })).toHaveAttribute('aria-selected', 'false');
  });

  it('selects the clicked panel', () => {
    const onSelect = vi.fn();
    render(
      <Provider>
        <SidebarPanelTabs active="sessions" onSelect={onSelect} showLabels />
      </Provider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Tunnels' }));
    expect(onSelect).toHaveBeenCalledWith('tunnels');
  });

  it('keeps accessible names when labels are hidden in a narrow sidebar', () => {
    render(
      <Provider>
        <SidebarPanelTabs active="sftp" onSelect={vi.fn()} showLabels={false} />
      </Provider>,
    );

    expect(screen.queryByText('Sessions')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Sessions' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'SFTP' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('Sidebar workspace entry', () => {
  it('opens the workspace library with its saved count and keeps the save action', () => {
    useLocaleStore.setState({ locale: 'en' });
    useSessionStore.setState({
      sessions: [{ id: 'local', name: 'Local Terminal', type: 'local', status: 'connected' }],
      folders: [],
      snippets: [],
      workspaces: [
        {
          id: 'workspace-1',
          name: 'Ops',
          configIds: ['local'],
          activeIndex: 0,
          paneIndices: [0],
          activePaneIndex: 0,
          paneLayout: 'columns',
          paneSplitRatios: { columnRatio: 0.5, rowRatio: 0.5 },
          savedAt: 1_735_689_600_000,
        },
        {
          id: 'workspace-2',
          name: 'Web',
          configIds: ['local'],
          activeIndex: 0,
          paneIndices: [0],
          activePaneIndex: 0,
          paneLayout: 'columns',
          paneSplitRatios: { columnRatio: 0.5, rowRatio: 0.5 },
          savedAt: 1_735_689_700_000,
        },
      ],
      openTabs: ['local'],
      activeSessionId: 'local',
      isLoading: false,
    });
    const onOpenWorkspaces = vi.fn();
    const onSaveWorkspace = vi.fn();
    render(
      <Provider>
        <Sidebar
          collapsed={false}
          onToggleCollapse={vi.fn()}
          sidebarTab="sessions"
          setSidebarTab={vi.fn()}
          onNewSession={vi.fn()}
          onAddFolder={vi.fn()}
          onSaveWorkspace={onSaveWorkspace}
          onOpenWorkspaces={onOpenWorkspaces}
          onDeleteSessions={vi.fn().mockResolvedValue(true)}
          onAddSnippet={vi.fn()}
          onExecuteSnippet={vi.fn()}
          onContextMenu={vi.fn()}
        />
      </Provider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open workspace library (2 saved)' }));
    expect(onOpenWorkspaces).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Save current tabs as workspace' }));
    expect(onSaveWorkspace).toHaveBeenCalledOnce();
  });
});

describe('Sidebar multi-select', () => {
  it('selects a range, moves selections together, and requests deletion', async () => {
    useLocaleStore.setState({ locale: 'en' });
    useSessionStore.setState({
      sessions: [
        {
          id: 'ssh-prod',
          name: 'Production',
          type: 'ssh',
          host: 'prod',
          user: 'root',
          status: 'disconnected',
          folderId: 'folder-a',
        },
        {
          id: 'ssh-db',
          name: 'Database',
          type: 'ssh',
          host: 'db',
          user: 'root',
          status: 'disconnected',
          folderId: 'folder-a',
        },
        { id: 'local', name: 'Local Terminal', type: 'local', status: 'connected' },
      ],
      folders: [
        { id: 'folder-a', name: 'Prod', isCollapsed: false },
        { id: 'folder-b', name: 'Staging', isCollapsed: false },
      ],
      snippets: [],
      workspaces: [],
      openTabs: ['local'],
      activeSessionId: 'local',
      isLoading: false,
    });
    const onDeleteSessions = vi.fn().mockResolvedValue(true);
    render(
      <Provider>
        <Sidebar
          collapsed={false}
          onToggleCollapse={vi.fn()}
          sidebarTab="sessions"
          setSidebarTab={vi.fn()}
          onNewSession={vi.fn()}
          onAddFolder={vi.fn()}
          onSaveWorkspace={vi.fn()}
          onOpenWorkspaces={vi.fn()}
          onDeleteSessions={onDeleteSessions}
          onAddSnippet={vi.fn()}
          onExecuteSnippet={vi.fn()}
          onContextMenu={vi.fn()}
        />
      </Provider>,
    );

    const prodRow = screen.getByText('Production').closest('[role="button"]') as HTMLElement;
    fireEvent.click(prodRow, { ctrlKey: true });
    expect(screen.getByRole('region', { name: 'Selected sessions actions' })).toHaveTextContent(
      '1 selected',
    );

    const dbRow = screen.getByText('Database').closest('[role="button"]') as HTMLElement;
    fireEvent.click(dbRow, { shiftKey: true });
    expect(screen.getByRole('region', { name: 'Selected sessions actions' })).toHaveTextContent(
      '2 selected',
    );

    fireEvent.change(screen.getByLabelText('Move selected sessions to folder'), {
      target: { value: 'folder-b' },
    });
    const moved = useSessionStore.getState().sessions;
    expect(moved.find((session) => session.id === 'ssh-prod')?.folderId).toBe('folder-b');
    expect(moved.find((session) => session.id === 'ssh-db')?.folderId).toBe('folder-b');
    expect(
      screen.queryByRole('region', { name: 'Selected sessions actions' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select session Production' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(onDeleteSessions).toHaveBeenCalledWith(['ssh-prod']));
    await waitFor(() =>
      expect(
        screen.queryByRole('region', { name: 'Selected sessions actions' }),
      ).not.toBeInTheDocument(),
    );
  });
});
