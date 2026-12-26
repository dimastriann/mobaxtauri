import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, Flex, HStack, Icon, Input, Spinner, Text, VStack } from '@chakra-ui/react';
import { invoke } from '@tauri-apps/api/core';
import { LuFile, LuFolder, LuSearch } from 'react-icons/lu';
import {
  DialogBody,
  DialogCloseTrigger,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from './ui/dialog';
import { useTranslation } from '../store/useLocaleStore';
import { formatFileSize } from '../utils/formatFileSize';
import { formatModifiedTime } from '../utils/formatModified';
import type { FileSearchResult, FileSearchScope, SearchOutcome } from '../types/fileSearch';

interface FileSearchModalProps {
  isOpen: boolean;
  scope: FileSearchScope;
  rootPath: string | null;
  sessionId: string | null;
  onClose: () => void;
  onReveal: (result: FileSearchResult) => void;
  onEditRemote?: (result: FileSearchResult) => void;
}

type SearchStatus = 'idle' | 'searching' | 'done' | 'error';

const createSearchId = (): string => {
  const cryptoObject = globalThis.crypto as
    | (typeof globalThis.crypto & { randomUUID?: () => string })
    | undefined;
  if (typeof cryptoObject?.randomUUID === 'function') {
    return cryptoObject.randomUUID.call(cryptoObject);
  }
  return `search-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

const FileSearchModal: React.FC<FileSearchModalProps> = ({
  isOpen,
  scope,
  rootPath,
  sessionId,
  onClose,
  onReveal,
  onEditRemote,
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<SearchStatus>('idle');
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const activeSearchIdRef = useRef<string | null>(null);
  const requestTokenRef = useRef(0);

  const sessionKey = `${scope}:${rootPath ?? ''}:${sessionId ?? ''}`;
  const [prevOpen, setPrevOpen] = useState(isOpen);
  const [prevSessionKey, setPrevSessionKey] = useState(sessionKey);
  if (prevOpen !== isOpen || prevSessionKey !== sessionKey) {
    setPrevOpen(isOpen);
    setPrevSessionKey(sessionKey);
    if (isOpen) {
      setQuery('');
      setStatus('idle');
      setOutcome(null);
      setError(null);
      setCancelling(false);
      setSelectedIndex(0);
    }
  }

  const cancelActiveSearch = useCallback(() => {
    const activeId = activeSearchIdRef.current;
    if (!activeId) return;
    activeSearchIdRef.current = null;
    void invoke('file_search_cancel', { searchId: activeId }).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) return;
    cancelActiveSearch();
    requestTokenRef.current += 1;
  }, [isOpen, cancelActiveSearch]);

  useEffect(
    () => () => {
      const activeId = activeSearchIdRef.current;
      if (activeId) {
        activeSearchIdRef.current = null;
        void invoke('file_search_cancel', { searchId: activeId }).catch(() => undefined);
      }
      requestTokenRef.current += 1;
    },
    [sessionKey],
  );

  useEffect(() => {
    if (!outcome || outcome.results.length === 0) return;
    resultsRef.current
      ?.querySelector<HTMLElement>(`[data-search-result-index="${selectedIndex}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [outcome, selectedIndex]);

  const canSearch = Boolean(query.trim()) && Boolean(rootPath) && status !== 'searching';

  const runSearch = async () => {
    const trimmed = query.trim();
    if (!trimmed || status === 'searching') return;
    if (!rootPath || (scope === 'remote' && !sessionId)) {
      setError(t('files.searchNoRoot'));
      setStatus('error');
      return;
    }

    const searchId = createSearchId();
    const token = requestTokenRef.current + 1;
    requestTokenRef.current = token;
    activeSearchIdRef.current = searchId;
    setStatus('searching');
    setCancelling(false);
    setOutcome(null);
    setError(null);
    setSelectedIndex(0);

    const command = scope === 'local' ? 'local_search_files' : 'sftp_search_files';
    const args =
      scope === 'local'
        ? { searchId, rootPath, query: trimmed }
        : { searchId, sessionId, rootPath, query: trimmed };

    try {
      const result = await invoke<SearchOutcome>(command, args);
      if (requestTokenRef.current !== token) return;
      activeSearchIdRef.current = null;
      setOutcome(result);
      setStatus('done');
      setCancelling(false);
      setSelectedIndex(0);
      if (result.results.length > 0) {
        requestAnimationFrame(() => resultsRef.current?.focus());
      }
    } catch (searchError) {
      if (requestTokenRef.current !== token) return;
      activeSearchIdRef.current = null;
      setError(String(searchError));
      setStatus('error');
      setCancelling(false);
    }
  };

  const handleRequestCancel = () => {
    const activeId = activeSearchIdRef.current;
    if (!activeId || cancelling) return;
    setCancelling(true);
    void invoke('file_search_cancel', { searchId: activeId }).catch(() => {
      setCancelling(false);
    });
  };

  const handleClose = () => {
    cancelActiveSearch();
    requestTokenRef.current += 1;
    onClose();
  };

  const results = outcome?.results ?? [];
  const selectedResult = results[selectedIndex] ?? null;

  const handleResultsKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (results.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIndex((index) => Math.min(index + 1, results.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setSelectedIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setSelectedIndex(results.length - 1);
    } else if (event.key === 'Enter') {
      const result = results[selectedIndex];
      if (!result) return;
      event.preventDefault();
      onReveal(result);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      handleClose();
    }
  };

  const scopeLabel =
    scope === 'local' ? t('files.searchScope.local') : t('files.searchScope.remote');

  return (
    <DialogRoot
      open={isOpen}
      onOpenChange={(event) => !event.open && handleClose()}
      size="xl"
      placement="center"
    >
      <DialogContent bg="bg.panel" borderColor="border.subtle" maxW="760px">
        <DialogHeader>
          <VStack align="flex-start" gap={1}>
            <DialogTitle color="fg.default">{t('files.searchTitle')}</DialogTitle>
            <HStack gap={2} fontSize="11px" color="fg.muted" minW={0}>
              <Text fontWeight="600">{scopeLabel}</Text>
              <Text fontFamily="monospace" truncate title={rootPath ?? undefined}>
                {rootPath ?? '?'}
              </Text>
            </HStack>
          </VStack>
        </DialogHeader>
        <DialogBody pb={2}>
          <VStack align="stretch" gap={3}>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void runSearch();
              }}
            >
              <HStack gap={2}>
                <Input
                  ref={inputRef}
                  size="sm"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  maxLength={256}
                  placeholder={t('files.searchPlaceholder')}
                  aria-label={t('files.searchAria')}
                  disabled={status === 'searching'}
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="subtle"
                  colorPalette="blue"
                  disabled={!canSearch}
                  gap={1}
                >
                  <Icon as={LuSearch} boxSize="13px" />
                  {t('files.search')}
                </Button>
              </HStack>
            </form>

            {status === 'idle' && (
              <Text fontSize="12px" color="fg.muted">
                {rootPath ? t('files.searchHint') : t('files.searchNoRoot')}
              </Text>
            )}

            {status === 'searching' && (
              <HStack gap={2} role="status" aria-live="polite">
                <Spinner size="sm" />
                <Text fontSize="12px" color="fg.muted" flex={1}>
                  {cancelling ? t('files.searchCancelling') : t('files.searching')}
                </Text>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={handleRequestCancel}
                  disabled={cancelling}
                >
                  {t('files.searchCancel')}
                </Button>
              </HStack>
            )}

            {status === 'error' && (
              <Box
                role="alert"
                borderWidth="1px"
                borderColor="red.muted"
                borderRadius="md"
                px={3}
                py={2}
                bg="red.subtle"
              >
                <Text fontSize="12px" fontWeight="600" color="red.fg">
                  {t('files.searchError')}
                </Text>
                <Text fontSize="11px" color="fg.muted" mt={1} wordBreak="break-word">
                  {error}
                </Text>
                <Button
                  size="xs"
                  variant="outline"
                  mt={2}
                  onClick={() => void runSearch()}
                  disabled={!canSearch}
                >
                  {t('common.retry')}
                </Button>
              </Box>
            )}

            {status === 'done' && outcome && (
              <>
                <HStack justify="space-between" gap={2} wrap="wrap">
                  <Text fontSize="12px" fontWeight="600" color="fg.default">
                    {t('files.searchResults', { count: outcome.results.length })}
                  </Text>
                  <Text fontSize="10px" color="fg.subtle">
                    {t('files.searchScanned', {
                      directories: outcome.scannedDirectories,
                      entries: outcome.scannedEntries,
                    })}
                  </Text>
                </HStack>

                {outcome.cancelled && (
                  <Text fontSize="11px" color="orange.fg" role="status">
                    {t('files.searchCancelled')}
                  </Text>
                )}
                {outcome.truncated && (
                  <Text fontSize="11px" color="orange.fg" role="status">
                    {t('files.searchTruncated')}
                  </Text>
                )}

                {results.length === 0 ? (
                  !outcome.cancelled && (
                    <Text fontSize="12px" color="fg.muted">
                      {t('files.searchEmpty')}
                    </Text>
                  )
                ) : (
                  <Box
                    ref={resultsRef}
                    role="listbox"
                    aria-label={t('files.searchResultList')}
                    tabIndex={0}
                    maxH="340px"
                    overflowY="auto"
                    borderWidth="1px"
                    borderColor="border.subtle"
                    borderRadius="md"
                    bg="bg.subtle"
                    onKeyDown={handleResultsKeyDown}
                  >
                    {results.map((result, index) => {
                      const selected = index === selectedIndex;
                      return (
                        <Flex
                          key={result.path}
                          data-search-result-index={index}
                          role="option"
                          aria-selected={selected}
                          align="center"
                          gap={2}
                          px={3}
                          py={2}
                          cursor="pointer"
                          bg={selected ? 'blue.subtle' : 'transparent'}
                          _hover={{ bg: selected ? 'blue.subtle' : 'bg.muted' }}
                          onClick={() => setSelectedIndex(index)}
                          onDoubleClick={() => onReveal(result)}
                        >
                          <Icon
                            as={result.isDir ? LuFolder : LuFile}
                            boxSize="15px"
                            color={result.isDir ? 'blue.fg' : 'fg.muted'}
                            flexShrink={0}
                          />
                          <VStack align="flex-start" gap={0} minW={0} flex={1}>
                            <Text fontSize="12px" fontWeight="600" color="fg.default" truncate>
                              {result.name}
                            </Text>
                            <Text
                              fontSize="10px"
                              color="fg.subtle"
                              fontFamily="monospace"
                              truncate
                              title={result.path}
                            >
                              {result.relativePath}
                            </Text>
                          </VStack>
                          <Text fontSize="10px" color="fg.subtle" textAlign="right" minW="64px">
                            {result.isDir ? '?' : formatFileSize(result.size)}
                          </Text>
                          <Text fontSize="10px" color="fg.subtle" textAlign="right" minW="118px">
                            {formatModifiedTime(result.modified)}
                          </Text>
                        </Flex>
                      );
                    })}
                  </Box>
                )}
              </>
            )}
          </VStack>
        </DialogBody>
        <DialogFooter>
          <Button size="sm" variant="ghost" onClick={handleClose}>
            {t('common.close')}
          </Button>
          {scope === 'remote' && onEditRemote && selectedResult && !selectedResult.isDir && (
            <Button size="sm" variant="ghost" onClick={() => onEditRemote(selectedResult)}>
              {t('files.edit')}
            </Button>
          )}
          <Button
            size="sm"
            variant="subtle"
            colorPalette="blue"
            disabled={!selectedResult}
            onClick={() => selectedResult && onReveal(selectedResult)}
          >
            {t('files.searchReveal')}
          </Button>
        </DialogFooter>
        <DialogCloseTrigger />
      </DialogContent>
    </DialogRoot>
  );
};

export default FileSearchModal;
