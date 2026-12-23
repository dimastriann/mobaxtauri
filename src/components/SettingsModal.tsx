import React, { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  Stack,
  Input,
  Button,
  HStack,
  Text,
  Box,
  Switch,
  Flex,
  Icon,
  VStack,
} from '@chakra-ui/react';
import { DialogRoot, DialogContent, DialogBody } from './ui/dialog';
import { useColorMode, type ColorModePreference } from './ui/color-mode';
import { useAppThemeStore } from '../store/useAppThemeStore';
import { useAppearancePrefsStore, type InterfaceDensity } from '../store/useAppearancePrefsStore';
import { APP_THEMES } from '../utils/appThemes';
import {
  LuTerminal,
  LuPalette,
  LuServer,
  LuMonitor,
  LuKeyboard,
  LuRotateCcw,
  LuCode,
  LuHistory,
  LuPlus,
  LuTrash2,
  LuShieldCheck,
  LuKeyRound,
  LuSettings,
  LuSearch,
  LuCopy,
} from 'react-icons/lu';
import { ask, open, save } from '@tauri-apps/plugin-dialog';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import type { KnownHost } from '../types/ssh';
import SshKeyManager from './SshKeyManager';
import { useSessionStore } from '../store/useSessionStore';
import { useCommandHistoryStore } from '../store/useCommandHistoryStore';
import {
  SHELL_INTEGRATION_OPTIONS,
  shellIntegrationSnippet,
  type ShellIntegrationShell,
} from '../utils/shellIntegration';
import { toaster } from './ui/toaster';
import { useCredentialStore } from '../store/useCredentialStore';
import { useSftpStore } from '../store/useSftpStore';
import { useTerminalAppearanceStore } from '../store/useTerminalAppearanceStore';
import {
  loadLocalShellProfile,
  saveLocalShellProfile,
  type LocalShellOption,
} from '../utils/localShell';
import { useTranslation } from '../store/useLocaleStore';
import { LOCALES, type Locale } from '../i18n';
import {
  DEFAULT_SHORTCUTS,
  KeyboardShortcuts,
  loadKeyboardShortcuts,
  saveKeyboardShortcuts,
  shortcutFromEvent,
  ShortcutAction,
  SHORTCUT_LABELS,
} from '../utils/keyboardShortcuts';
import {
  loadReconnectSettings,
  saveReconnectSettings,
  type ReconnectSettings,
} from '../utils/reconnectPolicy';
import { AUTO_LOCK_OPTIONS, loadAutoLockMinutes, saveAutoLockMinutes } from '../utils/idleLock';
import { loadBandwidthLimitKbps } from '../utils/bandwidthLimit';
import type { SessionLogEntry } from '../types/sessionLogs';
import { formatFileSize } from '../utils/formatFileSize';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type SettingsTab =
  | 'appearance'
  | 'terminal'
  | 'startup'
  | 'ssh'
  | 'keys'
  | 'shortcuts'
  | 'snippets'
  | 'history'
  | 'about';

const SETTINGS_TAB_KEYWORDS: Partial<Record<SettingsTab, string>> = {
  history: 'command history shell integration snippet privacy clear past commands',
};

const SETTINGS_GROUPS: {
  key: 'interface' | 'connections' | 'workflow' | 'app';
  tabs: SettingsTab[];
}[] = [
  { key: 'interface', tabs: ['appearance', 'terminal', 'startup'] },
  { key: 'connections', tabs: ['ssh', 'keys'] },
  { key: 'workflow', tabs: ['shortcuts', 'snippets', 'history'] },
  { key: 'app', tabs: ['about'] },
];

const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance');
  const [query, setQuery] = useState('');
  const { t } = useTranslation();

  const tabs: { id: SettingsTab; label: string; icon: React.ElementType }[] = [
    { id: 'appearance', label: t('settings.tab.appearance'), icon: LuPalette },
    { id: 'terminal', label: t('settings.tab.terminal'), icon: LuTerminal },
    { id: 'startup', label: t('settings.tab.startup'), icon: LuRotateCcw },
    { id: 'ssh', label: t('settings.tab.ssh'), icon: LuServer },
    { id: 'keys', label: t('settings.tab.keys'), icon: LuKeyRound },
    { id: 'shortcuts', label: t('settings.tab.shortcuts'), icon: LuKeyboard },
    { id: 'snippets', label: t('settings.tab.snippets'), icon: LuCode },
    { id: 'history', label: t('settings.tab.history'), icon: LuHistory },
    { id: 'about', label: t('settings.tab.about'), icon: LuMonitor },
  ];

  const subtitles: Record<SettingsTab, string> = {
    appearance: t('settings.subtitle.appearance'),
    terminal: t('settings.subtitle.terminal'),
    startup: t('settings.subtitle.startup'),
    ssh: t('settings.subtitle.ssh'),
    keys: t('settings.subtitle.keys'),
    shortcuts: t('settings.subtitle.shortcuts'),
    snippets: t('settings.subtitle.snippets'),
    history: t('settings.subtitle.history'),
    about: t('settings.subtitle.about'),
  };

  const groupLabels: Record<(typeof SETTINGS_GROUPS)[number]['key'], string> = {
    interface: t('settings.group.interface'),
    connections: t('settings.group.connections'),
    workflow: t('settings.group.workflow'),
    app: t('settings.group.app'),
  };

  const active = tabs.find((tab) => tab.id === activeTab) ?? tabs[0];
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visibleIds = new Set(
    tabs
      .filter(
        (tab) =>
          !normalizedQuery ||
          tab.label.toLocaleLowerCase().includes(normalizedQuery) ||
          (SETTINGS_TAB_KEYWORDS[tab.id] ?? '').includes(normalizedQuery),
      )
      .map((tab) => tab.id),
  );

  return (
    <DialogRoot
      open={isOpen}
      onOpenChange={(event) => !event.open && onClose()}
      size="cover"
      placement="center"
    >
      <DialogContent
        bg="bg.panel"
        borderColor="border.subtle"
        w="1184px"
        maxW="1184px"
        h="678px"
        maxH="calc(100vh - 32px)"
        p={0}
        overflow="hidden"
        borderRadius="16px"
        boxShadow="0 40px 120px rgba(0, 0, 0, 0.55)"
      >
        <DialogBody p={0} m={0} display="flex" flex={1} minH={0} overflow="hidden">
          {/* Grouped navigation */}
          <Box
            w="212px"
            flexShrink={0}
            display="flex"
            flexDirection="column"
            gap="2px"
            pt="16px"
            pb="12px"
            px="11px"
            bg="bg.muted"
            borderRight="1px solid"
            borderColor="border.subtle"
          >
            <HStack px="9px" pt="2px" pb="10px" gap="8px">
              <Icon as={LuSettings} boxSize="16px" color="brand.500" />
              <Text fontSize="15px" fontWeight={700} color="fg">
                {t('settings.title')}
              </Text>
            </HStack>
            <HStack
              h="30px"
              mb="8px"
              px="9px"
              gap="7px"
              borderRadius="8px"
              bg="bg.panel"
              border="1px solid"
              borderColor="border.subtle"
              color="fg.subtle"
              flexShrink={0}
            >
              <Icon as={LuSearch} boxSize="13px" />
              <Input
                variant="subtle"
                size="xs"
                h="26px"
                px="0"
                fontSize="11.5px"
                bg="transparent"
                border="none"
                _focus={{ boxShadow: 'none' }}
                placeholder={t('settings.searchPlaceholder')}
                aria-label={t('settings.searchPlaceholder')}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </HStack>
            <Box flex={1} minH={0} overflowY="auto" className="custom-scrollbar">
              {SETTINGS_GROUPS.map((group) => {
                const groupTabs = tabs.filter(
                  (tab) => group.tabs.includes(tab.id) && visibleIds.has(tab.id),
                );
                if (groupTabs.length === 0) return null;
                return (
                  <Box key={group.key}>
                    <Text
                      px="9px"
                      pt="10px"
                      pb="4px"
                      fontSize="9px"
                      fontWeight={700}
                      letterSpacing="0.13em"
                      textTransform="uppercase"
                      color="fg.subtle"
                    >
                      {groupLabels[group.key]}
                    </Text>
                    {groupTabs.map((tab) => {
                      const on = tab.id === activeTab;
                      return (
                        <Box
                          key={tab.id}
                          as="button"
                          w="100%"
                          h="32px"
                          display="flex"
                          alignItems="center"
                          gap="9px"
                          px="9px"
                          borderRadius="8px"
                          cursor="pointer"
                          fontSize="12px"
                          fontWeight={on ? 600 : 400}
                          color={on ? 'brand.500' : 'fg.muted'}
                          bg={on ? 'brand.subtle' : 'transparent'}
                          border="1px solid"
                          borderColor={on ? 'brand.500' : 'transparent'}
                          textAlign="left"
                          aria-current={on ? 'page' : undefined}
                          _hover={{ bg: on ? 'brand.subtle' : 'bg.emphasized' }}
                          onClick={() => setActiveTab(tab.id)}
                        >
                          <Icon as={tab.icon} boxSize="14px" opacity={0.9} />
                          <Text truncate>{tab.label}</Text>
                        </Box>
                      );
                    })}
                  </Box>
                );
              })}
            </Box>
            <Box
              mt="auto"
              px="9px"
              pt="8px"
              borderTop="1px solid"
              borderColor="border.subtle"
              fontSize="10px"
              color="fg.subtle"
              lineHeight="1.5"
            >
              <Text as="span" fontWeight={600} color="fg.muted">
                MobaXTauri v{__APP_VERSION__}
              </Text>
              <br />
              {t('settings.instantApply')}
            </Box>
          </Box>

          {/* Content column */}
          <Box flex={1} minW={0} display="flex" flexDirection="column">
            <Flex
              align="center"
              gap="12px"
              px="24px"
              pt="16px"
              pb="13px"
              borderBottom="1px solid"
              borderColor="border.subtle"
              flexShrink={0}
            >
              <Box>
                <Text fontSize="17px" fontWeight={700} letterSpacing="-0.01em" color="fg">
                  {active.label}
                </Text>
                <Text fontSize="11.5px" color="fg.muted" mt="2px">
                  {subtitles[active.id]}
                </Text>
              </Box>
              <HStack ml="auto" gap="6px" fontSize="10px" color="fg.subtle">
                {t('settings.closeHint')}
                <Box
                  as="span"
                  fontFamily="monospace"
                  fontSize="9.5px"
                  px="6px"
                  py="2px"
                  border="1px solid"
                  borderColor="border.subtle"
                  borderRadius="5px"
                  bg="bg.muted"
                >
                  Esc
                </Box>
              </HStack>
            </Flex>
            <Box
              flex={1}
              minH={0}
              overflowY="auto"
              className="custom-scrollbar"
              px="24px"
              py="16px"
            >
              {activeTab === 'appearance' && <AppearanceSettings onOpenTab={setActiveTab} />}
              {activeTab === 'terminal' && <TerminalSettings />}
              {activeTab === 'startup' && <StartupSettings />}
              {activeTab === 'ssh' && <SshSettings />}
              {activeTab === 'keys' && <SshKeyManager />}
              {activeTab === 'shortcuts' && <ShortcutSettings />}
              {activeTab === 'snippets' && <SnippetSettings />}
              {activeTab === 'history' && (
                <Stack gap={6}>
                  <CommandHistorySettings />
                  <ConnectionHistorySettings />
                </Stack>
              )}
              {activeTab === 'about' && <AboutSettings />}
            </Box>
            <Flex
              align="center"
              justify="space-between"
              px="24px"
              py="11px"
              borderTop="1px solid"
              borderColor="border.subtle"
              flexShrink={0}
              fontSize="10.5px"
              color="fg.subtle"
            >
              {t('settings.savedAutomatically')}
              <Button size="xs" colorPalette="blue" onClick={onClose}>
                {t('settings.done')}
              </Button>
            </Flex>
          </Box>
        </DialogBody>
      </DialogContent>
    </DialogRoot>
  );
};
const SnippetSettings: React.FC = () => {
  const { t } = useTranslation();
  const snippets = useSessionStore((state) => state.snippets);
  const addSnippet = useSessionStore((state) => state.addSnippet);
  const deleteSnippet = useSessionStore((state) => state.deleteSnippet);
  const [name, setName] = useState('');
  const [command, setCommand] = useState('');

  const handleAdd = () => {
    if (!name.trim() || !command.trim()) return;
    addSnippet(name.trim(), command);
    setName('');
    setCommand('');
  };

  return (
    <Stack gap={3}>
      <Text fontSize="14px" fontWeight="bold" color="fg">
        {t('settings.snippets.heading')}
      </Text>
      <Input
        size="sm"
        placeholder={t('settings.snippets.namePlaceholder')}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <HStack align="stretch">
        <Input
          size="sm"
          fontFamily="monospace"
          placeholder={t('settings.snippets.commandPlaceholder')}
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
        />
        <Button
          size="sm"
          colorPalette="blue"
          onClick={handleAdd}
          disabled={!name.trim() || !command.trim()}
        >
          <LuPlus /> {t('settings.snippets.add')}
        </Button>
      </HStack>
      <VStack align="stretch" gap={1}>
        {snippets.map((snippet) => (
          <HStack key={snippet.id} p={2} borderRadius="md" bg="bg.muted">
            <Box flex={1} minW={0}>
              <Text fontSize="12px" fontWeight="500" lineClamp={1}>
                {snippet.name}
              </Text>
              <Text fontSize="10px" color="fg.muted" fontFamily="monospace" lineClamp={1}>
                {snippet.command}
              </Text>
            </Box>
            <Button
              size="xs"
              variant="ghost"
              colorPalette="red"
              onClick={() => deleteSnippet(snippet.id)}
            >
              <LuTrash2 />
            </Button>
          </HStack>
        ))}
        {!snippets.length && (
          <Text fontSize="11px" color="fg.muted">
            {t('settings.snippets.empty')}
          </Text>
        )}
      </VStack>
    </Stack>
  );
};

export const CommandHistorySettings: React.FC = () => {
  const { t } = useTranslation();
  const enabled = useCommandHistoryStore((state) => state.enabled);
  const skipSensitive = useCommandHistoryStore((state) => state.skipSensitive);
  const count = useCommandHistoryStore((state) => state.count);
  const [shell, setShell] = useState<ShellIntegrationShell>('bash');

  useEffect(() => {
    void useCommandHistoryStore.getState().loadStatus();
  }, []);

  const snippet = shellIntegrationSnippet(shell);
  const fileHint = SHELL_INTEGRATION_OPTIONS.find((option) => option.id === shell)?.fileHint ?? '';

  const handleCopySnippet = async () => {
    try {
      await writeText(snippet);
      toaster.create({ title: t('settings.commandHistory.copied'), type: 'success' });
    } catch (error) {
      toaster.create({
        title: t('settings.commandHistory.copyFailed'),
        description: String(error),
        type: 'error',
      });
    }
  };

  const handleClear = async () => {
    const confirmed = await ask(t('settings.commandHistory.clearConfirm'), {
      title: t('settings.commandHistory.clearTitle'),
      kind: 'warning',
    });
    if (!confirmed) return;
    await useCommandHistoryStore.getState().clearAll();
    toaster.create({ title: t('settings.commandHistory.cleared'), type: 'success' });
  };

  return (
    <Stack gap={3}>
      <Flex justify="space-between" align="center">
        <Text fontSize="14px" fontWeight="bold" color="fg">
          {t('settings.commandHistory.heading')}
        </Text>
        <Text fontSize="11px" color="fg.muted">
          {t('settings.commandHistory.count', { count })}
        </Text>
      </Flex>
      <Text fontSize="11px" color="fg.muted" lineHeight="1.5">
        {t('settings.commandHistory.privacyNote')}
      </Text>
      <Box borderRadius="md" bg="bg.muted" border="1px solid" borderColor="border.subtle" px={3}>
        <SettingRow
          label={t('settings.commandHistory.enabled')}
          desc={t('settings.commandHistory.enabledHelper')}
        >
          <Switch.Root
            checked={enabled}
            onCheckedChange={(event) =>
              void useCommandHistoryStore.getState().setEnabled(event.checked)
            }
            colorPalette="blue"
            size="sm"
          >
            <Switch.HiddenInput aria-label={t('settings.commandHistory.enabled')} />
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Root>
        </SettingRow>
        <SettingRow
          label={t('settings.commandHistory.skipSensitive')}
          desc={t('settings.commandHistory.skipSensitiveHelper')}
          last
        >
          <Switch.Root
            checked={skipSensitive}
            onCheckedChange={(event) =>
              void useCommandHistoryStore.getState().setSkipSensitive(event.checked)
            }
            colorPalette="blue"
            size="sm"
          >
            <Switch.HiddenInput aria-label={t('settings.commandHistory.skipSensitive')} />
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Root>
        </SettingRow>
      </Box>
      <HStack>
        <Button
          type="button"
          size="xs"
          variant="subtle"
          colorPalette="red"
          disabled={count === 0}
          onClick={() => void handleClear()}
        >
          {t('settings.commandHistory.clearAll')}
        </Button>
      </HStack>
      <Box borderRadius="md" bg="bg.muted" border="1px solid" borderColor="border.subtle" p={3}>
        <Text fontSize="12px" fontWeight={600} color="fg">
          {t('settings.commandHistory.integrationHeading')}
        </Text>
        <Text fontSize="10.5px" color="fg.muted" mt={1} lineHeight="1.5">
          {t('settings.commandHistory.integrationHint')}
        </Text>
        <HStack mt={2} gap={2} align="center" flexWrap="wrap">
          <select
            aria-label={t('settings.commandHistory.integrationShellAria')}
            value={shell}
            onChange={(event) => setShell(event.target.value as ShellIntegrationShell)}
            style={{ ...settingsSelectStyle, width: '140px' }}
          >
            {SHELL_INTEGRATION_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => void handleCopySnippet()}
          >
            <LuCopy size={12} />
            {t('settings.commandHistory.copySnippet')}
          </Button>
          <Text fontSize="10px" color="fg.subtle">
            {t('settings.commandHistory.fileHint', { file: fileHint })}
          </Text>
        </HStack>
        <Box
          mt={2}
          p={2}
          borderRadius="6px"
          bg="bg.panel"
          border="1px solid"
          borderColor="border.subtle"
          maxH="140px"
          overflowY="auto"
          className="custom-scrollbar"
        >
          <Text
            as="pre"
            fontFamily="monospace"
            fontSize="10px"
            whiteSpace="pre-wrap"
            wordBreak="break-word"
            m={0}
            color="fg.muted"
          >
            {snippet}
          </Text>
        </Box>
      </Box>
    </Stack>
  );
};

const ConnectionHistorySettings: React.FC = () => {
  const { t } = useTranslation();
  const history = useSessionStore((state) => state.connectionHistory);
  const clearHistory = useSessionStore((state) => state.clearConnectionHistory);
  return (
    <Stack gap={3}>
      <Flex justify="space-between" align="center">
        <Text fontSize="14px" fontWeight="bold" color="fg">
          {t('settings.history.heading')}
        </Text>
        <Button size="xs" variant="ghost" onClick={clearHistory} disabled={!history.length}>
          {t('settings.history.clear')}
        </Button>
      </Flex>
      <VStack align="stretch" gap={1}>
        {history.map((entry) => (
          <Box key={entry.id} p={2} borderRadius="md" bg="bg.muted">
            <HStack justify="space-between">
              <Text fontSize="12px" fontWeight="500" lineClamp={1}>
                {entry.sessionName}
              </Text>
              <Text
                fontSize="10px"
                color={
                  entry.status === 'connected'
                    ? 'green.fg'
                    : entry.status === 'failed'
                      ? 'red.fg'
                      : 'orange.fg'
                }
              >
                {t(`settings.history.${entry.status}` as const)}
              </Text>
            </HStack>
            <Text fontSize="10px" color="fg.muted">
              {new Date(entry.timestamp).toLocaleString()}
              {entry.host ? ` · ${entry.host}` : ''}
            </Text>
            {entry.message && (
              <Text fontSize="10px" color="red.fg" lineClamp={2}>
                {entry.message}
              </Text>
            )}
          </Box>
        ))}
        {!history.length && (
          <Text fontSize="11px" color="fg.muted">
            {t('settings.history.empty')}
          </Text>
        )}
      </VStack>
    </Stack>
  );
};

// ── Keyboard Shortcut Settings ──────────────────────────────
const ShortcutSettings: React.FC = () => {
  const { t } = useTranslation();
  const [shortcuts, setShortcuts] = useState<KeyboardShortcuts>(loadKeyboardShortcuts);
  const [recording, setRecording] = useState<ShortcutAction | null>(null);

  const updateShortcut = (action: ShortcutAction, shortcut: string) => {
    const updated = { ...shortcuts, [action]: shortcut };
    setShortcuts(updated);
    saveKeyboardShortcuts(updated);
    setRecording(null);
  };

  const resetShortcuts = () => {
    setShortcuts(DEFAULT_SHORTCUTS);
    saveKeyboardShortcuts(DEFAULT_SHORTCUTS);
    setRecording(null);
  };

  return (
    <Stack gap={3}>
      <Flex justify="space-between" align="center">
        <Text fontSize="14px" fontWeight="bold" color="fg">
          {t('settings.shortcuts.heading')}
        </Text>
        <Button size="xs" variant="ghost" onClick={resetShortcuts}>
          <LuRotateCcw /> {t('settings.shortcuts.reset')}
        </Button>
      </Flex>
      <Text fontSize="11px" color="fg.muted">
        {t('settings.shortcuts.hint')}
      </Text>
      {Object.keys(SHORTCUT_LABELS).map((key) => {
        const action = key as ShortcutAction;
        const duplicate = Object.entries(shortcuts).some(
          ([otherAction, value]) => otherAction !== action && value === shortcuts[action],
        );
        return (
          <Flex key={action} justify="space-between" align="center" gap={3}>
            <Text fontSize="12px" color="fg">
              {t(`shortcut.${action}` as const)}
            </Text>
            <Input
              size="xs"
              w="145px"
              readOnly
              value={recording === action ? t('settings.shortcuts.pressKeys') : shortcuts[action]}
              color={duplicate ? 'orange.fg' : undefined}
              cursor="pointer"
              textAlign="center"
              onClick={() => setRecording(action)}
              onBlur={() => setRecording(null)}
              onKeyDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (event.key === 'Escape') {
                  setRecording(null);
                  return;
                }
                const shortcut = shortcutFromEvent(event);
                if (shortcut) updateShortcut(action, shortcut);
              }}
            />
          </Flex>
        );
      })}
      {new Set(Object.values(shortcuts)).size !== Object.keys(shortcuts).length && (
        <Text fontSize="11px" color="orange.fg">
          {t('settings.shortcuts.duplicate')}
        </Text>
      )}
    </Stack>
  );
};

// ── Appearance Settings ──────────────────────────────────────
const SettingRow: React.FC<{
  label: string;
  desc: string;
  children: React.ReactNode;
  last?: boolean;
}> = ({ label, desc, children, last }) => (
  <Flex
    align="center"
    justify="space-between"
    gap="14px"
    py="8px"
    borderBottom={last ? undefined : '1px solid'}
    borderColor="border.subtle"
  >
    <Box minW={0}>
      <Text fontSize="12px" fontWeight={500} color="fg">
        {label}
      </Text>
      <Text fontSize="10.5px" color="fg.muted" mt="1px" lineHeight="1.4">
        {desc}
      </Text>
    </Box>
    {children}
  </Flex>
);

const Segmented: React.FC<{
  ariaLabel: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}> = ({ ariaLabel, value, options, onChange }) => (
  <HStack
    gap="2px"
    p="2px"
    bg="bg.panel"
    border="1px solid"
    borderColor="border.subtle"
    borderRadius="8px"
    flexShrink={0}
    role="group"
    aria-label={ariaLabel}
  >
    {options.map((option) => {
      const on = option.value === value;
      return (
        <Box
          key={option.value}
          as="button"
          px="10px"
          py="4px"
          borderRadius="6px"
          fontSize="11px"
          fontWeight={on ? 600 : 400}
          color={on ? 'brand.500' : 'fg.muted'}
          bg={on ? 'brand.subtle' : 'transparent'}
          cursor="pointer"
          aria-pressed={on}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </Box>
      );
    })}
  </HStack>
);

const ThemePreviewCard: React.FC<{ theme: (typeof APP_THEMES)[number] }> = ({ theme }) => {
  const palette = theme.dark;
  return (
    <Box
      h="86px"
      borderRadius="8px"
      overflow="hidden"
      display="flex"
      border="1px solid"
      borderColor="border.subtle"
      bg={palette.panel}
    >
      <Box
        w="30px"
        bg={palette.surface}
        p="6px 4px"
        display="flex"
        flexDirection="column"
        gap="4px"
      >
        <Box h="4px" w="60%" borderRadius="2px" bg={palette.accent} />
        <Box h="4px" w="80%" borderRadius="2px" bg={palette.muted} />
        <Box h="4px" w="50%" borderRadius="2px" bg={palette.muted} />
      </Box>
      <Box flex={1} p="7px 8px" display="flex" flexDirection="column" gap="5px">
        <Box display="flex" gap="4px">
          <Box flex={1} h="7px" borderRadius="3px" bg={palette.accent} opacity={0.8} />
          <Box flex={1} h="7px" borderRadius="3px" bg={palette.muted} />
        </Box>
        <Box
          flex={1}
          borderRadius="5px"
          bg={palette.surface}
          p="6px"
          display="flex"
          flexDirection="column"
          gap="4px"
        >
          <Box h="3px" w="62%" borderRadius="2px" bg={palette.accent} />
          <Box h="3px" w="82%" borderRadius="2px" bg={palette.muted} />
          <Box h="3px" w="44%" borderRadius="2px" bg={palette['accent-2']} />
        </Box>
      </Box>
    </Box>
  );
};

const AppearanceSettings: React.FC<{ onOpenTab: (tab: SettingsTab) => void }> = ({ onOpenTab }) => {
  const { mode, setMode } = useColorMode();
  const { t, locale, setLocale } = useTranslation();
  const themeId = useAppThemeStore((state) => state.themeId);
  const setThemeId = useAppThemeStore((state) => state.setThemeId);
  const density = useAppearancePrefsStore((state) => state.density);
  const setDensity = useAppearancePrefsStore((state) => state.setDensity);
  const reduceMotion = useAppearancePrefsStore((state) => state.reduceMotion);
  const setReduceMotion = useAppearancePrefsStore((state) => state.setReduceMotion);
  const showStatusBar = useAppearancePrefsStore((state) => state.showStatusBar);
  const setShowStatusBar = useAppearancePrefsStore((state) => state.setShowStatusBar);
  const syncTerminalSkin = useAppearancePrefsStore((state) => state.syncTerminalSkin);
  const setSyncTerminalSkin = useAppearancePrefsStore((state) => state.setSyncTerminalSkin);
  const terminalThemes = useTerminalAppearanceStore((state) => state.themes);
  const selectedTerminalThemeId = useTerminalAppearanceStore((state) => state.selectedThemeId);
  const fontPreferences = useTerminalAppearanceStore((state) => state.fontPreferences);
  const terminalThemeName =
    terminalThemes.find((theme) => theme.id === selectedTerminalThemeId)?.name ??
    t('terminal.theme.matchApp');

  return (
    <Stack gap="14px">
      <Box>
        <Flex align="baseline" justify="space-between" mb="8px" gap="12px">
          <Text fontSize="12.5px" fontWeight={700} color="fg">
            {t('settings.appearance.appTheme')}
          </Text>
          <Text fontSize="11px" color="fg.muted">
            {t('settings.appearance.appThemeHint')}
          </Text>
        </Flex>
        <Box display="grid" gridTemplateColumns="repeat(3, minmax(0, 1fr))" gap="12px">
          {APP_THEMES.map((theme) => {
            const on = theme.id === themeId;
            return (
              <Box
                key={theme.id}
                as="button"
                textAlign="left"
                p="9px"
                borderRadius="12px"
                bg="bg.muted"
                border="1px solid"
                borderColor={on ? 'brand.500' : 'border.subtle'}
                boxShadow={on ? '0 0 0 2px var(--app-accent-soft)' : undefined}
                cursor="pointer"
                aria-pressed={on}
                onClick={() => setThemeId(theme.id)}
              >
                <ThemePreviewCard theme={theme} />
                <Flex align="flex-start" gap="8px" mt="8px" px="2px">
                  <Box flex={1} minW={0}>
                    <Text fontSize="12px" fontWeight={600} color="fg">
                      {theme.name}
                    </Text>
                    <Text fontSize="10px" color="fg.muted" mt="2px" lineHeight="1.4">
                      {theme.description}
                    </Text>
                    <HStack gap="4px" mt="5px">
                      {theme.swatches.map((color) => (
                        <Box
                          key={color}
                          w="10px"
                          h="10px"
                          borderRadius="full"
                          bg={color}
                          border="1px solid"
                          borderColor="border.subtle"
                        />
                      ))}
                    </HStack>
                  </Box>
                  <Box
                    w="18px"
                    h="18px"
                    borderRadius="full"
                    display="grid"
                    placeItems="center"
                    fontSize="10px"
                    fontWeight={800}
                    flexShrink={0}
                    border="1px solid"
                    borderColor={on ? 'brand.500' : 'border.subtle'}
                    bg={on ? 'brand.500' : 'bg.panel'}
                    color={on ? 'brand.contrast' : 'transparent'}
                  >
                    ✓
                  </Box>
                </Flex>
              </Box>
            );
          })}
        </Box>
      </Box>

      <Box display="grid" gridTemplateColumns="1fr 1fr" gap="14px" alignItems="start">
        <Box
          bg="bg.muted"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="12px"
          px="13px"
          pb="6px"
        >
          <Text
            fontSize="10px"
            fontWeight={700}
            letterSpacing="0.08em"
            textTransform="uppercase"
            color="fg.subtle"
            pt="8px"
            pb="4px"
          >
            {t('settings.appearance.interface')}
          </Text>
          <SettingRow
            label={t('settings.appearance.appearanceMode')}
            desc={t('settings.appearance.appearanceModeDesc')}
          >
            <Segmented
              ariaLabel={t('settings.appearance.appearanceMode')}
              value={mode}
              onChange={(value) => setMode(value as ColorModePreference)}
              options={[
                { value: 'system', label: t('settings.appearance.system') },
                { value: 'light', label: t('settings.appearance.light') },
                { value: 'dark', label: t('settings.appearance.dark') },
              ]}
            />
          </SettingRow>
          <SettingRow
            label={t('appearance.language.label')}
            desc={t('settings.appearance.languageDesc')}
          >
            <select
              aria-label={t('appearance.language.label')}
              value={locale}
              onChange={(event) => setLocale(event.target.value as Locale)}
              style={{
                minWidth: '132px',
                height: '30px',
                backgroundColor: 'var(--chakra-colors-bg-panel)',
                border: '1px solid var(--chakra-colors-border-subtle)',
                borderRadius: '8px',
                padding: '0 10px',
                fontSize: '11.5px',
                color: 'inherit',
              }}
            >
              {LOCALES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </SettingRow>
          <SettingRow
            label={t('settings.appearance.density')}
            desc={t('settings.appearance.densityDesc')}
          >
            <Segmented
              ariaLabel={t('settings.appearance.density')}
              value={density}
              onChange={(value) => setDensity(value as InterfaceDensity)}
              options={[
                { value: 'comfortable', label: t('settings.appearance.comfortable') },
                { value: 'compact', label: t('settings.appearance.compact') },
              ]}
            />
          </SettingRow>
          <SettingRow
            label={t('settings.appearance.showStatusBar')}
            desc={t('settings.appearance.showStatusBarDesc')}
          >
            <Switch.Root
              checked={showStatusBar}
              onCheckedChange={(event) => setShowStatusBar(event.checked)}
              colorPalette="blue"
              size="sm"
            >
              <Switch.HiddenInput />
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch.Root>
          </SettingRow>
          <SettingRow
            label={t('settings.appearance.reduceMotion')}
            desc={t('settings.appearance.reduceMotionDesc')}
            last
          >
            <Switch.Root
              checked={reduceMotion}
              onCheckedChange={(event) => setReduceMotion(event.checked)}
              colorPalette="blue"
              size="sm"
            >
              <Switch.HiddenInput />
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch.Root>
          </SettingRow>
        </Box>

        <Box
          bg="bg.muted"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="12px"
          px="13px"
          pb="6px"
        >
          <Text
            fontSize="10px"
            fontWeight={700}
            letterSpacing="0.08em"
            textTransform="uppercase"
            color="fg.subtle"
            pt="8px"
            pb="4px"
          >
            {t('settings.appearance.terminalPreview')}
          </Text>
          <Box
            borderRadius="9px"
            my="4px"
            mb="8px"
            px="11px"
            py="9px"
            bg="bg.surface"
            border="1px solid"
            borderColor="border.subtle"
            fontFamily="monospace"
            fontSize="10.5px"
            lineHeight="1.65"
            whiteSpace="pre"
            overflow="hidden"
          >
            <Box as="span" color="success.fg">
              deploy@prod-web-01
            </Box>
            :
            <Box as="span" color="purple.fg">
              ~
            </Box>
            $ kubectl get pods{'\n'}
            <Box as="span" color="fg.subtle">
              api-7c9d8f6b5-x2k4l
            </Box>
            {'  '}
            <Box as="span" color="success.fg">
              Running
            </Box>
            {'\n'}
            <Box as="span" color="fg.subtle">
              worker-5f8b7c9d4-q9w2p
            </Box>
            {'  '}
            <Box as="span" color="success.fg">
              Running
            </Box>
            {'\n'}
            <Box as="span" color="info.fg">
              deploy@prod-web-01
            </Box>
            :
            <Box as="span" color="purple.fg">
              ~
            </Box>
            ${' '}
            <Box as="span" color="brand.500">
              ▊
            </Box>
          </Box>
          <SettingRow
            label={t('settings.appearance.syncTerminalSkin')}
            desc={t('settings.appearance.syncTerminalSkinDesc')}
          >
            <Switch.Root
              checked={syncTerminalSkin}
              onCheckedChange={(event) => setSyncTerminalSkin(event.checked)}
              colorPalette="blue"
              size="sm"
            >
              <Switch.HiddenInput />
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch.Root>
          </SettingRow>
          <SettingRow
            label={t('settings.appearance.fontSize')}
            desc={`${terminalThemeName} · ${fontPreferences.size}px · ${fontPreferences.family}`}
            last
          >
            <Button size="xs" variant="outline" onClick={() => onOpenTab('terminal')}>
              {t('settings.appearance.configure')}
            </Button>
          </SettingRow>
        </Box>
      </Box>
    </Stack>
  );
};

const settingsSelectStyle: React.CSSProperties = {
  width: '100%',
  height: '32px',
  backgroundColor: 'transparent',
  border: '1px solid',
  borderColor: 'var(--chakra-colors-border-subtle)',
  borderRadius: '6px',
  padding: '0 8px',
  fontSize: '13px',
  color: 'inherit',
};

const TerminalSettings: React.FC = () => {
  const { t } = useTranslation();
  const themes = useTerminalAppearanceStore((state) => state.themes);
  const isLoadingThemes = useTerminalAppearanceStore((state) => state.isLoadingThemes);
  const selectedThemeId = useTerminalAppearanceStore((state) => state.selectedThemeId);
  const fetchThemes = useTerminalAppearanceStore((state) => state.fetchThemes);
  const selectTheme = useTerminalAppearanceStore((state) => state.selectTheme);
  const fontPreferences = useTerminalAppearanceStore((state) => state.fontPreferences);
  const updateFontPreferences = useTerminalAppearanceStore((state) => state.updateFontPreferences);
  const [scrollback, setScrollback] = useState(
    () => localStorage.getItem('terminal-scrollback') || '10000',
  );
  const [localShellOptions, setLocalShellOptions] = useState<LocalShellOption[]>([]);
  const [localShell, setLocalShell] = useState(() => loadLocalShellProfile());

  useEffect(() => {
    void fetchThemes();
  }, [fetchThemes]);

  useEffect(() => {
    void invoke<LocalShellOption[]>('local_shell_options')
      .then((options) => setLocalShellOptions(Array.isArray(options) ? options : []))
      .catch(() => {});
  }, []);

  const localShellLabel = (option: LocalShellOption) => {
    switch (option.kind) {
      case 'auto':
        return t('settings.terminal.localShellAuto');
      case 'pwsh':
        return t('settings.terminal.localShellPwsh');
      case 'powershell':
        return t('settings.terminal.localShellPowershell');
      case 'cmd':
        return t('settings.terminal.localShellCmd');
      case 'git-bash':
        return 'Git Bash';
      case 'wsl':
        return `WSL · ${option.id.replace(/^wsl:/, '')}`;
      default:
        return option.id;
    }
  };

  const saveScrollback = (val: string) => {
    setScrollback(val);
    localStorage.setItem('terminal-scrollback', val);
  };

  return (
    <Stack gap={4}>
      <Text fontSize="14px" fontWeight="bold" color="fg">
        {t('terminal.heading')}
      </Text>
      <Box>
        <Text fontSize="13px" color="fg" mb={1}>
          {t('terminal.theme.label')}
        </Text>
        <select
          aria-label={t('settings.terminal.colorThemeAria')}
          value={selectedThemeId ?? ''}
          onChange={(event) => selectTheme(event.target.value || null)}
          style={settingsSelectStyle}
          disabled={isLoadingThemes && themes.length === 0}
        >
          <option value="" style={{ background: 'var(--chakra-colors-bg-panel)' }}>
            {t('terminal.theme.matchApp')}
          </option>
          {themes.map((theme) => (
            <option
              key={theme.id}
              value={theme.id}
              style={{ background: 'var(--chakra-colors-bg-panel)' }}
            >
              {theme.name}
            </option>
          ))}
        </select>
      </Box>
      <HStack gap={4} align="flex-end">
        <Box>
          <Text fontSize="13px" color="fg" mb={1}>
            {t('terminal.fontSize')}
          </Text>
          <HStack gap={2}>
            <Input
              size="sm"
              w="80px"
              type="number"
              min={8}
              max={32}
              value={fontPreferences.size}
              onChange={(event) => updateFontPreferences({ size: Number(event.target.value) })}
              variant="subtle"
            />
            <Text fontSize="12px" color="fg.muted">
              px
            </Text>
          </HStack>
        </Box>
        <Box>
          <Text fontSize="13px" color="fg" mb={1}>
            {t('terminal.lineHeight')}
          </Text>
          <Input
            size="sm"
            w="80px"
            type="number"
            min={1}
            max={2}
            step={0.1}
            value={fontPreferences.lineHeight}
            onChange={(event) => updateFontPreferences({ lineHeight: Number(event.target.value) })}
            variant="subtle"
          />
        </Box>
        <Box w="120px">
          <Text fontSize="13px" color="fg" mb={1}>
            {t('terminal.weight')}
          </Text>
          <select
            aria-label={t('settings.terminal.fontWeightAria')}
            value={fontPreferences.weight}
            onChange={(event) =>
              updateFontPreferences({
                weight: event.target.value === 'bold' ? 'bold' : 'normal',
              })
            }
            style={settingsSelectStyle}
          >
            <option value="normal" style={{ background: 'var(--chakra-colors-bg-panel)' }}>
              {t('terminal.weight.normal')}
            </option>
            <option value="bold" style={{ background: 'var(--chakra-colors-bg-panel)' }}>
              {t('terminal.weight.bold')}
            </option>
          </select>
        </Box>
      </HStack>
      <Box>
        <Text fontSize="13px" color="fg" mb={1}>
          {t('terminal.fontFamily')}
        </Text>
        <Input
          size="sm"
          value={fontPreferences.family}
          onChange={(event) => updateFontPreferences({ family: event.target.value })}
          variant="subtle"
          placeholder={t('settings.terminal.fontFamilyPlaceholder')}
        />
      </Box>
      <Box>
        <Text fontSize="13px" color="fg" mb={1}>
          {t('terminal.scrollback')}
        </Text>
        <HStack gap={2}>
          <Input
            size="sm"
            w="80px"
            type="number"
            min={1000}
            max={200000}
            step={1000}
            value={scrollback}
            onChange={(e) => saveScrollback(e.target.value)}
            variant="subtle"
          />
          <Text fontSize="12px" color="fg.muted">
            {t('settings.terminal.lines')}
          </Text>
        </HStack>
      </Box>
      <Box>
        <Text fontSize="13px" color="fg" mb={1}>
          {t('settings.terminal.localShell')}
        </Text>
        <select
          aria-label={t('settings.terminal.localShell')}
          value={localShell}
          onChange={(event) => {
            setLocalShell(event.target.value);
            saveLocalShellProfile(event.target.value);
          }}
          style={settingsSelectStyle}
        >
          {localShellOptions.map((option) => (
            <option
              key={option.id}
              value={option.id}
              style={{ background: 'var(--chakra-colors-bg-panel)' }}
            >
              {localShellLabel(option)}
            </option>
          ))}
        </select>
        <Text fontSize="11px" color="fg.muted" mt={1}>
          {t('settings.terminal.localShellHint')}
        </Text>
      </Box>
      <Text fontSize="11px" color="fg.muted" fontStyle="italic">
        {t('terminal.applyNote')}
      </Text>
    </Stack>
  );
};

// ── SSH Settings ─────────────────────────────────────────────
const SshSettings: React.FC = () => {
  const { t } = useTranslation();
  const [defaultPort, setDefaultPort] = useState(
    () => localStorage.getItem('ssh-default-port') || '22',
  );
  const [timeout, setTimeout_] = useState(() => localStorage.getItem('ssh-timeout') || '15');
  const [healthInterval, setHealthInterval] = useState(
    () => localStorage.getItem('health-interval') || '5',
  );
  const [idleTimeout, setIdleTimeout] = useState(
    () => localStorage.getItem('ssh-idle-timeout') || '0',
  );
  const [reconnect, setReconnect] = useState<ReconnectSettings>(loadReconnectSettings);
  const [autoLockMinutes, setAutoLockMinutes] = useState(loadAutoLockMinutes);
  const isVaultUnlocked = useCredentialStore((state) => state.isUnlocked);
  const lockVault = useCredentialStore((state) => state.lock);
  const transferConcurrency = useSftpStore((state) => state.transferConcurrency);
  const setTransferConcurrency = useSftpStore((state) => state.setTransferConcurrency);
  const setBandwidthLimit = useSftpStore((state) => state.setBandwidthLimit);
  const [bandwidthDraft, setBandwidthDraft] = useState(() => String(loadBandwidthLimitKbps()));

  const saveDefaultPort = (val: string) => {
    setDefaultPort(val);
    localStorage.setItem('ssh-default-port', val);
  };

  const saveTimeout = (val: string) => {
    setTimeout_(val);
    localStorage.setItem('ssh-timeout', val);
  };

  const saveHealthInterval = (val: string) => {
    setHealthInterval(val);
    localStorage.setItem('health-interval', val);
    void invoke('set_health_interval', { seconds: Number(val) });
  };

  const saveIdleTimeout = (val: string) => {
    setIdleTimeout(val);
    localStorage.setItem('ssh-idle-timeout', val);
    void invoke('ssh_set_idle_timeout', { seconds: Number(val) * 60 });
  };

  const updateReconnect = (next: ReconnectSettings) => {
    setReconnect(next);
    saveReconnectSettings(next);
  };

  const updateAutoLock = (value: string) => {
    setAutoLockMinutes(saveAutoLockMinutes(Number(value)));
  };

  const commitBandwidth = () => {
    const value = Number(bandwidthDraft);
    if (bandwidthDraft.trim() === '' || !Number.isFinite(value)) {
      setBandwidthDraft(String(loadBandwidthLimitKbps()));
      return;
    }
    void setBandwidthLimit(value).then((applied) => setBandwidthDraft(String(applied)));
  };

  return (
    <Stack gap={4}>
      <Text fontSize="14px" fontWeight="bold" color="fg">
        {t('ssh.defaults')}
      </Text>
      <Box>
        <Text fontSize="13px" color="fg" mb={1}>
          {t('ssh.healthInterval')}
        </Text>
        <select value={healthInterval} onChange={(e) => saveHealthInterval(e.target.value)}>
          <option value="0">{t('ssh.health.off')}</option>
          <option value="2">{t('ssh.health.2')}</option>
          <option value="5">{t('ssh.health.5')}</option>
          <option value="15">{t('ssh.health.15')}</option>
          <option value="60">{t('ssh.health.60')}</option>
        </select>
      </Box>
      <Box>
        <Text fontSize="13px" color="fg" mb={1}>
          {t('ssh.idleClose')}
        </Text>
        <select
          value={idleTimeout}
          onChange={(e) => saveIdleTimeout(e.target.value)}
          aria-label={t('ssh.idleClose')}
        >
          <option value="0">{t('ssh.idleClose.off')}</option>
          <option value="15">{t('ssh.idleClose.minutes', { minutes: 15 })}</option>
          <option value="30">{t('ssh.idleClose.minutes', { minutes: 30 })}</option>
          <option value="60">{t('ssh.idleClose.minutes', { minutes: 60 })}</option>
        </select>
        <Text fontSize="11px" color="fg.muted" mt={1}>
          {t('ssh.idleCloseHelper')}
        </Text>
      </Box>
      <Box>
        <Text fontSize="13px" color="fg" mb={1}>
          {t('ssh.defaultPort')}
        </Text>
        <Input
          size="sm"
          w="100px"
          type="number"
          min={1}
          max={65535}
          value={defaultPort}
          onChange={(e) => saveDefaultPort(e.target.value)}
          variant="subtle"
        />
      </Box>
      <Box>
        <Text fontSize="13px" color="fg" mb={1}>
          {t('ssh.connectionTimeout')}
        </Text>
        <HStack gap={2}>
          <Input
            size="sm"
            w="80px"
            type="number"
            min={5}
            max={120}
            value={timeout}
            onChange={(e) => saveTimeout(e.target.value)}
            variant="subtle"
          />
          <Text fontSize="12px" color="fg.muted">
            {t('ssh.seconds')}
          </Text>
        </HStack>
      </Box>
      <Box borderTop="1px solid" borderColor="border.subtle" pt={3}>
        <HStack gap={2}>
          <input
            type="checkbox"
            id="auto-reconnect"
            checked={reconnect.enabled}
            onChange={(event) => updateReconnect({ ...reconnect, enabled: event.target.checked })}
          />
          <label htmlFor="auto-reconnect" style={{ fontSize: '13px', cursor: 'pointer' }}>
            {t('ssh.autoReconnect')}
          </label>
        </HStack>
        <Text fontSize="11px" color="fg.muted" mt={1}>
          {t('ssh.autoReconnectHelper')}
        </Text>
        <HStack gap={2} mt={2} align="center">
          <Text fontSize="12px" color="fg.muted">
            {t('ssh.autoReconnectMax')}
          </Text>
          <Input
            size="sm"
            w="80px"
            type="number"
            min={5}
            max={300}
            value={reconnect.maxDelaySecs}
            disabled={!reconnect.enabled}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (Number.isInteger(value) && value >= 1 && value <= 300) {
                updateReconnect({ ...reconnect, maxDelaySecs: value });
              }
            }}
            variant="subtle"
          />
          <Text fontSize="12px" color="fg.muted">
            {t('ssh.seconds')}
          </Text>
        </HStack>
        <Text fontSize="11px" color="fg.muted" mt={1}>
          {t('ssh.autoReconnectMaxHelper')}
        </Text>
      </Box>
      <Box borderTop="1px solid" borderColor="border.subtle" pt={3}>
        <Text fontSize="13px" color="fg" mb={1}>
          {t('ssh.transferConcurrency')}
        </Text>
        <select
          aria-label={t('ssh.transferConcurrency')}
          value={transferConcurrency}
          onChange={(event) => void setTransferConcurrency(Number(event.target.value))}
        >
          {[1, 2, 3, 4].map((limit) => (
            <option key={limit} value={limit}>
              {t('ssh.transferConcurrencyValue', { count: limit })}
            </option>
          ))}
        </select>
        <Text fontSize="11px" color="fg.muted" mt={1}>
          {t('ssh.transferConcurrencyHelper')}
        </Text>
      </Box>
      <Box borderTop="1px solid" borderColor="border.subtle" pt={3}>
        <Text fontSize="13px" color="fg" mb={1}>
          {t('ssh.bandwidthLimit')}
        </Text>
        <Input
          size="sm"
          w="120px"
          type="number"
          min={0}
          max={102400}
          value={bandwidthDraft}
          onChange={(event) => setBandwidthDraft(event.target.value)}
          onBlur={commitBandwidth}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitBandwidth();
          }}
          aria-label={t('ssh.bandwidthLimit')}
          variant="subtle"
        />
        <Text fontSize="11px" color="fg.muted" mt={1}>
          {t('ssh.bandwidthLimitHelper')}
        </Text>
      </Box>
      <Box borderTop="1px solid" borderColor="border.subtle" pt={3}>
        <Text fontSize="14px" fontWeight="bold" color="fg" mb={1}>
          {t('ssh.vault.heading')}
        </Text>
        <Text fontSize="11px" color="fg.muted" mb={2}>
          {t('ssh.vault.helper')}
        </Text>
        <Box>
          <Text fontSize="13px" color="fg" mb={1}>
            {t('ssh.vault.autoLock')}
          </Text>
          <select
            aria-label={t('ssh.vault.autoLock')}
            value={autoLockMinutes}
            onChange={(event) => updateAutoLock(event.target.value)}
          >
            {AUTO_LOCK_OPTIONS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes === 0 ? t('ssh.vault.never') : t('ssh.vault.minutes', { minutes })}
              </option>
            ))}
          </select>
        </Box>
        <HStack gap={3} mt={3} align="center">
          <Text fontSize="12px" color={isVaultUnlocked ? 'green.fg' : 'fg.muted'}>
            {isVaultUnlocked ? t('ssh.vault.unlocked') : t('ssh.vault.locked')}
          </Text>
          <Button size="xs" variant="subtle" onClick={() => void lockVault()}>
            {t('ssh.vault.lockNow')}
          </Button>
        </HStack>
      </Box>
      <TrustedHostsSettings />
      <SessionLogsSettings />
    </Stack>
  );
};

const formatFirstSeen = (seconds: number): string => {
  if (!seconds) return '—';
  return new Date(seconds * 1000).toLocaleDateString(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
};

const TrustedHostsSettings: React.FC = () => {
  const { t } = useTranslation();
  const [hosts, setHosts] = useState<KnownHost[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    void invoke<KnownHost[]>('known_hosts_list')
      .then((entries) => {
        if (!disposed) setHosts(entries);
      })
      .catch((loadError) => {
        if (!disposed) setError(String(loadError));
      })
      .finally(() => {
        if (!disposed) setIsLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, []);

  const exportHosts = async () => {
    const path = await save({
      defaultPath: 'mobaxtauri-known-hosts.json',
      filters: [{ name: t('ssh.trustedHosts.importFilter'), extensions: ['json'] }],
    });
    if (!path) return;
    try {
      const count = await invoke<number>('known_hosts_export', { path });
      setNotice(t('ssh.trustedHosts.exported', { count }));
      setError(null);
    } catch (exportError) {
      setError(String(exportError));
    }
  };

  const importHosts = async () => {
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: t('ssh.trustedHosts.importFilter'), extensions: ['json'] }],
    });
    if (!path || Array.isArray(path)) return;
    const confirmed = await ask(t('ssh.trustedHosts.importConfirm'), {
      title: t('ssh.trustedHosts.importTitle'),
      kind: 'warning',
      okLabel: t('ssh.trustedHosts.import'),
      cancelLabel: t('common.cancel'),
    });
    if (!confirmed) return;
    try {
      const count = await invoke<number>('known_hosts_import', { path });
      const entries = await invoke<KnownHost[]>('known_hosts_list');
      setHosts(entries);
      setNotice(t('ssh.trustedHosts.imported', { count }));
      setError(null);
    } catch (importError) {
      setError(String(importError));
    }
  };

  const remove = async (host: KnownHost) => {
    const confirmed = await ask(
      t('ssh.trustedHosts.removeConfirm', { host: host.host, port: host.port }),
      {
        title: t('ssh.trustedHosts.removeTitle'),
        kind: 'warning',
        okLabel: t('ssh.trustedHosts.remove'),
        cancelLabel: t('common.cancel'),
      },
    );
    if (!confirmed) return;
    try {
      await invoke('known_hosts_remove', { host: host.host, port: host.port });
      setHosts((entries) =>
        entries.filter((entry) => !(entry.host === host.host && entry.port === host.port)),
      );
    } catch (removeError) {
      setError(String(removeError));
    }
  };

  return (
    <Box borderTop="1px solid" borderColor="border.subtle" pt={3}>
      <HStack gap={2} mb={1} justify="space-between">
        <HStack gap={2}>
          <Icon as={LuShieldCheck} boxSize="14px" color="green.fg" />
          <Text fontSize="14px" fontWeight="bold" color="fg">
            {t('ssh.trustedHosts.heading')}
          </Text>
        </HStack>
        <HStack gap={1}>
          <Button size="xs" variant="subtle" onClick={() => void exportHosts()}>
            {t('ssh.trustedHosts.export')}
          </Button>
          <Button size="xs" variant="subtle" onClick={() => void importHosts()}>
            {t('ssh.trustedHosts.import')}
          </Button>
        </HStack>
      </HStack>
      <Text fontSize="11px" color="fg.muted" mb={2}>
        {t('ssh.trustedHosts.helper')}
      </Text>
      {notice && (
        <Text fontSize="11px" color="green.fg" mb={2} role="status">
          {notice}
        </Text>
      )}

      {isLoading ? (
        <Text fontSize="11px" color="fg.muted">
          {t('ssh.trustedHosts.loading')}
        </Text>
      ) : error ? (
        <Text fontSize="11px" color="red.fg" role="alert">
          {t('ssh.trustedHosts.loadFailed')}: {error}
        </Text>
      ) : hosts.length === 0 ? (
        <Text fontSize="11px" color="fg.muted">
          {t('ssh.trustedHosts.empty')}
        </Text>
      ) : (
        <VStack align="stretch" gap={1}>
          {hosts.map((host) => (
            <HStack
              key={`${host.host}-${host.port}-${host.keyType}`}
              p={2}
              borderRadius="md"
              bg="bg.muted"
              gap={2}
              align="flex-start"
            >
              <Box flex={1} minW={0}>
                <Text fontSize="12px" fontWeight="500" color="fg">
                  {host.host}:{host.port}
                </Text>
                <Text fontSize="10px" color="fg.muted" fontFamily="monospace" wordBreak="break-all">
                  {host.keyType} · {host.fingerprint}
                </Text>
                <Text fontSize="10px" color="fg.subtle">
                  {t('ssh.trustedHosts.firstSeen')}: {formatFirstSeen(host.firstSeen)}
                </Text>
              </Box>
              <Button
                size="xs"
                variant="ghost"
                colorPalette="red"
                aria-label={t('ssh.trustedHosts.removeHost', { host: host.host })}
                onClick={() => void remove(host)}
              >
                <LuTrash2 />
              </Button>
            </HStack>
          ))}
        </VStack>
      )}
    </Box>
  );
};

const SessionLogsSettings: React.FC = () => {
  const { t } = useTranslation();
  const [logs, setLogs] = useState<SessionLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void invoke<SessionLogEntry[]>('session_logs_list')
      .then((entries) => setLogs(entries))
      .catch((loadError) => setError(String(loadError)))
      .finally(() => setIsLoading(false));
  }, []);

  const openFolder = async () => {
    try {
      await invoke('session_logs_open_folder');
      setError(null);
    } catch (openError) {
      setError(String(openError));
    }
  };

  const clear = async () => {
    const confirmed = await ask(t('ssh.sessionLogs.clearConfirm', { count: logs.length }), {
      title: t('ssh.sessionLogs.clearTitle'),
      kind: 'warning',
      okLabel: t('ssh.sessionLogs.clear'),
      cancelLabel: t('common.cancel'),
    });
    if (!confirmed) return;
    try {
      const removed = await invoke<number>('session_logs_clear');
      setLogs([]);
      setNotice(t('ssh.sessionLogs.cleared', { count: removed }));
      setError(null);
    } catch (clearError) {
      setError(String(clearError));
    }
  };

  const totalBytes = logs.reduce((total, entry) => total + entry.size, 0);

  return (
    <Box borderTop="1px solid" borderColor="border.subtle" pt={3}>
      <HStack gap={2} mb={1} justify="space-between">
        <Text fontSize="14px" fontWeight="bold" color="fg">
          {t('ssh.sessionLogs.heading')}
        </Text>
        <HStack gap={1}>
          <Button size="xs" variant="subtle" onClick={() => void openFolder()}>
            {t('ssh.sessionLogs.openFolder')}
          </Button>
          <Button
            size="xs"
            variant="subtle"
            colorPalette="red"
            disabled={logs.length === 0}
            onClick={() => void clear()}
          >
            {t('ssh.sessionLogs.clear')}
          </Button>
        </HStack>
      </HStack>
      <Text fontSize="11px" color="fg.muted" mb={2}>
        {t('ssh.sessionLogs.helper')}
      </Text>
      {notice && (
        <Text fontSize="11px" color="green.fg" mb={2} role="status">
          {notice}
        </Text>
      )}
      {error && (
        <Text fontSize="11px" color="red.fg" role="alert">
          {t('ssh.sessionLogs.loadFailed')}: {error}
        </Text>
      )}
      <Text fontSize="11px" color="fg.muted">
        {isLoading
          ? t('ssh.sessionLogs.loading')
          : logs.length === 0
            ? t('ssh.sessionLogs.empty')
            : t('ssh.sessionLogs.summary', {
                count: logs.length,
                size: formatFileSize(totalBytes),
              })}
      </Text>
    </Box>
  );
};

// ── About Section ────────────────────────────────────────────
const StartupSettings: React.FC = () => {
  const { t } = useTranslation();
  const [restoreWorkspace, setRestoreWorkspace] = useState(
    () => typeof localStorage !== 'undefined' && localStorage.getItem('restore-workspace') === '1',
  );

  const toggleRestoreWorkspace = (enabled: boolean) => {
    localStorage.setItem('restore-workspace', enabled ? '1' : '0');
    setRestoreWorkspace(enabled);
  };

  return (
    <VStack align="stretch" gap={4}>
      <Flex justify="space-between" align="center" gap={3}>
        <Box>
          <Text fontSize="13px" fontWeight="500">
            {t('settings.startup.restoreWorkspace')}
          </Text>
          <Text fontSize="11px" color="fg.muted">
            {t('settings.startup.restoreWorkspaceHint')}
          </Text>
        </Box>
        <Switch.Root
          checked={restoreWorkspace}
          onCheckedChange={(event) => toggleRestoreWorkspace(event.checked)}
          colorPalette="blue"
        >
          <Switch.HiddenInput />
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
        </Switch.Root>
      </Flex>
    </VStack>
  );
};

const AboutSettings: React.FC = () => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const openLogs = async () => {
    try {
      await invoke('open_logs_folder');
    } catch (error) {
      setNotice(String(error));
    }
  };

  const clearWebviewData = async () => {
    const confirmed = await ask(t('settings.about.clearDataConfirm'), {
      title: t('settings.about.clearData'),
      kind: 'warning',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await invoke('webview_clear_data');
      setNotice(t('settings.about.clearDataDone'));
    } catch (error) {
      setNotice(String(error));
    } finally {
      setBusy(false);
    }
  };

  const exportDiagnostics = async () => {
    setBusy(true);
    try {
      const path = await invoke<string>('diagnostics_export_report');
      setNotice(t('settings.about.exportDiagnosticsDone', { path }));
    } catch (error) {
      setNotice(String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap={4} align="center" justify="center" flex={1} h="full">
      <Text fontSize="24px" fontWeight="bold" bgGradient="to-r" bgClip="text" color="blue.400">
        MobaXTauri
      </Text>
      <Text fontSize="13px" color="fg.muted">
        v0.20.0
      </Text>
      <Text fontSize="12px" color="fg.muted" textAlign="center" maxW="250px">
        {t('settings.about.description')}
      </Text>
      <HStack gap={2} mt={2}>
        <Button size="xs" variant="outline" onClick={openLogs}>
          {t('settings.about.openLogs')}
        </Button>
        <Button size="xs" variant="outline" loading={busy} onClick={exportDiagnostics}>
          {t('settings.about.exportDiagnostics')}
        </Button>
        <Button
          size="xs"
          variant="outline"
          colorPalette="orange"
          loading={busy}
          onClick={clearWebviewData}
        >
          {t('settings.about.clearData')}
        </Button>
      </HStack>
      {notice && (
        <Text fontSize="11px" color="fg.muted" textAlign="center" maxW="280px">
          {notice}
        </Text>
      )}
      <Text fontSize="11px" color="fg.muted" mt={2}>
        {t('settings.about.madeWith')}
      </Text>
    </Stack>
  );
};

export default SettingsModal;
