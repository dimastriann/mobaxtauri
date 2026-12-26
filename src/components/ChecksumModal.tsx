import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, Flex, HStack, Icon, Input, Spinner, Text, VStack } from '@chakra-ui/react';
import { invoke } from '@tauri-apps/api/core';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { LuCopy } from 'react-icons/lu';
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
import type { ChecksumResult, ChecksumScope, ChecksumVerification } from '../types/fileChecksum';

interface ChecksumModalProps {
  isOpen: boolean;
  scope: ChecksumScope;
  sessionId: string | null;
  filePath: string;
  fileName: string;
  onClose: () => void;
}

const ChecksumModal: React.FC<ChecksumModalProps> = ({
  isOpen,
  scope,
  sessionId,
  filePath,
  fileName,
  onClose,
}) => {
  const { t } = useTranslation();
  const [result, setResult] = useState<ChecksumResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expected, setExpected] = useState('');
  const [verification, setVerification] = useState<ChecksumVerification | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const requestTokenRef = useRef(0);

  const targetKey = `${scope}:${sessionId ?? ''}:${filePath}`;
  const [prevOpen, setPrevOpen] = useState(isOpen);
  const [prevTargetKey, setPrevTargetKey] = useState(targetKey);
  if (prevOpen !== isOpen || prevTargetKey !== targetKey) {
    setPrevOpen(isOpen);
    setPrevTargetKey(targetKey);
    if (isOpen) {
      setResult(null);
      setIsLoading(false);
      setError(null);
      setExpected('');
      setVerification(null);
      setIsVerifying(false);
      setVerificationError(null);
      setCopied(false);
      setCopyError(null);
    }
  }

  const loadChecksum = useCallback(async () => {
    const token = requestTokenRef.current + 1;
    requestTokenRef.current = token;
    setResult(null);
    setError(null);
    setVerification(null);
    setVerificationError(null);
    setCopied(false);
    setCopyError(null);

    if (!filePath || (scope === 'remote' && !sessionId)) {
      setIsLoading(false);
      setError(scope === 'remote' ? t('files.checksumNoSession') : t('files.checksumError'));
      return;
    }

    setIsLoading(true);
    try {
      const response =
        scope === 'local'
          ? await invoke<ChecksumResult>('local_checksum', { path: filePath })
          : await invoke<ChecksumResult>('sftp_checksum', { sessionId, remotePath: filePath });
      if (requestTokenRef.current !== token) return;
      setResult(response);
    } catch (checksumError) {
      if (requestTokenRef.current !== token) return;
      setError(String(checksumError));
    } finally {
      if (requestTokenRef.current === token) setIsLoading(false);
    }
  }, [filePath, scope, sessionId, t]);

  useEffect(() => {
    if (!isOpen) return;
    // The child computes on open and the effect only triggers that approved load.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadChecksum();
  }, [isOpen, loadChecksum]);

  useEffect(() => {
    if (isOpen) return;
    requestTokenRef.current += 1;
  }, [isOpen]);

  useEffect(
    () => () => {
      requestTokenRef.current += 1;
    },
    [],
  );

  const handleCopy = async () => {
    if (!result) return;
    setCopyError(null);
    try {
      await writeText(result.digest);
      setCopied(true);
    } catch {
      setCopied(false);
      setCopyError(t('files.checksumCopyFailed'));
    }
  };

  const handleVerify = async () => {
    if (!result || !expected.trim() || isVerifying) return;
    const token = requestTokenRef.current;
    setIsVerifying(true);
    setVerification(null);
    setVerificationError(null);
    try {
      const response = await invoke<ChecksumVerification>('checksum_verify', {
        expected,
        actual: result.digest,
      });
      if (requestTokenRef.current !== token) return;
      setVerification(response);
    } catch (verifyError) {
      if (requestTokenRef.current !== token) return;
      setVerificationError(String(verifyError));
    } finally {
      if (requestTokenRef.current === token) setIsVerifying(false);
    }
  };

  const scopeLabel = scope === 'local' ? t('files.local') : t('files.remote');

  return (
    <DialogRoot
      open={isOpen}
      onOpenChange={(event) => !event.open && onClose()}
      size="lg"
      placement="center"
    >
      <DialogContent bg="bg.panel" borderColor="border.subtle" maxW="620px">
        <DialogHeader>
          <VStack align="flex-start" gap={1}>
            <DialogTitle color="fg.default">{t('files.checksumTitle')}</DialogTitle>
            <Text fontSize="11px" color="fg.muted" fontWeight="600">
              {scopeLabel}
            </Text>
          </VStack>
        </DialogHeader>
        <DialogBody pb={2}>
          <VStack align="stretch" gap={3}>
            <VStack align="flex-start" gap={1}>
              <Text fontSize="12px" fontWeight="600" color="fg.default" lineClamp={2}>
                {fileName}
              </Text>
              <Text fontSize="10px" color="fg.muted" fontFamily="monospace" wordBreak="break-all">
                {filePath}
              </Text>
            </VStack>

            {isLoading && (
              <HStack gap={2} role="status" aria-live="polite">
                <Spinner size="sm" />
                <Text fontSize="12px" color="fg.muted">
                  {t('files.checksumLoading')}
                </Text>
              </HStack>
            )}

            {!isLoading && error && (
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
                  {t('files.checksumError')}
                </Text>
                <Text fontSize="11px" color="fg.muted" mt={1} wordBreak="break-word">
                  {error}
                </Text>
                <Button size="xs" variant="outline" mt={2} onClick={() => void loadChecksum()}>
                  {t('common.retry')}
                </Button>
              </Box>
            )}

            {result && (
              <>
                <Box
                  borderWidth="1px"
                  borderColor="border.subtle"
                  borderRadius="md"
                  px={3}
                  py={2}
                  bg="bg.subtle"
                >
                  <Flex align="center" justify="space-between" gap={2}>
                    <Text fontSize="12px" fontWeight="600" color="fg.default">
                      {result.algorithm}
                    </Text>
                    <Button
                      size="xs"
                      variant="subtle"
                      colorPalette="blue"
                      gap={1}
                      onClick={() => void handleCopy()}
                    >
                      <Icon as={LuCopy} boxSize="12px" />
                      {copied ? t('files.checksumCopied') : t('files.checksumCopy')}
                    </Button>
                  </Flex>
                  <Text
                    mt={2}
                    fontSize="11px"
                    color="fg.default"
                    fontFamily="monospace"
                    wordBreak="break-all"
                  >
                    {result.digest}
                  </Text>
                  <Text mt={1} fontSize="10px" color="fg.subtle">
                    {t('files.checksumSize', { size: formatFileSize(result.size) })}
                  </Text>
                  {copyError && (
                    <Text role="alert" mt={2} fontSize="11px" color="red.fg">
                      {copyError}
                    </Text>
                  )}
                </Box>

                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void handleVerify();
                  }}
                >
                  <VStack align="stretch" gap={2}>
                    <Text fontSize="12px" fontWeight="600" color="fg.default">
                      {t('files.checksumExpected')}
                    </Text>
                    <HStack gap={2}>
                      <Input
                        id="checksum-expected"
                        size="sm"
                        value={expected}
                        onChange={(event) => {
                          setExpected(event.target.value);
                          setVerification(null);
                          setVerificationError(null);
                        }}
                        placeholder={t('files.checksumExpectedPlaceholder')}
                        aria-label={t('files.checksumExpected')}
                        fontFamily="monospace"
                        disabled={isVerifying}
                      />
                      <Button
                        type="submit"
                        size="sm"
                        variant="subtle"
                        colorPalette="blue"
                        disabled={!expected.trim() || isVerifying}
                      >
                        {isVerifying ? t('files.checksumVerifying') : t('files.checksumVerify')}
                      </Button>
                    </HStack>
                    {verification && (
                      <Text
                        role="status"
                        fontSize="12px"
                        fontWeight="600"
                        color={
                          verification.validFormat && verification.matches ? 'green.fg' : 'red.fg'
                        }
                      >
                        {!verification.validFormat
                          ? t('files.checksumInvalid')
                          : verification.matches
                            ? t('files.checksumMatch')
                            : t('files.checksumMismatch')}
                      </Text>
                    )}
                    {verificationError && (
                      <Text role="alert" fontSize="12px" color="red.fg">
                        {verificationError}
                      </Text>
                    )}
                  </VStack>
                </form>
              </>
            )}
          </VStack>
        </DialogBody>
        <DialogFooter>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('common.close')}
          </Button>
        </DialogFooter>
        <DialogCloseTrigger />
      </DialogContent>
    </DialogRoot>
  );
};

export default ChecksumModal;
