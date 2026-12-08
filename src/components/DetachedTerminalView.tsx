import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, Flex, HStack, Text } from '@chakra-ui/react';
import { invoke } from '@tauri-apps/api/core';
import { emit } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { TerminalInstance } from './Terminal';
import { useSessionStore } from '../store/useSessionStore';
import { useTranslation } from '../store/useLocaleStore';

interface DetachedTerminalViewProps {
  sessionId: string;
}

/**
 * Root of a pop-out window. The backend session is already connected, so the
 * terminal attaches instead of connecting. Closing the window disconnects the
 * session; "Dock back" hands it to the main window instead.
 */
const DetachedTerminalView: React.FC<DetachedTerminalViewProps> = ({ sessionId }) => {
  const { t } = useTranslation();
  const session = useSessionStore((state) =>
    state.sessions.find((entry) => entry.id === sessionId),
  );
  const [ready, setReady] = useState(false);
  const dockingRef = useRef(false);

  // The window boots with an empty store: load saved configs and rebuild the
  // instance entry (memory-only passwords are unavailable, so a dropped
  // session falls back to the normal credential prompt).
  useEffect(() => {
    const rebuild = () => {
      const state = useSessionStore.getState();
      if (!state.sessions.some((entry) => entry.id === sessionId)) {
        const configId = sessionId.split('::')[0];
        const config = state.sessions.find((entry) => entry.id === configId);
        if (config) {
          state.upsertSession({
            ...config,
            id: sessionId,
            configId,
            status: 'connected',
            ephemeral: true,
          });
        } else {
          // Quick-connect sessions have no saved profile; the window title is
          // all the metadata we have, and reconnect falls back to prompting.
          state.upsertSession({
            id: sessionId,
            name: document.title || sessionId,
            type: 'ssh',
            status: 'connected',
            ephemeral: true,
          });
        }
      }
      setReady(true);
    };
    useSessionStore.getState().loadSessions().then(rebuild, rebuild);
  }, [sessionId]);

  useEffect(() => {
    if (!session) return;
    document.title = session.name;
  }, [session]);

  useEffect(() => {
    const win = getCurrentWebviewWindow();
    let unlisten: (() => void) | null = null;
    win
      .onCloseRequested(async () => {
        // Report the geometry before the window goes away; the main window
        // persists it per profile.
        const configId = session?.configId ?? sessionId.split('::')[0];
        if (configId) {
          try {
            const [size, position, scale] = await Promise.all([
              win.innerSize(),
              win.outerPosition(),
              win.scaleFactor(),
            ]);
            await emit('detached-geometry', {
              configId,
              width: size.width / scale,
              height: size.height / scale,
              x: position.x / scale,
              y: position.y / scale,
            });
          } catch {
            // geometry is best-effort
          }
        }
        if (dockingRef.current) return;
        await invoke('ssh_disconnect', { sessionId }).catch(() => {});
      })
      .then((dispose) => {
        unlisten = dispose;
      });
    return () => {
      unlisten?.();
    };
  }, [session, sessionId]);

  const dockBack = useCallback(async () => {
    dockingRef.current = true;
    try {
      await emit('detached-dock', sessionId);
    } finally {
      await getCurrentWebviewWindow()
        .close()
        .catch(() => {});
    }
  }, [sessionId]);

  if (!ready || !session) {
    return (
      <Flex h="100vh" align="center" justify="center" bg="bg">
        <Text fontSize="sm" color="fg.muted">
          {t('terminal.detachedLoading')}
        </Text>
      </Flex>
    );
  }

  return (
    <Flex direction="column" h="100vh" w="100vw" bg="bg">
      <HStack
        h="34px"
        minH="34px"
        px={2}
        gap={2}
        bg="bg.muted"
        borderBottom="1px solid"
        borderColor="border.subtle"
      >
        <Text
          fontSize="12px"
          fontWeight="600"
          flex={1}
          overflow="hidden"
          textOverflow="ellipsis"
          whiteSpace="nowrap"
        >
          {session.name}
        </Text>
        <Button size="xs" variant="ghost" onClick={dockBack}>
          {t('terminal.dockBack')}
        </Button>
      </HStack>
      <Box flex={1} minH={0} position="relative">
        <TerminalInstance
          sessionId={sessionId}
          isVisible
          isFocused
          onActivate={() => {}}
          attachOnly
        />
      </Box>
    </Flex>
  );
};

export default DetachedTerminalView;
