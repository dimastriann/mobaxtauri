import React, { useState } from 'react';
import { Box, Button, Flex, Icon, Input, Text } from '@chakra-ui/react';
import {
  LuArrowLeft,
  LuClock,
  LuCode,
  LuFolder,
  LuLayoutGrid,
  LuServer,
  LuStar,
  LuTerminal,
  LuZap,
} from 'react-icons/lu';
import { Session, sessionConfigId, useSessionStore } from '../store/useSessionStore';
import OSIcon from './OSIcon';
import { useTranslation } from '../store/useLocaleStore';

interface SessionRowProps {
  session: Session;
  isConnected: boolean;
  onConnect: (session: Session) => void;
}

const SessionRow: React.FC<SessionRowProps> = ({ session, isConnected, onConnect }) => {
  const { t } = useTranslation();
  const updateSession = useSessionStore((state) => state.updateSession);
  const health = session.health;
  const lastActive = session.lastActivity ?? session.health?.timestamp ?? null;
  const tagStyle =
    session.tag === 'prod'
      ? { color: 'danger.fg', bg: 'danger.subtle' }
      : session.tag === 'staging'
        ? { color: 'warn.fg', bg: 'warn.subtle' }
        : session.tag === 'dev'
          ? { color: 'success.fg', bg: 'success.subtle' }
          : null;

  return (
    <Flex
      align="center"
      gap="10px"
      px="10px"
      py="8px"
      borderRadius="10px"
      bg="bg.muted"
      border="1px solid"
      borderColor={isConnected ? 'brand.500' : 'border.subtle'}
      cursor="pointer"
      transition="border-color 0.15s ease"
      _hover={{ borderColor: 'brand.500' }}
      onClick={() => onConnect(session)}
    >
      <Flex
        w="30px"
        h="30px"
        borderRadius="8px"
        align="center"
        justify="center"
        flexShrink={0}
        bg={isConnected ? 'brand.subtle' : 'bg.emphasized'}
        color={isConnected ? 'brand.500' : 'fg.muted'}
        fontFamily="monospace"
        fontSize="9px"
        fontWeight={700}
      >
        <OSIcon os={session.type === 'ssh' ? session.os : 'local'} boxSize={4} />
      </Flex>
      <Box minW={0} flex={1}>
        <Flex align="center" gap="6px" minW={0}>
          <Text fontSize="12.5px" fontWeight={600} color="fg" truncate>
            {session.name}
          </Text>
          {session.tag && tagStyle && (
            <Box
              px="5px"
              py="1px"
              borderRadius="full"
              fontSize="8.5px"
              fontWeight={700}
              letterSpacing="0.05em"
              textTransform="uppercase"
              color={tagStyle.color}
              bg={tagStyle.bg}
              flexShrink={0}
            >
              {session.tag}
            </Box>
          )}
        </Flex>
        <Text fontSize="10.5px" color="fg.subtle" fontFamily="monospace" truncate>
          {session.type === 'ssh'
            ? `${session.user ?? ''}@${session.host ?? ''}:${session.port || 22}`
            : t('terminal.localTerminal')}
        </Text>
        {session.notes?.trim() && (
          <Text fontSize="10px" color="fg.muted" truncate title={session.notes}>
            {session.notes}
          </Text>
        )}
      </Box>
      <Flex direction="column" align="flex-end" gap="2px" flexShrink={0}>
        {isConnected && health ? (
          <Flex align="center" gap="5px" fontSize="10px" fontWeight={600} color="fg.muted">
            <Box
              w="6px"
              h="6px"
              borderRadius="full"
              bg={health.cpu >= 85 || health.ram >= 85 ? 'warn.fg' : 'success.fg'}
            />
            {t('statusbar.health', { cpu: Math.round(health.cpu), ram: Math.round(health.ram) })}
          </Flex>
        ) : (
          <Text fontSize="10px" color="fg.subtle">
            {isConnected ? t('dashboard.connected') : t('dashboard.offline')}
          </Text>
        )}
        {lastActive && (
          <Text fontSize="9.5px" color="fg.subtle">
            {new Date(lastActive).toLocaleDateString()}
          </Text>
        )}
      </Flex>
      <Icon
        as={LuStar}
        boxSize="14px"
        color={session.isFavorite ? 'yellow.fg' : 'fg.subtle'}
        cursor="pointer"
        flexShrink={0}
        aria-label={t('tabs.bell')}
        onClick={(event: React.MouseEvent) => {
          event.stopPropagation();
          updateSession(session.id, { isFavorite: !session.isFavorite });
        }}
        _hover={{ color: 'yellow.fg' }}
      />
      <Icon as={LuArrowLeft} boxSize="14px" color="brand.500" transform="rotate(180deg)" />
    </Flex>
  );
};

interface DashboardProps {
  onQuickConnect: (str: string) => void;
  onConnectSession: (session: Session) => void;
  onNewSession?: () => void;
}

export default function Dashboard({
  onQuickConnect,
  onConnectSession,
  onNewSession,
}: DashboardProps) {
  const { t } = useTranslation();
  const sessions = useSessionStore((state) => state.sessions);
  const snippets = useSessionStore((state) => state.snippets);
  const folders = useSessionStore((state) => state.folders);
  const workspaces = useSessionStore((state) => state.workspaces);
  const connectionHistory = useSessionStore((state) => state.connectionHistory);

  const [quickConnectStr, setQuickConnectStr] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [quickHistory, setQuickHistory] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('quick-connect-history') || '[]');
    } catch {
      return [];
    }
  });

  const submitQuickConnect = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const next = [trimmed, ...quickHistory.filter((item) => item !== trimmed)].slice(0, 8);
    setQuickHistory(next);
    localStorage.setItem('quick-connect-history', JSON.stringify(next));
    onQuickConnect(trimmed);
    setQuickConnectStr('');
  };

  const handleQuickConnect = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && quickConnectStr.trim() !== '') {
      submitQuickConnect(quickConnectStr);
    }
  };

  const connectedConfigIds = new Set(
    sessions
      .filter((session) => session.status === 'connected')
      .map((session) => sessionConfigId(session)),
  );
  const activeSessionsCount = connectedConfigIds.size;
  const sshSessions = sessions.filter((s) => s.type === 'ssh' && !s.ephemeral);

  const recentSessions = [...sshSessions]
    .sort((a, b) => {
      if (a.isFavorite && !b.isFavorite) return -1;
      if (!a.isFavorite && b.isFavorite) return 1;
      return (b.lastActivity || 0) - (a.lastActivity || 0);
    })
    .slice(0, 6);

  const selectedFolder = folders.find((f) => f.id === selectedFolderId) ?? null;
  const folderSessions = selectedFolder
    ? sshSessions.filter((s) => s.folderId === selectedFolder.id)
    : [];

  const suggestionPool = quickHistory.length
    ? quickHistory
    : sshSessions
        .filter((s) => s.user && s.host)
        .slice(0, 4)
        .map((s) => `${s.user}@${s.host}:${s.port || 22}`);
  const suggestions = [...new Set(suggestionPool)].slice(0, 4);

  const stats = [
    {
      key: 'hosts',
      icon: LuServer,
      value: sshSessions.length,
      label: t('dashboard.totalHosts'),
      hint: null as string | null,
      hot: false,
    },
    {
      key: 'active',
      icon: LuZap,
      value: activeSessionsCount,
      label: t('dashboard.activeSessions'),
      hint: t('dashboard.live'),
      hot: true,
    },
    {
      key: 'workspaces',
      icon: LuLayoutGrid,
      value: workspaces.length,
      label: t('dashboard.savedWorkspaces'),
      hint: null,
      hot: false,
    },
    {
      key: 'snippets',
      icon: LuCode,
      value: snippets.length,
      label: t('dashboard.savedSnippets'),
      hint: null,
      hot: false,
    },
  ];

  return (
    <Flex
      direction="column"
      flex={1}
      minH={0}
      bg="bg.panel"
      color="fg"
      px={{ base: 4, md: '22px' }}
      py="18px"
      gap="14px"
      overflowY="auto"
      className="custom-scrollbar"
    >
      {/* Header */}
      <Flex align="flex-end" gap="12px" flexShrink={0}>
        <Box>
          <Text fontSize="21px" fontWeight={700} letterSpacing="-0.015em" color="fg">
            {t('dashboard.welcome')}
          </Text>
          <Text fontSize="12px" color="fg.muted" mt="3px">
            {t('dashboard.subtitle')}
          </Text>
        </Box>
        {onNewSession && (
          <Button
            size="sm"
            colorPalette="brand"
            ml="auto"
            onClick={onNewSession}
            boxShadow="0 8px 22px var(--app-accent-soft)"
          >
            ＋ {t('tabs.newSession')}
          </Button>
        )}
      </Flex>

      {/* Quick Connect hero */}
      <Box flexShrink={0}>
        <Flex align="center" gap="7px" mb="7px">
          <Icon as={LuZap} boxSize="12px" color="brand.500" />
          <Text
            fontSize="10px"
            fontWeight={700}
            letterSpacing="0.12em"
            textTransform="uppercase"
            color="fg.muted"
          >
            {t('dashboard.quickConnect')}
          </Text>
        </Flex>
        <Flex
          align="center"
          gap="10px"
          px="12px"
          py="11px"
          borderRadius="13px"
          bg="bg.muted"
          border="1px solid"
          borderColor="brand.500"
          boxShadow="0 0 0 4px var(--app-accent-soft)"
        >
          <Flex
            w="38px"
            h="38px"
            borderRadius="10px"
            align="center"
            justify="center"
            flexShrink={0}
            bg="brand.subtle"
            color="brand.500"
            border="1px solid"
            borderColor="brand.500"
          >
            <LuTerminal size={18} />
          </Flex>
          <Input
            placeholder={t('dashboard.quickPlaceholder')}
            list="quick-connect-hosts"
            size="md"
            variant="subtle"
            value={quickConnectStr}
            onChange={(e) => setQuickConnectStr(e.target.value)}
            onKeyDown={handleQuickConnect}
            flex={1}
            minW={0}
            h="40px"
            fontFamily="monospace"
            fontSize="12px"
            bg="bg.panel"
            border="1px solid"
            borderColor="border.subtle"
            _focus={{ borderColor: 'brand.500', boxShadow: 'none' }}
          />
          <datalist id="quick-connect-hosts">
            {recentSessions.map((session) => (
              <option
                key={session.id}
                value={`${session.user}@${session.host}:${session.port || 22}`}
              />
            ))}
          </datalist>
          <Button
            colorPalette="brand"
            size="md"
            h="40px"
            px="18px"
            flexShrink={0}
            onClick={() => {
              if (quickConnectStr.trim()) submitQuickConnect(quickConnectStr);
            }}
          >
            {t('dashboard.connect')}
          </Button>
        </Flex>
        <Flex align="center" gap="6px" mt="7px" flexWrap="wrap">
          <Text fontSize="10.5px" color="fg.subtle" fontWeight={600}>
            {t('dashboard.suggestions')}:
          </Text>
          {suggestions.map((entry) => (
            <Box
              key={entry}
              as="button"
              px="8px"
              py="2px"
              borderRadius="full"
              border="1px solid"
              borderColor="border.subtle"
              bg="bg.muted"
              color="fg.muted"
              fontFamily="monospace"
              fontSize="10px"
              cursor="pointer"
              _hover={{ borderColor: 'brand.500', color: 'brand.500' }}
              onClick={() => setQuickConnectStr(entry)}
            >
              {entry}
            </Box>
          ))}
          {quickHistory.length > 0 && (
            <Box
              as="button"
              ml="2px"
              fontSize="10px"
              color="fg.subtle"
              cursor="pointer"
              _hover={{ color: 'fg' }}
              onClick={() => {
                setQuickHistory([]);
                localStorage.removeItem('quick-connect-history');
              }}
            >
              {t('dashboard.clear')}
            </Box>
          )}
        </Flex>
      </Box>

      {/* Stats */}
      <Flex gap="12px" flexShrink={0} wrap={{ base: 'wrap', md: 'nowrap' }}>
        {stats.map((stat) => (
          <Flex
            key={stat.key}
            align="center"
            gap="11px"
            px="13px"
            py="11px"
            borderRadius="12px"
            bg="bg.muted"
            border="1px solid"
            borderColor="border.subtle"
            flex={1}
            minW={{ base: '150px', md: 0 }}
          >
            <Flex
              w="34px"
              h="34px"
              borderRadius="9px"
              align="center"
              justify="center"
              flexShrink={0}
              bg={stat.hot ? 'brand.subtle' : 'bg.panel'}
              color={stat.hot ? 'brand.500' : 'fg.muted'}
              border="1px solid"
              borderColor={stat.hot ? 'brand.500' : 'border.subtle'}
            >
              <Icon as={stat.icon} boxSize="16px" />
            </Flex>
            <Box minW={0}>
              <Text fontSize="20px" fontWeight={700} lineHeight={1} letterSpacing="-0.02em">
                {stat.value}
              </Text>
              <Text fontSize="10.5px" color="fg.muted" mt="4px" truncate>
                {stat.label}
              </Text>
            </Box>
            {stat.hint && (
              <Text
                ml="auto"
                alignSelf="flex-start"
                fontSize="9.5px"
                fontWeight={700}
                color="success.fg"
                bg="success.subtle"
                px="6px"
                py="2px"
                borderRadius="full"
              >
                {stat.hint}
              </Text>
            )}
          </Flex>
        ))}
      </Flex>

      {/* Folders + Recent / Folder detail */}
      <Flex gap="14px" align="stretch" flex={{ base: 'none', md: 1 }} minH={0}>
        {/* Folders */}
        <Flex
          direction="column"
          flex="1.06"
          minW={0}
          p="13px"
          borderRadius="13px"
          bg="bg.muted"
          border="1px solid"
          borderColor="border.subtle"
        >
          <Flex align="center" justify="space-between" mb="10px">
            <Text fontSize="12.5px" fontWeight={700} color="fg">
              {t('dashboard.folders', { count: folders.length })}
            </Text>
            <Text fontSize="10.5px" color="fg.subtle">
              {t('dashboard.hostTotal', { count: sshSessions.length })}
            </Text>
          </Flex>
          {folders.length === 0 ? (
            <Text color="fg.muted" fontSize="12px">
              {t('dashboard.noFolders')}
            </Text>
          ) : (
            <Box display="grid" gridTemplateColumns="repeat(2, minmax(0, 1fr))" gap="10px">
              {folders.map((folder) => {
                const members = sshSessions.filter((s) => s.folderId === folder.id);
                const connected = members.filter((s) => s.status === 'connected').length;
                const favorites = members.filter((s) => s.isFavorite).length;
                const on = folder.id === selectedFolderId;
                const dots = members.slice(0, 3);
                const folderTag = members.find((s) => s.tag)?.tag;
                const iconColor =
                  folderTag === 'prod'
                    ? 'danger.fg'
                    : folderTag === 'staging'
                      ? 'warn.fg'
                      : folderTag === 'dev'
                        ? 'success.fg'
                        : 'brand.500';
                const iconBg =
                  folderTag === 'prod'
                    ? 'danger.subtle'
                    : folderTag === 'staging'
                      ? 'warn.subtle'
                      : folderTag === 'dev'
                        ? 'success.subtle'
                        : 'brand.subtle';
                return (
                  <Box
                    key={folder.id}
                    as="button"
                    textAlign="left"
                    display="flex"
                    flexDirection="column"
                    gap="7px"
                    p="10px 11px"
                    borderRadius="11px"
                    bg={on ? 'brand.subtle' : 'bg.panel'}
                    border="1px solid"
                    borderColor={on ? 'brand.500' : 'border.subtle'}
                    cursor="pointer"
                    transition="border-color 0.15s ease"
                    _hover={{ borderColor: 'brand.500' }}
                    onClick={() => setSelectedFolderId(folder.id)}
                    aria-label={t('dashboard.showFolder', { name: folder.name })}
                  >
                    <Flex align="center" gap="8px" minW={0}>
                      <Flex
                        w="28px"
                        h="28px"
                        borderRadius="8px"
                        align="center"
                        justify="center"
                        flexShrink={0}
                        bg={iconBg}
                        color={iconColor}
                      >
                        <Icon as={LuFolder} boxSize="14px" />
                      </Flex>
                      <Box minW={0}>
                        <Text fontSize="12.5px" fontWeight={600} color="fg" truncate>
                          {folder.name}
                        </Text>
                        <Text fontSize="10.5px" color="fg.muted" truncate>
                          {members.length
                            ? members
                                .slice(0, 3)
                                .map((s) => s.user ?? s.name)
                                .join(' · ')
                            : t('dashboard.noSessionsInFolder')}
                        </Text>
                      </Box>
                    </Flex>
                    <Flex align="center" gap="4px">
                      {dots.map((session) => (
                        <Box
                          key={session.id}
                          w="7px"
                          h="7px"
                          borderRadius="full"
                          bg={
                            session.status === 'connected'
                              ? 'success.fg'
                              : session.status === 'error'
                                ? 'danger.fg'
                                : 'fg.subtle'
                          }
                        />
                      ))}
                      <Text fontSize="10px" color="fg.subtle" ml="4px">
                        {t('dashboard.folderSummary', {
                          connected,
                          idle: members.length - connected,
                        })}
                      </Text>
                      <Flex ml="auto" align="center" gap="4px" fontSize="10.5px" color="fg.subtle">
                        {favorites > 0 && (
                          <Flex align="center" gap="2px" color="yellow.fg" fontWeight={600}>
                            <LuStar size={10} /> {favorites}
                          </Flex>
                        )}
                        <Text>
                          {members.length === 1
                            ? t('dashboard.host', { count: members.length })
                            : t('dashboard.hosts', { count: members.length })}
                        </Text>
                      </Flex>
                    </Flex>
                  </Box>
                );
              })}
            </Box>
          )}
        </Flex>

        {/* Recent & Favorites / Folder detail */}
        <Flex
          direction="column"
          flex="1"
          minW={0}
          p="13px"
          borderRadius="13px"
          bg="bg.muted"
          border="1px solid"
          borderColor="border.subtle"
        >
          {selectedFolder ? (
            <>
              <Flex align="center" gap="8px" mb="10px">
                <Box
                  as="button"
                  display="grid"
                  placeItems="center"
                  w="24px"
                  h="24px"
                  borderRadius="6px"
                  color="fg.muted"
                  cursor="pointer"
                  _hover={{ bg: 'bg.panel', color: 'fg' }}
                  aria-label={t('dashboard.backToFolders')}
                  onClick={() => setSelectedFolderId(null)}
                >
                  <LuArrowLeft size={14} />
                </Box>
                <Text fontSize="12.5px" fontWeight={700} color="fg" truncate>
                  {selectedFolder.name}
                </Text>
                <Text fontSize="10.5px" color="fg.subtle">
                  · {t('dashboard.hosts', { count: folderSessions.length })}
                </Text>
              </Flex>
              {folderSessions.length === 0 ? (
                <Flex
                  align="center"
                  justify="center"
                  p="28px"
                  border="1px dashed"
                  borderColor="border.subtle"
                  borderRadius="12px"
                >
                  <Text color="fg.muted" fontSize="12px">
                    {t('dashboard.noSessionsInFolder')}
                  </Text>
                </Flex>
              ) : (
                <Flex direction="column" gap="8px">
                  {folderSessions.map((session) => (
                    <SessionRow
                      key={session.id}
                      session={session}
                      isConnected={connectedConfigIds.has(sessionConfigId(session))}
                      onConnect={onConnectSession}
                    />
                  ))}
                </Flex>
              )}
            </>
          ) : (
            <>
              <Flex align="center" justify="space-between" mb="10px">
                <Flex align="center" gap="8px">
                  <Icon as={LuClock} boxSize="14px" color="fg.subtle" />
                  <Text fontSize="12.5px" fontWeight={700} color="fg">
                    {t('dashboard.recentFavorites')}
                  </Text>
                </Flex>
                <Text fontSize="10.5px" color="fg.subtle">
                  {t('dashboard.sessionCount', { count: recentSessions.length })}
                </Text>
              </Flex>
              {recentSessions.length === 0 ? (
                <Flex
                  align="center"
                  justify="center"
                  p="28px"
                  border="1px dashed"
                  borderColor="border.subtle"
                  borderRadius="12px"
                >
                  <Text color="fg.muted" fontSize="12px">
                    {t('dashboard.noRecent')}
                  </Text>
                </Flex>
              ) : (
                <Flex direction="column" gap="8px">
                  {recentSessions.map((session) => (
                    <SessionRow
                      key={session.id}
                      session={session}
                      isConnected={connectedConfigIds.has(sessionConfigId(session))}
                      onConnect={onConnectSession}
                    />
                  ))}
                </Flex>
              )}
              {connectionHistory.length > 0 && (
                <>
                  <Text
                    fontSize="10px"
                    fontWeight={700}
                    letterSpacing="0.1em"
                    textTransform="uppercase"
                    color="fg.subtle"
                    mt="12px"
                    mb="5px"
                  >
                    {t('dashboard.recentConnections')}
                  </Text>
                  {connectionHistory.slice(0, 3).map((entry) => (
                    <Flex
                      key={entry.id}
                      align="center"
                      gap="8px"
                      fontSize="10.5px"
                      color="fg.muted"
                      py="3px"
                    >
                      <Box
                        w="6px"
                        h="6px"
                        borderRadius="full"
                        flexShrink={0}
                        bg={entry.status === 'connected' ? 'success.fg' : 'danger.fg'}
                      />
                      <Text flex={1} fontFamily="monospace" truncate>
                        {entry.sessionName}
                        {entry.host ? ` · ${entry.host}` : ''}
                      </Text>
                      <Text color="fg.subtle" flexShrink={0}>
                        {new Date(entry.timestamp).toLocaleDateString()}
                      </Text>
                    </Flex>
                  ))}
                </>
              )}
            </>
          )}
        </Flex>
      </Flex>
    </Flex>
  );
}
