import React from 'react';
import { Box, HStack, Icon, Input, IconButton } from '@chakra-ui/react';
import { Tooltip } from './ui/tooltip';
import { LuLayers, LuMonitor } from 'react-icons/lu';
import { ColorModeButton } from './ui/color-mode';
import { ask } from '@tauri-apps/plugin-dialog';
import { useSessionStore } from '../store/useSessionStore';
import { useTranslation } from '../store/useLocaleStore';
import { BrandMark, BrandWordmark } from './Brand';
import LocalTerminalMenu from './LocalTerminalMenu';
import type { LocalShellOption } from '../utils/localShell';

interface TitleBarProps {
  quickConnectRef: React.RefObject<HTMLInputElement | null>;
  quickConnectStr: string;
  setQuickConnectStr: (val: string) => void;
  onQuickConnect: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onContextMenu: (e: React.MouseEvent) => void;
  suggestions?: string[];
  onOpenLocalProfile: (profile: LocalShellOption) => void;
  onCustomLocalShell: () => void;
  onNewSession: () => void;
  onOpenWorkspaces: () => void;
}

const TitleBar: React.FC<TitleBarProps> = ({
  quickConnectRef,
  quickConnectStr,
  setQuickConnectStr,
  onQuickConnect,
  onContextMenu,
  suggestions = [],
  onOpenLocalProfile,
  onCustomLocalShell,
  onNewSession,
  onOpenWorkspaces,
}) => {
  const { t } = useTranslation();
  return (
    <Box
      h="46px"
      minH="46px"
      bg="bg.surface"
      borderBottom="1px solid"
      borderColor="border.subtle"
      px={4}
      display="flex"
      alignItems="center"
      justifyContent="space-between"
    >
      <HStack gap={2.5}>
        <BrandMark size={26} />
        <BrandWordmark fontSize="14px" />
        <Box
          as="span"
          fontSize="10px"
          fontWeight={600}
          color="fg.muted"
          bg="bg.muted"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="999px"
          px="7px"
          py="1px"
          lineHeight="1.5"
        >
          v{__APP_VERSION__}
        </Box>
      </HStack>

      <HStack gap={3}>
        <LocalTerminalMenu
          onOpenProfile={onOpenLocalProfile}
          onCustomShell={onCustomLocalShell}
          onNewSession={onNewSession}
        />
        <Tooltip content={t('title.workspaces')} showArrow>
          <IconButton
            aria-label={t('title.workspaces')}
            size="xs"
            variant="ghost"
            color="fg.muted"
            onClick={onOpenWorkspaces}
          >
            <Icon as={LuLayers} />
          </IconButton>
        </Tooltip>
        <Input
          ref={quickConnectRef}
          size="xs"
          placeholder={t('title.quickConnect')}
          w="200px"
          value={quickConnectStr}
          onChange={(e) => setQuickConnectStr(e.target.value)}
          onKeyDown={onQuickConnect}
          onContextMenu={onContextMenu}
          list="quick-connect-suggestions"
          aria-label={t('title.quickConnect')}
        />
        <datalist id="quick-connect-suggestions">
          {suggestions.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>

        <HStack gap={1} pr={2} borderRight="1px solid" borderColor="border.subtle">
          <Tooltip content={t('title.shutdown')} showArrow>
            <IconButton
              aria-label={t('title.shutdownAria')}
              size="xs"
              variant="ghost"
              color="red.fg"
              _hover={{ bg: 'red.subtle' }}
              onClick={async () => {
                const confirmed = await ask(t('title.shutdownConfirm'), {
                  title: 'MobaXTauri',
                  kind: 'warning',
                });
                if (confirmed) {
                  useSessionStore.getState().shutdownAll();
                }
              }}
            >
              <Icon as={LuMonitor} />
            </IconButton>
          </Tooltip>

          <Tooltip content={t('title.toggleTheme')} showArrow>
            <ColorModeButton
              size="xs"
              zIndex={20}
              position="relative"
              _hover={{ bg: 'bg.emphasized' }}
            />
          </Tooltip>
        </HStack>
      </HStack>
    </Box>
  );
};

export default TitleBar;
