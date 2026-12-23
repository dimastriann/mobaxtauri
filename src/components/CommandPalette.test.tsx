import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Provider } from './ui/provider';
import CommandPalette from './CommandPalette';
import { useLocaleStore } from '../store/useLocaleStore';
import type { Session, Workspace } from '../store/useSessionStore';

const sessions: Session[] = [
  {
    id: 'ssh-prod',
    name: 'Production',
    type: 'ssh',
    host: 'prod',
    user: 'deploy',
    status: 'disconnected',
    notes: 'Check deploy queue first',
  },
];

const workspaces: Workspace[] = [
  {
    id: 'workspace-1735689600000',
    name: 'Incident triage',
    configIds: ['ssh-prod', 'deleted-profile'],
    activeIndex: 0,
    paneIndices: [0, 1],
    activePaneIndex: 0,
    paneLayout: 'columns',
    paneSplitRatios: { columnRatio: 0.5, rowRatio: 0.5 },
    savedAt: 1_735_689_600_000,
  },
];

const createProps = () => ({
  isOpen: true,
  sessions,
  snippets: [],
  workspaces,
  canExecuteSnippet: false,
  onClose: vi.fn(),
  onOpenSession: vi.fn(),
  onExecuteSnippet: vi.fn(),
  onRestoreWorkspace: vi.fn(),
  onOpenWorkspaces: vi.fn(),
  onSaveWorkspace: vi.fn(),
  onOpenCommandHistory: vi.fn(),
  onNewSession: vi.fn(),
  onOpenSettings: vi.fn(),
  onShowDashboard: vi.fn(),
  onShowTerminals: vi.fn(),
});

const renderPalette = (overrides: Partial<ReturnType<typeof createProps>> = {}) => {
  const props = { ...createProps(), ...overrides };
  render(
    <Provider>
      <CommandPalette {...props} />
    </Provider>,
  );
  return props;
};

describe('CommandPalette workspace and notes surfacing', () => {
  beforeEach(() => {
    useLocaleStore.setState({ locale: 'en' });
  });

  it('shows session notes and workspace summaries and restores workspaces', () => {
    const props = renderPalette();

    expect(screen.getByText('Production')).toBeInTheDocument();
    expect(screen.getByText('Check deploy queue first')).toBeInTheDocument();
    expect(screen.getByText('Incident triage')).toBeInTheDocument();
    expect(screen.getByText(/1 missing profile/)).toBeInTheDocument();
    expect(screen.getByText('Workspaces')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Incident triage'));
    expect(props.onRestoreWorkspace).toHaveBeenCalledWith('workspace-1735689600000');
    expect(props.onClose).toHaveBeenCalled();
  });

  it('searches session notes and filters out non-matching workspaces', () => {
    renderPalette();
    const search = screen.getByLabelText('Command palette search');

    fireEvent.change(search, { target: { value: 'deploy queue' } });
    expect(screen.getByText('Production')).toBeInTheDocument();
    expect(screen.queryByText('Incident triage')).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'incident' } });
    expect(screen.queryByText('Production')).not.toBeInTheDocument();
    expect(screen.getByText('Incident triage')).toBeInTheDocument();
  });

  it('runs workspace library, save workspace, and command history actions', () => {
    const props = renderPalette();

    fireEvent.click(screen.getByText('Open workspace library'));
    expect(props.onOpenWorkspaces).toHaveBeenCalledOnce();
    expect(props.onClose).toHaveBeenCalled();

    fireEvent.click(screen.getByText('Save current workspace'));
    expect(props.onSaveWorkspace).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByText('Open command history'));
    expect(props.onOpenCommandHistory).toHaveBeenCalledOnce();
  });
});
