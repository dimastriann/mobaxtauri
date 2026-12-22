import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Flex, HStack, IconButton, Input, Text, VStack } from '@chakra-ui/react';
import {
  LuCopy,
  LuLayers,
  LuPencil,
  LuPlus,
  LuSave,
  LuSearch,
  LuTrash2,
  LuX,
} from 'react-icons/lu';
import { ask } from '@tauri-apps/plugin-dialog';
import { useSessionStore, type Workspace } from '../store/useSessionStore';
import { useTranslation } from '../store/useLocaleStore';
import { formatWorkspaceSavedAt, sortWorkspaces, workspaceView } from '../utils/workspaceLibrary';
import PromptModal from './PromptModal';

interface WorkspacesDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveCurrent: () => void;
  onRestoreWorkspace: (workspaceId: string) => void;
}

const chipStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  h: '18px',
  px: '7px',
  borderRadius: 'full',
  border: '1px solid',
  borderColor: 'border.subtle',
  bg: 'bg.panel',
  color: 'fg.muted',
  fontSize: '9.5px',
  fontWeight: 500,
  whiteSpace: 'nowrap',
} as const;

/** Right-side workspace library matching the Aurora mockup. */
const WorkspacesDrawer: React.FC<WorkspacesDrawerProps> = ({
  isOpen,
  onClose,
  onSaveCurrent,
  onRestoreWorkspace,
}) => {
  const { t, locale } = useTranslation();
  const workspaces = useSessionStore((state) => state.workspaces);
  const sessions = useSessionStore((state) => state.sessions);
  const renameWorkspace = useSessionStore((state) => state.renameWorkspace);
  const duplicateWorkspace = useSessionStore((state) => state.duplicateWorkspace);
  const deleteWorkspace = useSessionStore((state) => state.deleteWorkspace);
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<Workspace | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const panelRef = useRef<HTMLDivElement>(null);

  const [prevOpen, setPrevOpen] = useState(isOpen);
  if (prevOpen !== isOpen) {
    setPrevOpen(isOpen);
    if (isOpen) {
      setQuery('');
      setRenaming(null);
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => panelRef.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      if (previous && document.contains(previous)) previous.focus();
    };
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
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !renaming) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, renaming]);

  const entries = useMemo(
    () =>
      sortWorkspaces(workspaces).map((workspace) => ({
        workspace,
        view: workspaceView(workspace, sessions),
      })),
    [workspaces, sessions],
  );
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const filtered = terms.length
    ? entries.filter(({ view }) => terms.every((term) => view.searchText.includes(term)))
    : entries;

  const handleDelete = async (workspace: Workspace) => {
    const confirmed = await ask(t('workspaces.deleteConfirm', { name: workspace.name }));
    if (confirmed) deleteWorkspace(workspace.id);
  };

  const handlePanelKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Tab') return;
    const focusable = panelRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable || focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  if (!isOpen) return null;

  return (
    <>
      <Box position="fixed" inset={0} zIndex={800}>
        <Box
          position="absolute"
          inset={0}
          bg="rgba(4, 8, 16, 0.62)"
          aria-hidden="true"
          data-testid="workspaces-backdrop"
          onClick={onClose}
        />
        <Box
          ref={panelRef}
          as="aside"
          role="dialog"
          aria-modal="true"
          aria-labelledby="workspaces-drawer-title"
          tabIndex={-1}
          outline="none"
          position="absolute"
          top={0}
          right={0}
          bottom={0}
          w="420px"
          maxW="calc(100vw - 24px)"
          display="flex"
          flexDirection="column"
          bg="bg.panel"
          borderLeft="1px solid"
          borderColor="border.subtle"
          boxShadow="-28px 0 70px rgba(0, 0, 0, 0.5)"
          onKeyDown={handlePanelKeyDown}
        >
          <Flex
            align="flex-start"
            gap="8px"
            px="16px"
            py="15px"
            borderBottom="1px solid"
            borderColor="border.subtle"
            flexShrink={0}
          >
            <Box minW={0} flex={1}>
              <Text
                id="workspaces-drawer-title"
                fontSize="15px"
                fontWeight={700}
                letterSpacing="-0.01em"
                color="fg"
              >
                {t('workspaces.title')}
              </Text>
              <Text fontSize="11px" color="fg.muted" mt="2px" lineClamp={1}>
                {t('workspaces.subtitle')}
              </Text>
            </Box>
            <Button
              size="xs"
              h="30px"
              px="10px"
              colorPalette="brand"
              fontSize="11.5px"
              fontWeight={700}
              flexShrink={0}
              onClick={onSaveCurrent}
            >
              <LuSave size={12} />
              <Text as="span">{t('workspaces.saveCurrent')}</Text>
            </Button>
            <IconButton
              aria-label={t('common.close')}
              size="xs"
              variant="ghost"
              color="fg.muted"
              flexShrink={0}
              onClick={onClose}
            >
              <LuX size={14} />
            </IconButton>
          </Flex>

          <Box px="16px" pt="12px" flexShrink={0}>
            <Box position="relative">
              <Box
                position="absolute"
                left="10px"
                top="50%"
                transform="translateY(-50%)"
                color="fg.subtle"
                pointerEvents="none"
              >
                <LuSearch size={14} />
              </Box>
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('workspaces.search')}
                aria-label={t('workspaces.search')}
                size="sm"
                h="34px"
                pl="30px"
                pr={query ? '28px' : undefined}
                fontSize="12px"
                bg="bg.muted"
                border="1px solid"
                borderColor="border.subtle"
                borderRadius="8px"
                _focus={{ borderColor: 'brand.500', boxShadow: '0 0 0 3px var(--app-accent-soft)' }}
              />
              {query && (
                <IconButton
                  aria-label={t('sidebar.clearSearch')}
                  size="2xs"
                  variant="ghost"
                  position="absolute"
                  right="5px"
                  top="50%"
                  transform="translateY(-50%)"
                  onClick={() => setQuery('')}
                >
                  <LuX size={11} />
                </IconButton>
              )}
            </Box>
          </Box>

          {entries.length === 0 ? (
            <VStack
              flex={1}
              align="center"
              justify="center"
              gap="10px"
              px="28px"
              textAlign="center"
            >
              <Flex
                w="48px"
                h="48px"
                borderRadius="12px"
                align="center"
                justify="center"
                bg="brand.subtle"
                color="brand.500"
                border="1px solid"
                borderColor="border.subtle"
              >
                <LuLayers size={20} />
              </Flex>
              <Text fontSize="13px" fontWeight={600} color="fg">
                {t('workspaces.emptyTitle')}
              </Text>
              <Text fontSize="11.5px" color="fg.muted" maxW="280px" lineHeight="1.5">
                {t('workspaces.emptyHint')}
              </Text>
              <Button size="xs" variant="outline" onClick={onSaveCurrent}>
                <LuPlus size={12} /> {t('workspaces.saveCurrent')}
              </Button>
            </VStack>
          ) : filtered.length === 0 ? (
            <VStack flex={1} align="center" justify="center" gap="8px" px="28px" textAlign="center">
              <LuSearch size={18} color="var(--chakra-colors-fg-subtle)" />
              <Text fontSize="12px" color="fg.muted">
                {t('workspaces.noResults')}
              </Text>
            </VStack>
          ) : (
            <VStack
              align="stretch"
              gap="10px"
              px="16px"
              py="12px"
              flex={1}
              minH={0}
              overflowY="auto"
              className="custom-scrollbar"
              role="list"
            >
              {filtered.map(({ workspace, view }) => {
                const savedLabel = formatWorkspaceSavedAt(workspace.savedAt, now, locale);
                const totalSlots =
                  Math.ceil(Math.max(view.paneCells.length, 1) / view.previewColumns) *
                  view.previewColumns;
                const fillers = Math.max(totalSlots - view.paneCells.length, 0);
                const missingTitle = view.missingConfigIds.join(', ');
                return (
                  <Flex
                    key={workspace.id}
                    role="listitem"
                    gap="12px"
                    p="11px"
                    borderRadius="10px"
                    bg="bg.muted"
                    border="1px solid"
                    borderColor="border.subtle"
                  >
                    <Box
                      aria-hidden="true"
                      w="78px"
                      h="58px"
                      flexShrink={0}
                      display="grid"
                      gridTemplateColumns={`repeat(${view.previewColumns}, 1fr)`}
                      gap="3px"
                      p="4px"
                      borderRadius="7px"
                      bg="bg.panel"
                      border="1px solid"
                      borderColor="border.subtle"
                    >
                      {view.paneCells.map((cell) => (
                        <Box
                          key={cell.paneIndex}
                          borderRadius="3px"
                          bg={cell.active ? 'brand.subtle' : 'bg.emphasized'}
                          border="1px solid"
                          borderColor={cell.active ? 'brand.500' : 'transparent'}
                          title={cell.label}
                        />
                      ))}
                      {Array.from({ length: fillers }, (_, index) => (
                        <Box
                          key={`empty-${index}`}
                          borderRadius="3px"
                          bg="bg.emphasized"
                          opacity={0.45}
                        />
                      ))}
                    </Box>
                    <Box flex={1} minW={0}>
                      <Flex align="baseline" gap="8px">
                        <Text fontSize="13px" fontWeight={600} color="fg" truncate>
                          {workspace.name}
                        </Text>
                        {savedLabel && (
                          <Text
                            ml="auto"
                            fontSize="10.5px"
                            color="fg.subtle"
                            whiteSpace="nowrap"
                            flexShrink={0}
                            title={new Date(workspace.savedAt).toLocaleString(locale)}
                          >
                            {savedLabel}
                          </Text>
                        )}
                      </Flex>
                      <Text
                        fontSize="11px"
                        color="fg.muted"
                        fontFamily="monospace"
                        truncate
                        mt="3px"
                      >
                        {view.tabLabels.join(' · ') || '—'}
                      </Text>
                      <HStack gap="6px" mt="6px" flexWrap="wrap">
                        <Box {...chipStyle}>{t(`workspaces.layout.${view.paneLayout}`)}</Box>
                        <Box {...chipStyle}>
                          {view.paneCount === 1
                            ? t('workspaces.paneCountOne')
                            : t('workspaces.paneCount', { count: view.paneCount })}
                        </Box>
                        {view.missingConfigIds.length > 0 && (
                          <Box
                            {...chipStyle}
                            bg="danger.subtle"
                            borderColor="transparent"
                            color="danger.fg"
                            fontWeight={600}
                            title={t('workspaces.missingTitle', { names: missingTitle })}
                          >
                            {view.missingConfigIds.length === 1
                              ? t('workspaces.missingProfileOne')
                              : t('workspaces.missingProfiles', {
                                  count: view.missingConfigIds.length,
                                })}
                          </Box>
                        )}
                      </HStack>
                      <HStack gap="6px" mt="8px">
                        <Button
                          size="xs"
                          h="26px"
                          px="10px"
                          fontSize="11px"
                          fontWeight={600}
                          colorPalette="brand"
                          variant="subtle"
                          onClick={() => onRestoreWorkspace(workspace.id)}
                        >
                          {t('workspaces.restore')}
                        </Button>
                        <IconButton
                          aria-label={t('workspaces.renameNamed', { name: workspace.name })}
                          title={t('workspaces.renameNamed', { name: workspace.name })}
                          size="2xs"
                          h="26px"
                          w="26px"
                          variant="ghost"
                          color="fg.muted"
                          onClick={() => setRenaming(workspace)}
                        >
                          <LuPencil size={12} />
                        </IconButton>
                        <IconButton
                          aria-label={t('workspaces.duplicateNamed', { name: workspace.name })}
                          title={t('workspaces.duplicateNamed', { name: workspace.name })}
                          size="2xs"
                          h="26px"
                          w="26px"
                          variant="ghost"
                          color="fg.muted"
                          onClick={() =>
                            duplicateWorkspace(
                              workspace.id,
                              t('workspaces.copyName', { name: workspace.name }),
                            )
                          }
                        >
                          <LuCopy size={12} />
                        </IconButton>
                        <IconButton
                          aria-label={t('workspaces.deleteNamed', { name: workspace.name })}
                          title={t('workspaces.deleteNamed', { name: workspace.name })}
                          size="2xs"
                          h="26px"
                          w="26px"
                          variant="ghost"
                          color="fg.muted"
                          _hover={{ color: 'danger.fg' }}
                          onClick={() => void handleDelete(workspace)}
                        >
                          <LuTrash2 size={12} />
                        </IconButton>
                      </HStack>
                    </Box>
                  </Flex>
                );
              })}
            </VStack>
          )}

          <Box px="16px" py="10px" borderTop="1px solid" borderColor="border.subtle" flexShrink={0}>
            <Text fontSize="10px" color="fg.subtle" lineHeight="1.4">
              {t('workspaces.footerHint')}
            </Text>
          </Box>
        </Box>
      </Box>

      <PromptModal
        isOpen={renaming !== null}
        title={t('workspaces.renameTitle')}
        fields={[
          {
            key: 'name',
            label: t('workspaces.nameLabel'),
            defaultValue: renaming?.name ?? '',
            placeholder: t('workspaces.nameLabel'),
          },
        ]}
        onConfirm={({ name }) => {
          if (renaming) renameWorkspace(renaming.id, name);
          setRenaming(null);
        }}
        onClose={() => setRenaming(null)}
      />
    </>
  );
};

export default WorkspacesDrawer;
