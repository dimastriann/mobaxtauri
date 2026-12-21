import React, { useEffect, useState } from 'react';
import { Box, Flex, HStack, Text } from '@chakra-ui/react';
import { invoke } from '@tauri-apps/api/core';
import { useSessionStore } from '../store/useSessionStore';
import { useTranslation } from '../store/useLocaleStore';
import type { RuntimeInfo } from '../types/runtime';

interface StatusBarProps {
  paneCount: number;
  viewName: string;
}

const statusDot = (status: string): string => {
  switch (status) {
    case 'connected':
      return 'green.fg';
    case 'connecting':
      return 'orange.fg';
    case 'error':
      return 'red.fg';
    default:
      return 'fg.subtle';
  }
};

/** Slim bottom strip: active session, view, runtime versions, and health. */
const StatusBar: React.FC<StatusBarProps> = ({ paneCount, viewName }) => {
  const { t } = useTranslation();
  const activeSession = useSessionStore(
    (state) => state.sessions.find((entry) => entry.id === state.activeSessionId) ?? null,
  );
  const sessions = useSessionStore((state) => state.sessions);
  const [runtime, setRuntime] = useState<RuntimeInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    void invoke<RuntimeInfo>('runtime_info')
      .then((info) => {
        if (!cancelled) setRuntime(info);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const connectedSessions = sessions.filter(
    (session) => session.type === 'ssh' && session.status === 'connected',
  ).length;
  const health = activeSession?.health;
  const target =
    activeSession?.type === 'ssh'
      ? `${activeSession.user ?? ''}@${activeSession.host ?? ''}:${activeSession.port || 22}`
      : activeSession
        ? t('terminal.localTerminal')
        : '';

  return (
    <Flex
      h="26px"
      minH="26px"
      px={3}
      align="center"
      gap={4}
      bg="bg.surface"
      borderTop="1px solid"
      borderColor="border.subtle"
      fontSize="10px"
      color="fg.subtle"
      flexShrink={0}
      userSelect="none"
      overflow="hidden"
    >
      {activeSession ? (
        <HStack gap={1.5} minW={0} flexShrink={1}>
          <Box
            w="6px"
            h="6px"
            borderRadius="full"
            bg={statusDot(activeSession.status)}
            flexShrink={0}
          />
          <Text color="fg.muted" fontWeight={600} truncate maxW="220px">
            {activeSession.name}
          </Text>
          {target && (
            <Text truncate maxW="260px" display={{ base: 'none', md: 'block' }}>
              · {target}
            </Text>
          )}
        </HStack>
      ) : (
        <Text>{t('statusbar.noActive')}</Text>
      )}
      <Text display={{ base: 'none', lg: 'block' }}>
        {paneCount > 1 ? t('statusbar.panes', { count: paneCount }) : viewName}
      </Text>
      <HStack gap={4} ml="auto" flexShrink={0}>
        {runtime && (
          <Text display={{ base: 'none', xl: 'block' }}>
            {t('statusbar.webview', { version: runtime.webviewVersion })}
          </Text>
        )}
        {health && (
          <HStack gap={1.5}>
            <Box
              w="6px"
              h="6px"
              borderRadius="full"
              bg={health.cpu >= 85 || health.ram >= 85 ? 'orange.fg' : 'green.fg'}
            />
            <Text>
              {t('statusbar.health', {
                cpu: Math.round(health.cpu),
                ram: Math.round(health.ram),
              })}
            </Text>
          </HStack>
        )}
        <Text color="fg.muted">
          {connectedSessions === 1
            ? t('statusbar.session', { count: connectedSessions })
            : t('statusbar.sessions', { count: connectedSessions })}
        </Text>
      </HStack>
    </Flex>
  );
};

export default StatusBar;
