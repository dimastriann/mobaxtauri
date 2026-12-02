import React, { useState } from 'react';
import { Flex, Box, Text, Grid, Input, Icon, Button, IconButton } from '@chakra-ui/react';
import {
  LuTerminal,
  LuServer,
  LuCode,
  LuStar,
  LuClock,
  LuZap,
  LuFolder,
  LuArrowLeft,
} from 'react-icons/lu';
import type { IconType } from 'react-icons';
import { Session, Folder, sessionConfigId, useSessionStore } from '../store/useSessionStore';
import OSIcon from './OSIcon';
import { useTranslation } from '../store/useLocaleStore';

interface SessionCardProps {
  session: Session;
  isConnected: boolean;
  onConnect: (session: Session) => void;
}

const SessionCard: React.FC<SessionCardProps> = ({ session, isConnected, onConnect }) => {
  const { t } = useTranslation();
  const updateSession = useSessionStore((state) => state.updateSession);
  return (
    <Box
      p={4}
      bg="bg.surface"
      borderRadius="xl"
      border="1px solid"
      borderColor="border.subtle"
      transition="all 0.2s"
      _hover={{
        borderColor: 'brand.500',
        transform: 'translateY(-2px)',
        boxShadow: 'md',
        cursor: 'pointer',
      }}
      onClick={() => onConnect(session)}
      position="relative"
      overflow="hidden"
    >
      <Flex justify="space-between" align="flex-start" mb={3}>
        <Flex
          w={10}
          h={10}
          borderRadius="lg"
          bg="bg.muted"
          align="center"
          justify="center"
          color={isConnected ? 'green.400' : 'fg.muted'}
        >
          <OSIcon os={session.os} boxSize={5} />
        </Flex>
      </Flex>
      <Text fontWeight="medium" fontSize="md" lineClamp={1} mb={1}>
        {session.name}
      </Text>
      <Text fontSize="sm" color="fg.muted" lineClamp={1}>
        {session.user}@{session.host}
      </Text>
      {session.notes?.trim() && (
        <Text fontSize="xs" color="fg.subtle" lineClamp={2} mt={1} title={session.notes}>
          {session.notes}
        </Text>
      )}

      <Flex justify="space-between" align="center" mt={3}>
        <Text fontSize="xs" color="fg.muted">
          {t('dashboard.port')} {session.port}
        </Text>
        <Icon
          as={LuStar}
          boxSize={5}
          color={session.isFavorite ? 'yellow.400' : 'border.subtle'}
          cursor="pointer"
          onClick={(e) => {
            e.stopPropagation();
            updateSession(session.id, { isFavorite: !session.isFavorite });
          }}
          _hover={{ color: 'yellow.400' }}
        />
      </Flex>

      {session.tag && (
        <Box
          position="absolute"
          top="12px"
          right="-24px"
          bg={
            session.tag === 'prod'
              ? 'red.500'
              : session.tag === 'staging'
                ? 'orange.500'
                : session.tag === 'dev'
                  ? 'green.500'
                  : 'gray.500'
          }
          color="white"
          fontSize="9px"
          fontWeight="bold"
          textTransform="uppercase"
          py={0.5}
          w="90px"
          textAlign="center"
          transform="rotate(45deg)"
          boxShadow="sm"
        >
          {session.tag}
        </Box>
      )}
    </Box>
  );
};

interface DashboardProps {
  onQuickConnect: (str: string) => void;
  onConnectSession: (session: Session) => void;
}

export default function Dashboard({ onQuickConnect, onConnectSession }: DashboardProps) {
  const { t } = useTranslation();
  const sessions = useSessionStore((state) => state.sessions);
  const snippets = useSessionStore((state) => state.snippets);
  const folders = useSessionStore((state) => state.folders);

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

  const prodCount = sshSessions.filter((s) => s.tag === 'prod').length;
  const stagingCount = sshSessions.filter((s) => s.tag === 'staging').length;
  const devCount = sshSessions.filter((s) => s.tag === 'dev').length;

  // Sort by favorite first, then by lastActivity
  const recentSessions = [...sshSessions]
    .sort((a, b) => {
      if (a.isFavorite && !b.isFavorite) return -1;
      if (!a.isFavorite && b.isFavorite) return 1;
      return (b.lastActivity || 0) - (a.lastActivity || 0);
    })
    .slice(0, 8); // Top 8

  const selectedFolder = folders.find((f) => f.id === selectedFolderId) ?? null;
  const folderSessions = selectedFolder
    ? sessions.filter((s) => s.type === 'ssh' && !s.ephemeral && s.folderId === selectedFolder.id)
    : [];

  return (
    <Flex
      direction="column"
      flex={1}
      minH={0}
      bg="bg.panel"
      color="fg"
      p={{ base: 3, md: 4 }}
      overflowY="auto"
      className="custom-scrollbar"
    >
      {/* Header */}
      <Flex direction="column" mb={4}>
        <Text
          fontSize={{ base: '2xl', md: '3xl' }}
          fontWeight="bold"
          letterSpacing="tight"
          style={{
            backgroundImage: 'linear-gradient(to right, #60a5fa, #c084fc)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
          }}
        >
          {t('dashboard.welcome')}
        </Text>
        <Text color="fg.muted" fontSize="sm" mt={1}>
          {t('dashboard.subtitle')}
        </Text>
      </Flex>

      {/* Quick Connect Widget */}
      <Box
        mb={3}
        p={3}
        bg="bg.surface"
        borderRadius="xl"
        border="1px solid"
        borderColor="border.subtle"
        boxShadow="sm"
      >
        <Flex align="center" mb={2}>
          <Icon as={LuZap} color="yellow.400" boxSize={4} mr={2} />
          <Text fontSize="sm" fontWeight="semibold">
            {t('dashboard.quickConnect')}
          </Text>
        </Flex>
        <Flex gap={2}>
          <Input
            placeholder={t('dashboard.quickPlaceholder')}
            list="quick-connect-hosts"
            size="md"
            variant="subtle"
            value={quickConnectStr}
            onChange={(e) => setQuickConnectStr(e.target.value)}
            onKeyDown={handleQuickConnect}
            flex={1}
            borderRadius="md"
            bg="bg.muted"
            _focus={{ bg: 'bg.panel', borderColor: 'brand.500' }}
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
            px={5}
            onClick={() => {
              if (quickConnectStr.trim()) {
                submitQuickConnect(quickConnectStr);
              }
            }}
          >
            {t('dashboard.connect')}
          </Button>
        </Flex>
        {quickHistory.length > 0 && (
          <Flex gap={2} mt={2} flexWrap="wrap">
            {quickHistory.slice(0, 5).map((entry) => (
              <Button
                key={entry}
                size="xs"
                variant="subtle"
                onClick={() => setQuickConnectStr(entry)}
              >
                {entry}
              </Button>
            ))}
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setQuickHistory([]);
                localStorage.removeItem('quick-connect-history');
              }}
            >
              {t('dashboard.clear')}
            </Button>
          </Flex>
        )}
      </Box>

      <Flex direction={{ base: 'column-reverse', '2xl': 'row' }} gap={5} align="flex-start">
        {/* Left Column (Folders, Recent) */}
        <Flex direction="column" flex={1} w="100%" gap={5}>
          {/* Folders */}
          <Box
            p={4}
            bg="bg.surface"
            borderRadius="xl"
            border="1px solid"
            borderColor="border.subtle"
          >
            <Flex justify="space-between" align="center" mb={4}>
              <Text fontSize="lg" fontWeight="semibold">
                {t('dashboard.folders', { count: folders.length })}
              </Text>
              <Icon as={LuFolder} color="fg.muted" boxSize={5} />
            </Flex>
            <Grid templateColumns="repeat(auto-fill, minmax(180px, 1fr))" gap={4}>
              {folders.map((f: Folder) => {
                const count = sessions.filter((s) => s.folderId === f.id).length;
                return (
                  <Flex
                    key={f.id}
                    p={3}
                    bg="bg.muted"
                    borderRadius="lg"
                    border="1px solid"
                    borderColor={f.id === selectedFolderId ? 'brand.500' : 'border.subtle'}
                    align="center"
                    _hover={{
                      borderColor: 'brand.500',
                      transform: 'translateY(-1px)',
                      boxShadow: 'sm',
                      cursor: 'pointer',
                    }}
                    transition="all 0.2s"
                    onClick={() => setSelectedFolderId(f.id)}
                    role="button"
                    tabIndex={0}
                    aria-label={t('dashboard.showFolder', { name: f.name })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setSelectedFolderId(f.id);
                    }}
                  >
                    <Icon as={LuFolder} color="brand.500" mr={3} boxSize={5} />
                    <Flex direction="column" flex={1} overflow="hidden">
                      <Text fontWeight="medium" fontSize="sm" lineClamp={1}>
                        {f.name}
                      </Text>
                      <Text fontSize="xs" color="fg.muted">
                        {count === 1
                          ? t('dashboard.host', { count })
                          : t('dashboard.hosts', { count })}
                      </Text>
                    </Flex>
                  </Flex>
                );
              })}
              {folders.length === 0 && (
                <Text color="fg.muted" fontSize="sm">
                  {t('dashboard.noFolders')}
                </Text>
              )}
            </Grid>
          </Box>

          {/* Folder detail, or Recent & Favorites when no folder is selected */}
          <Flex direction="column">
            {selectedFolder ? (
              <>
                <Flex align="center" mb={4}>
                  <IconButton
                    aria-label={t('dashboard.backToFolders')}
                    size="xs"
                    variant="ghost"
                    mr={2}
                    onClick={() => setSelectedFolderId(null)}
                  >
                    <LuArrowLeft />
                  </IconButton>
                  <Icon as={LuFolder} color="brand.500" boxSize={5} mr={2} />
                  <Text fontSize="xl" fontWeight="semibold" lineClamp={1}>
                    {selectedFolder.name}
                  </Text>
                </Flex>

                {folderSessions.length === 0 ? (
                  <Flex
                    align="center"
                    justify="center"
                    p={10}
                    border="1px dashed"
                    borderColor="border.subtle"
                    borderRadius="xl"
                  >
                    <Text color="fg.muted">{t('dashboard.noSessionsInFolder')}</Text>
                  </Flex>
                ) : (
                  <Grid
                    templateColumns={{ base: '1fr', md: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' }}
                    gap={4}
                  >
                    {folderSessions.map((session) => (
                      <SessionCard
                        key={session.id}
                        session={session}
                        isConnected={connectedConfigIds.has(session.id)}
                        onConnect={onConnectSession}
                      />
                    ))}
                  </Grid>
                )}
              </>
            ) : (
              <>
                <Flex align="center" mb={4}>
                  <Icon as={LuClock} color="fg.muted" boxSize={5} mr={2} />
                  <Text fontSize="xl" fontWeight="semibold">
                    {t('dashboard.recentFavorites')}
                  </Text>
                </Flex>

                {recentSessions.length === 0 ? (
                  <Flex
                    align="center"
                    justify="center"
                    p={10}
                    border="1px dashed"
                    borderColor="border.subtle"
                    borderRadius="xl"
                  >
                    <Text color="fg.muted">{t('dashboard.noRecent')}</Text>
                  </Flex>
                ) : (
                  <Grid
                    templateColumns={{ base: '1fr', md: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' }}
                    gap={4}
                  >
                    {recentSessions.map((session) => (
                      <SessionCard
                        key={session.id}
                        session={session}
                        isConnected={connectedConfigIds.has(session.id)}
                        onConnect={onConnectSession}
                      />
                    ))}
                  </Grid>
                )}
              </>
            )}
          </Flex>
        </Flex>

        {/* Right Column (Stats & Env) */}
        <Flex direction="column" w={{ base: '100%', '2xl': '350px' }} gap={4}>
          {/* Stats Grid */}
          <Grid
            templateColumns={{
              base: '1fr',
              md: 'repeat(3, 1fr)',
              '2xl': '1fr',
            }}
            gap={4}
          >
            <StatCard
              icon={LuServer}
              title={t('dashboard.totalHosts')}
              value={sshSessions.length.toString()}
              color="blue"
            />
            <StatCard
              icon={LuTerminal}
              title={t('dashboard.activeSessions')}
              value={activeSessionsCount.toString()}
              color="green"
            />
            <StatCard
              icon={LuCode}
              title={t('dashboard.savedSnippets')}
              value={snippets.length.toString()}
              color="purple"
            />
          </Grid>

          {/* Environments Grid */}
          <Grid
            templateColumns={{
              base: '1fr',
              md: 'repeat(3, 1fr)',
              '2xl': '1fr',
            }}
            gap={4}
          >
            <StatCard
              icon={LuServer}
              title={t('dashboard.production')}
              value={prodCount.toString()}
              color="red"
            />
            <StatCard
              icon={LuServer}
              title={t('dashboard.staging')}
              value={stagingCount.toString()}
              color="orange"
            />
            <StatCard
              icon={LuServer}
              title={t('dashboard.development')}
              value={devCount.toString()}
              color="green"
            />
          </Grid>
        </Flex>
      </Flex>
    </Flex>
  );
}

function StatCard({
  icon,
  title,
  value,
  color,
}: {
  icon: IconType;
  title: string;
  value: string;
  color: string;
}) {
  return (
    <Flex
      p={4}
      bg="bg.surface"
      borderRadius="xl"
      border="1px solid"
      borderColor="border.subtle"
      align="center"
    >
      <Box position="relative" w={14} h={14} mr={4}>
        <Flex
          w="100%"
          h="100%"
          borderRadius="xl"
          bg={`${color}.500`}
          opacity={0.1}
          position="absolute"
        />
        <Flex
          w="100%"
          h="100%"
          borderRadius="xl"
          align="center"
          justify="center"
          color={`${color}.500`}
          position="absolute"
        >
          <Icon as={icon} boxSize={6} />
        </Flex>
      </Box>
      <Flex direction="column">
        <Text color="fg.muted" fontSize="sm" fontWeight="medium">
          {title}
        </Text>
        <Text fontSize="2xl" fontWeight="bold">
          {value}
        </Text>
      </Flex>
    </Flex>
  );
}
