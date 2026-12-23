import React, { useEffect, useRef, useState } from 'react';
import { ask } from '@tauri-apps/plugin-dialog';
import {
  Box,
  Button,
  Flex,
  HStack,
  Icon,
  IconButton,
  Input,
  Kbd,
  Spinner,
  Text,
  VStack,
} from '@chakra-ui/react';
import { LuHistory, LuSearch, LuServer, LuStar, LuTerminal, LuTrash2 } from 'react-icons/lu';
import { DialogBody, DialogContent, DialogRoot } from './ui/dialog';
import { useTranslation } from '../store/useLocaleStore';
import { useCommandHistoryStore } from '../store/useCommandHistoryStore';
import { sessionConfigId, useSessionStore } from '../store/useSessionStore';
import type { CommandHistoryEntry } from '../types/commandHistory';
import { formatWorkspaceSavedAt } from '../utils/workspaceLibrary';

interface CommandHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPaste: (command: string) => boolean;
  onRun: (command: string) => boolean;
}

type HistoryScope = 'all' | 'session' | 'pinned';

const sortEntries = (entries: CommandHistoryEntry[]): CommandHistoryEntry[] =>
  [...entries].sort(
    (a, b) =>
      Number(b.pinned) - Number(a.pinned) || b.timestamp - a.timestamp || b.id.localeCompare(a.id),
  );

const cwdLabel = (cwd: string): string => {
  const trimmed = cwd.replace(/[\\/]+$/, '');
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || cwd;
};

const CommandHistoryModal: React.FC<CommandHistoryModalProps> = ({
  isOpen,
  onClose,
  onPaste,
  onRun,
}) => {
  const { t, locale } = useTranslation();
  const enabled = useCommandHistoryStore((state) => state.enabled);
  const count = useCommandHistoryStore((state) => state.count);
  const ready = useCommandHistoryStore((state) => state.ready);
  const activeScope = useSessionStore((state) => {
    const active = state.sessions.find((session) => session.id === state.activeSessionId);
    return active ? sessionConfigId(active) : null;
  });
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<HistoryScope>('all');
  const [entries, setEntries] = useState<CommandHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [sendError, setSendError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const [prevOpen, setPrevOpen] = useState(isOpen);
  if (prevOpen !== isOpen) {
    setPrevOpen(isOpen);
    if (isOpen) {
      setQuery('');
      setScope('all');
      setEntries([]);
      setLoading(false);
      setSelectedIndex(0);
      setSendError(null);
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    void useCommandHistoryStore.getState().loadStatus();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const refresh = () => setNow(Date.now());
    const kickoff = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      window.clearTimeout(kickoff);
      window.clearInterval(timer);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !enabled) return;
    let cancelled = false;
    const trimmed = query.trim();
    const timer = window.setTimeout(
      () => {
        setLoading(true);
        const queryInput = {
          text: trimmed,
          limit: 150,
          ...(scope === 'session' && activeScope ? { sessionId: activeScope } : {}),
          ...(scope === 'pinned' ? { pinnedOnly: true } : {}),
        };
        void useCommandHistoryStore
          .getState()
          .search(queryInput)
          .then((results) => {
            if (cancelled) return;
            setEntries(results);
            setSelectedIndex(0);
            setLoading(false);
          });
      },
      trimmed ? 120 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, enabled, query, scope, activeScope]);

  useEffect(() => {
    if (!isOpen) return;
    resultsRef.current
      ?.querySelector<HTMLElement>(`[data-history-index="${selectedIndex}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [isOpen, selectedIndex, entries]);

  const sendCommand = (command: string, run: boolean) => {
    setSendError(null);
    const sent = run ? onRun(command) : onPaste(command);
    if (!sent) {
      setSendError(t('commandHistory.noActiveTerminal'));
      return;
    }
    onClose();
  };

  const handleTogglePin = async (entry: CommandHistoryEntry) => {
    setSendError(null);
    const updated = await useCommandHistoryStore.getState().setPinned(entry.id, !entry.pinned);
    if (!updated) return;
    setEntries((current) =>
      sortEntries(
        current.map((item) => (item.id === entry.id ? { ...item, pinned: !item.pinned } : item)),
      ),
    );
  };

  const handleDelete = async (entry: CommandHistoryEntry) => {
    setSendError(null);
    const removed = await useCommandHistoryStore.getState().deleteEntry(entry.id);
    if (!removed) return;
    const remaining = entries.length - 1;
    setEntries((current) => current.filter((item) => item.id !== entry.id));
    setSelectedIndex((index) => Math.min(index, Math.max(remaining - 1, 0)));
  };

  const handleClearAll = async () => {
    setSendError(null);
    const confirmed = await ask(t('commandHistory.clearConfirm'), {
      title: t('commandHistory.clearTitle'),
      kind: 'warning',
    });
    if (!confirmed) return;
    await useCommandHistoryStore.getState().clearAll();
    setEntries([]);
    setSelectedIndex(0);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!entries.length) return;
      setSelectedIndex((index) => (index + 1) % entries.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!entries.length) return;
      setSelectedIndex((index) => (index - 1 + entries.length) % entries.length);
    } else if (event.key === 'Enter') {
      const entry = entries[selectedIndex];
      if (!entry) return;
      event.preventDefault();
      sendCommand(entry.command, event.ctrlKey || event.metaKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  };

  const changeScope = (next: HistoryScope) => {
    setScope(next);
    setSendError(null);
  };

  const scopeOptions: { value: HistoryScope; label: string; disabled?: boolean }[] = [
    { value: 'all', label: t('commandHistory.scope.all') },
    {
      value: 'session',
      label: t('commandHistory.scope.session'),
      disabled: !activeScope,
    },
    { value: 'pinned', label: t('commandHistory.scope.pinned') },
  ];

  return (
    <DialogRoot
      open={isOpen}
      onOpenChange={(event) => !event.open && onClose()}
      placement="top"
      size="lg"
      scrollBehavior="inside"
    >
      <DialogContent
        mt="12vh"
        bg="bg.panel"
        borderColor="border.subtle"
        overflow="hidden"
        aria-label={t('commandHistory.title')}
      >
        <DialogBody p={0}>
          <HStack px={4} borderBottom="1px solid" borderColor="border.subtle" gap={3}>
            <Icon as={LuHistory} color="fg.muted" boxSize="18px" flexShrink={0} />
            <Input
              ref={inputRef}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSendError(null);
              }}
              onKeyDown={handleKeyDown}
              placeholder={t('commandHistory.searchPlaceholder')}
              aria-label={t('commandHistory.searchAria')}
              variant="flushed"
              border="none"
              h="52px"
            />
            <Kbd fontSize="10px" flexShrink={0}>
              ESC
            </Kbd>
          </HStack>

          {ready && enabled && (
            <HStack
              px={4}
              py={2}
              gap={1.5}
              borderBottom="1px solid"
              borderColor="border.subtle"
              flexWrap="wrap"
            >
              <Icon as={LuSearch} boxSize="11px" color="fg.subtle" />
              <HStack gap={1} role="group" aria-label={t('commandHistory.scopeAria')}>
                {scopeOptions.map((option) => {
                  const active = scope === option.value;
                  return (
                    <Button
                      key={option.value}
                      type="button"
                      size="2xs"
                      variant={active ? 'subtle' : 'ghost'}
                      colorPalette={active ? 'brand' : 'gray'}
                      disabled={option.disabled}
                      aria-pressed={active}
                      onClick={() => changeScope(option.value)}
                    >
                      {option.label}
                    </Button>
                  );
                })}
              </HStack>
            </HStack>
          )}

          <VStack
            ref={resultsRef}
            align="stretch"
            gap={1}
            p={2}
            maxH="360px"
            overflowY="auto"
            role="listbox"
            aria-label={t('commandHistory.title')}
          >
            {!ready || (enabled && loading && entries.length === 0) ? (
              <HStack p={6} justify="center" gap={2} color="fg.muted">
                <Spinner size="sm" color="brand.500" />
                <Text fontSize="12px">{t('commandHistory.loading')}</Text>
              </HStack>
            ) : !enabled ? (
              <VStack p={6} gap={2} textAlign="center">
                <Text fontSize="13px" fontWeight={600} color="fg">
                  {t('commandHistory.disabledTitle')}
                </Text>
                <Text fontSize="11.5px" color="fg.muted" maxW="360px" lineHeight="1.5">
                  {t('commandHistory.disabledHint')}
                </Text>
                <Button
                  size="xs"
                  variant="outline"
                  colorPalette="brand"
                  mt={1}
                  onClick={() => void useCommandHistoryStore.getState().setEnabled(true)}
                >
                  {t('commandHistory.enable')}
                </Button>
              </VStack>
            ) : entries.length === 0 ? (
              <VStack p={6} gap={1} textAlign="center">
                <Text fontSize="12.5px" fontWeight={500} color="fg">
                  {query.trim() || scope !== 'all'
                    ? t('commandHistory.noResults')
                    : t('commandHistory.emptyTitle')}
                </Text>
                {!query.trim() && scope === 'all' && (
                  <Text fontSize="11px" color="fg.muted">
                    {t('commandHistory.emptyHint')}
                  </Text>
                )}
              </VStack>
            ) : (
              entries.map((entry, index) => {
                const savedLabel = formatWorkspaceSavedAt(entry.timestamp, now, locale);
                const row = (
                  <HStack
                    data-history-index={index}
                    role="option"
                    aria-selected={index === selectedIndex}
                    align="flex-start"
                    gap="9px"
                    p="8px"
                    borderRadius="6px"
                    cursor="pointer"
                    bg={index === selectedIndex ? 'bg.emphasized' : 'transparent'}
                    _hover={{ bg: 'bg.emphasized' }}
                    onMouseEnter={() => setSelectedIndex(index)}
                    onClick={() => sendCommand(entry.command, false)}
                  >
                    <Icon
                      as={entry.sessionKind === 'local' ? LuTerminal : LuServer}
                      boxSize="14px"
                      color="fg.muted"
                      mt="2px"
                      flexShrink={0}
                    />
                    <Box flex={1} minW={0}>
                      <Text
                        fontFamily="monospace"
                        fontSize="12px"
                        color="fg"
                        lineClamp={2}
                        whiteSpace="pre-wrap"
                        wordBreak="break-word"
                      >
                        {entry.command}
                      </Text>
                      <HStack gap="6px" mt="3px" flexWrap="wrap" rowGap="2px">
                        <Box
                          px="6px"
                          py="0px"
                          borderRadius="full"
                          border="1px solid"
                          borderColor="border.subtle"
                          bg="bg.panel"
                          color="fg.muted"
                          fontSize="9.5px"
                          lineHeight="1.6"
                        >
                          {entry.sessionName}
                        </Box>
                        {entry.cwd && (
                          <Text fontSize="9.5px" color="fg.subtle" title={entry.cwd}>
                            {cwdLabel(entry.cwd)}
                          </Text>
                        )}
                        {entry.exitCode !== undefined && (
                          <Box
                            px="6px"
                            py="0px"
                            borderRadius="full"
                            bg={entry.exitCode === 0 ? 'success.subtle' : 'danger.subtle'}
                            color={entry.exitCode === 0 ? 'success.fg' : 'danger.fg'}
                            fontSize="9.5px"
                            lineHeight="1.6"
                            fontWeight={600}
                          >
                            {t('commandHistory.exitStatus', { code: entry.exitCode })}
                          </Box>
                        )}
                        {savedLabel && (
                          <Text
                            ml="auto"
                            fontSize="9.5px"
                            color="fg.subtle"
                            whiteSpace="nowrap"
                            title={new Date(entry.timestamp).toLocaleString(locale)}
                          >
                            {savedLabel}
                          </Text>
                        )}
                      </HStack>
                    </Box>
                    <IconButton
                      aria-label={t(
                        entry.pinned ? 'commandHistory.unpinNamed' : 'commandHistory.pinNamed',
                        { command: entry.command },
                      )}
                      title={t(
                        entry.pinned ? 'commandHistory.unpinNamed' : 'commandHistory.pinNamed',
                        { command: entry.command },
                      )}
                      size="2xs"
                      variant="ghost"
                      color={entry.pinned ? 'yellow.fg' : 'fg.subtle'}
                      flexShrink={0}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleTogglePin(entry);
                      }}
                    >
                      <LuStar size={12} fill={entry.pinned ? 'currentColor' : 'none'} />
                    </IconButton>
                    <IconButton
                      aria-label={t('commandHistory.deleteNamed', {
                        command: entry.command,
                      })}
                      size="2xs"
                      variant="ghost"
                      color="fg.subtle"
                      _hover={{ color: 'danger.fg' }}
                      flexShrink={0}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleDelete(entry);
                      }}
                    >
                      <LuTrash2 size={12} />
                    </IconButton>
                  </HStack>
                );
                return <Box key={entry.id}>{row}</Box>;
              })
            )}
          </VStack>

          {ready && enabled && (
            <Flex
              px={4}
              py={2}
              borderTop="1px solid"
              borderColor="border.subtle"
              align="center"
              gap={3}
            >
              <Text fontSize="10px" color={sendError ? 'danger.fg' : 'fg.subtle'} flex={1} minW={0}>
                {sendError ?? t('commandHistory.footerHint')}
              </Text>
              <Button
                type="button"
                size="2xs"
                variant="ghost"
                colorPalette="red"
                flexShrink={0}
                disabled={count === 0}
                onClick={() => void handleClearAll()}
              >
                {t('commandHistory.clearAll')}
              </Button>
            </Flex>
          )}
        </DialogBody>
      </DialogContent>
    </DialogRoot>
  );
};

export default CommandHistoryModal;
