import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, HStack, Icon, Input, Kbd, Text, VStack } from '@chakra-ui/react';
import {
  LuCode,
  LuCommand,
  LuHistory,
  LuLayers,
  LuMonitor,
  LuPlus,
  LuSave,
  LuSearch,
  LuSettings,
  LuTerminal,
} from 'react-icons/lu';
import type { IconType } from 'react-icons';
import type { Session, Snippet, Workspace } from '../store/useSessionStore';
import { sortWorkspaces, workspaceView } from '../utils/workspaceLibrary';
import { DialogBody, DialogContent, DialogRoot } from './ui/dialog';
import { useTranslation } from '../store/useLocaleStore';

interface CommandPaletteProps {
  isOpen: boolean;
  sessions: Session[];
  snippets: Snippet[];
  workspaces: Workspace[];
  canExecuteSnippet: boolean;
  onClose: () => void;
  onOpenSession: (sessionId: string) => void;
  onExecuteSnippet: (command: string) => void;
  onRestoreWorkspace: (workspaceId: string) => void;
  onOpenWorkspaces: () => void;
  onSaveWorkspace: () => void;
  onOpenCommandHistory: () => void;
  onNewSession: () => void;
  onOpenSettings: () => void;
  onShowDashboard: () => void;
  onShowTerminals: () => void;
}

interface PaletteItem {
  id: string;
  label: string;
  detail?: string;
  note?: string;
  category: string;
  icon: IconType;
  keywords: string;
  run: () => void;
}

const CommandPalette = ({
  isOpen,
  sessions,
  snippets,
  workspaces,
  canExecuteSnippet,
  onClose,
  onOpenSession,
  onExecuteSnippet,
  onRestoreWorkspace,
  onOpenWorkspaces,
  onSaveWorkspace,
  onOpenCommandHistory,
  onNewSession,
  onOpenSettings,
  onShowDashboard,
  onShowTerminals,
}: CommandPaletteProps) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const items = useMemo<PaletteItem[]>(
    () => [
      ...sessions.map((session) => ({
        id: `session-${session.id}`,
        label: session.name,
        detail: session.host ?? t('palette.localTerminal'),
        note: session.notes?.trim() || undefined,
        category: t('palette.category.sessions'),
        icon: LuTerminal,
        keywords: `${session.name} ${session.host ?? ''} ${session.user ?? ''} ${session.tag ?? ''} ${session.notes ?? ''}`,
        run: () => onOpenSession(session.id),
      })),
      ...sortWorkspaces(workspaces).map((workspace) => {
        const view = workspaceView(workspace, sessions);
        const missing =
          view.missingConfigIds.length === 1
            ? t('workspaces.missingProfileOne')
            : view.missingConfigIds.length > 1
              ? t('workspaces.missingProfiles', { count: view.missingConfigIds.length })
              : '';
        const tabs = view.tabLabels.slice(0, 3).join(' · ') || '—';
        return {
          id: `workspace-${workspace.id}`,
          label: workspace.name,
          detail: missing ? `${tabs} · ${missing}` : tabs,
          category: t('palette.category.workspaces'),
          icon: LuLayers,
          keywords: `${workspace.name} ${view.searchText} workspace layout`,
          run: () => onRestoreWorkspace(workspace.id),
        };
      }),
      ...(canExecuteSnippet
        ? snippets.map((snippet) => ({
            id: `snippet-${snippet.id}`,
            label: snippet.name,
            detail: snippet.command,
            category: t('palette.category.snippets'),
            icon: LuCode,
            keywords: `${snippet.name} ${snippet.command}`,
            run: () => onExecuteSnippet(snippet.command),
          }))
        : []),
      {
        id: 'command-history',
        label: t('palette.openCommandHistory'),
        detail: t('palette.openCommandHistoryDetail'),
        category: t('palette.category.actions'),
        icon: LuHistory,
        keywords: 'command history previous shell run paste pin search',
        run: onOpenCommandHistory,
      },
      {
        id: 'open-workspaces',
        label: t('palette.openWorkspaces'),
        detail: t('palette.openWorkspacesDetail'),
        category: t('palette.category.actions'),
        icon: LuLayers,
        keywords: 'workspace library layouts restore manage',
        run: onOpenWorkspaces,
      },
      {
        id: 'save-workspace',
        label: t('palette.saveWorkspace'),
        detail: t('palette.saveWorkspaceDetail'),
        category: t('palette.category.actions'),
        icon: LuSave,
        keywords: 'save workspace layout tabs capture',
        run: onSaveWorkspace,
      },
      {
        id: 'settings',
        label: t('palette.settings'),
        detail: t('palette.settingsDetail'),
        category: t('palette.category.settings'),
        icon: LuSettings,
        keywords: 'open settings preferences appearance theme terminal ssh',
        run: onOpenSettings,
      },
      {
        id: 'new-session',
        label: t('palette.newSession'),
        detail: t('palette.newSessionDetail'),
        category: t('palette.category.actions'),
        icon: LuPlus,
        keywords: 'new create session ssh connection',
        run: onNewSession,
      },
      {
        id: 'dashboard',
        label: t('palette.dashboard'),
        category: t('palette.category.actions'),
        icon: LuMonitor,
        keywords: 'show open dashboard home',
        run: onShowDashboard,
      },
      {
        id: 'terminals',
        label: t('palette.terminals'),
        category: t('palette.category.actions'),
        icon: LuCommand,
        keywords: 'show open terminals console',
        run: onShowTerminals,
      },
    ],
    [
      sessions,
      snippets,
      workspaces,
      canExecuteSnippet,
      onOpenSession,
      onExecuteSnippet,
      onRestoreWorkspace,
      onOpenWorkspaces,
      onSaveWorkspace,
      onOpenCommandHistory,
      onOpenSettings,
      onNewSession,
      onShowDashboard,
      onShowTerminals,
      t,
    ],
  );

  const filteredItems = useMemo(() => {
    const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return items;
    return items.filter((item) => {
      const haystack = `${item.category} ${item.keywords}`.toLocaleLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [items, query]);

  // Reset query/selection during render when the palette opens or the
  // query changes — the recognized alternative to state-syncing effects.
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (prevIsOpen !== isOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
    }
  }

  const [prevQuery, setPrevQuery] = useState(query);
  if (query !== prevQuery) {
    setPrevQuery(query);
    setSelectedIndex(0);
  }

  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen]);

  useEffect(() => {
    resultsRef.current
      ?.querySelector<HTMLElement>(`[data-palette-index="${selectedIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  const runItem = (item: PaletteItem) => {
    onClose();
    item.run();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!filteredItems.length) return;
      setSelectedIndex((index) => (index + 1) % Math.max(filteredItems.length, 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!filteredItems.length) return;
      setSelectedIndex(
        (index) => (index - 1 + filteredItems.length) % Math.max(filteredItems.length, 1),
      );
    } else if (event.key === 'Enter' && filteredItems[selectedIndex]) {
      event.preventDefault();
      runItem(filteredItems[selectedIndex]);
    }
  };

  return (
    <DialogRoot
      open={isOpen}
      onOpenChange={(event) => !event.open && onClose()}
      placement="top"
      size="lg"
    >
      <DialogContent mt="12vh" bg="bg.panel" borderColor="border.subtle" overflow="hidden">
        <DialogBody p={0}>
          <HStack px={4} borderBottom="1px solid" borderColor="border.subtle">
            <Icon as={LuSearch} color="fg.muted" boxSize="18px" />
            <Input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t('palette.placeholder')}
              aria-label={t('palette.search')}
              variant="flushed"
              border="none"
              h="52px"
            />
            <Kbd fontSize="10px">ESC</Kbd>
          </HStack>
          <VStack
            ref={resultsRef}
            align="stretch"
            gap={1}
            p={2}
            maxH="360px"
            overflowY="auto"
            role="listbox"
          >
            {filteredItems.map((item, index) => (
              <HStack
                key={item.id}
                data-palette-index={index}
                role="option"
                aria-selected={index === selectedIndex}
                p={2.5}
                borderRadius="6px"
                cursor="pointer"
                bg={index === selectedIndex ? 'blue.subtle' : 'transparent'}
                _hover={{ bg: 'blue.subtle' }}
                onMouseEnter={() => setSelectedIndex(index)}
                onClick={() => runItem(item)}
              >
                <Icon as={item.icon} boxSize="16px" color="blue.fg" />
                <Box flex={1} minW={0}>
                  <Text fontSize="13px" fontWeight="500" lineClamp={1}>
                    {item.label}
                  </Text>
                  {item.detail && (
                    <Text fontSize="11px" color="fg.muted" lineClamp={1}>
                      {item.detail}
                    </Text>
                  )}
                  {item.note && (
                    <Text fontSize="10px" color="fg.subtle" lineClamp={1} mt="1px">
                      {item.note}
                    </Text>
                  )}
                </Box>
                <Text fontSize="10px" color="fg.subtle">
                  {item.category}
                </Text>
              </HStack>
            ))}
            {!filteredItems.length && (
              <Text p={6} textAlign="center" fontSize="12px" color="fg.muted">
                {t('palette.noResults')}
              </Text>
            )}
          </VStack>
        </DialogBody>
      </DialogContent>
    </DialogRoot>
  );
};

export default CommandPalette;
