import React, { useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { Box, Flex, Input, Textarea, Button, HStack, Switch, Text } from '@chakra-ui/react';
import { LuTerminal } from 'react-icons/lu';
import { Session, useSessionStore } from '../store/useSessionStore';
import { useCredentialStore, VAULT_MASTER_PASSWORD_REQUIRED } from '../store/useCredentialStore';
import { DialogRoot, DialogContent, DialogBody, DialogTitle } from './ui/dialog';
import PromptModal from './PromptModal';
import { useTranslation } from '../store/useLocaleStore';

/** The backend needs the vault master password (no OS keychain). */
const isMasterPasswordRequired = (error: unknown): boolean =>
  String(error).includes(VAULT_MASTER_PASSWORD_REQUIRED);

interface NewSessionModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingSession?: Session;
  /** Pre-fills the form from this session but always creates a new one. */
  duplicateSource?: Session;
}

const dialogInputProps = {
  size: 'sm',
  h: '34px',
  fontSize: '12px',
  bg: 'bg.muted',
  border: '1px solid',
  borderColor: 'border.subtle',
  borderRadius: '8px',
  _focus: { borderColor: 'brand.500', boxShadow: '0 0 0 3px var(--app-accent-soft)' },
} as const;

const dialogSelectStyle: React.CSSProperties = {
  width: '100%',
  height: '34px',
  backgroundColor: 'var(--chakra-colors-bg-muted)',
  border: '1px solid var(--chakra-colors-border-subtle)',
  borderRadius: '8px',
  padding: '0 10px',
  fontSize: '12px',
  color: 'inherit',
  outline: 'none',
};

const FormField: React.FC<{
  label: string;
  required?: boolean;
  helper?: string;
  flex?: number;
  children: React.ReactNode;
}> = ({ label, required, helper, flex, children }) => (
  <Box as="label" display="flex" flexDirection="column" gap="4px" flex={flex} minW={0}>
    <HStack gap="3px">
      <Text fontSize="11px" fontWeight={600} color="fg.muted">
        {label}
      </Text>
      {required && (
        <Text fontSize="11px" color="brand.500">
          *
        </Text>
      )}
    </HStack>
    {children}
    {helper && (
      <Text fontSize="10px" color="fg.subtle" lineHeight="1.4">
        {helper}
      </Text>
    )}
  </Box>
);

const SectionHeading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Flex align="center" gap="8px" mt="2px">
    <Text
      fontSize="9.5px"
      fontWeight={700}
      letterSpacing="0.13em"
      textTransform="uppercase"
      color="fg.subtle"
    >
      {children}
    </Text>
    <Box flex="1" h="1px" bg="border.subtle" />
  </Flex>
);

const AuthMethodCard: React.FC<{
  active: boolean;
  badge: string;
  title: string;
  subtitle: string;
  onClick: () => void;
}> = ({ active, badge, title, subtitle, onClick }) => (
  <Box
    as="button"
    role="radio"
    aria-checked={active}
    display="flex"
    alignItems="center"
    gap="9px"
    px="10px"
    py="8px"
    borderRadius="10px"
    bg={active ? 'brand.subtle' : 'bg.muted'}
    border="1px solid"
    borderColor={active ? 'brand.500' : 'border.subtle'}
    boxShadow={active ? '0 0 0 2px var(--app-accent-soft)' : undefined}
    cursor="pointer"
    textAlign="left"
    onClick={(event) => {
      event.preventDefault();
      onClick();
    }}
  >
    <Box
      w="28px"
      h="28px"
      borderRadius="8px"
      display="grid"
      placeItems="center"
      fontFamily="monospace"
      fontSize="10px"
      fontWeight={700}
      flexShrink={0}
      bg={active ? 'brand.subtle' : 'bg.panel'}
      color={active ? 'brand.500' : 'fg.muted'}
    >
      {badge}
    </Box>
    <Box minW={0} flex={1}>
      <Text fontSize="11.5px" fontWeight={600} color="fg" truncate>
        {title}
      </Text>
      <Text fontSize="9.5px" color="fg.muted" mt="1px" truncate>
        {subtitle}
      </Text>
    </Box>
    <Box
      w="14px"
      h="14px"
      borderRadius="full"
      border="1.5px solid"
      borderColor={active ? 'brand.500' : 'border.emphasized'}
      bg={
        active ? 'radial-gradient(circle, var(--app-accent) 0 42%, transparent 46%)' : 'transparent'
      }
      flexShrink={0}
    />
  </Box>
);

const ToggleRow: React.FC<{
  label: string;
  desc?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}> = ({ label, desc, checked, onChange }) => (
  <Flex align="center" gap="10px">
    <Box flex={1} minW={0}>
      <Text fontSize="11.5px" fontWeight={500} color="fg">
        {label}
      </Text>
      {desc && (
        <Text fontSize="10px" color="fg.muted" mt="1px" lineHeight="1.4">
          {desc}
        </Text>
      )}
    </Box>
    <Switch.Root
      checked={checked}
      onCheckedChange={(event) => onChange(event.checked)}
      colorPalette="blue"
      size="sm"
    >
      <Switch.HiddenInput />
      <Switch.Control>
        <Switch.Thumb />
      </Switch.Control>
    </Switch.Root>
  </Flex>
);

const NewSessionModal: React.FC<NewSessionModalProps> = ({
  isOpen,
  onClose,
  editingSession,
  duplicateSource,
}) => {
  const source = duplicateSource ?? editingSession;
  const { t } = useTranslation();
  const [host, setHost] = useState('');
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [usePrivateKey, setUsePrivateKey] = useState(false);
  const [privateKeyPath, setPrivateKeyPath] = useState('');
  const [useAgent, setUseAgent] = useState(false);
  const [allowKeyboardInteractive, setAllowKeyboardInteractive] = useState(true);
  const [jumpSessionId, setJumpSessionId] = useState<string | null>(null);
  const [startupCommand, setStartupCommand] = useState('');
  const [notes, setNotes] = useState('');
  const [logOutput, setLogOutput] = useState(false);
  const [port, setPort] = useState(() => {
    const saved = localStorage.getItem('ssh-default-port');
    return saved ? parseInt(saved, 10) : 22;
  });
  const [name, setName] = useState('');
  const [folderId, setFolderId] = useState<string | null>(null);
  const [tag, setTag] = useState<'prod' | 'staging' | 'dev' | 'custom' | undefined>(undefined);
  const [savePassword, setSavePassword] = useState(true);
  const [isConnecting, setIsConnecting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [masterPasswordPrompt, setMasterPasswordPrompt] = useState<{
    sessionId: string;
    secret: string;
  } | null>(null);

  const folders = useSessionStore((state) => state.folders);
  const sessions = useSessionStore((state) => state.sessions);
  const jumpCandidates = sessions.filter(
    (session) => session.type === 'ssh' && !session.ephemeral && session.id !== editingSession?.id,
  );
  const addSession = useSessionStore((state) => state.addSession);
  const updateSession = useSessionStore((state) => state.updateSession);

  // Reset the form during render whenever the dialog opens or the source
  // session (edited or duplicated) changes — the recognized alternative to
  // state-syncing effects.
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const [prevSource, setPrevSource] = useState(source);
  if (prevIsOpen !== isOpen || prevSource !== source) {
    setPrevIsOpen(isOpen);
    setPrevSource(source);
    if (isOpen) {
      setSaveError(null);
      if (source) {
        setHost(source.host || '');
        setUser(source.user || '');
        setPort(source.port || parseInt(localStorage.getItem('ssh-default-port') || '22', 10));
        setName(duplicateSource ? `${source.name} (copy)` : source.name);
        setFolderId(source.folderId || null);
        setTag(source.tag);
        setUseAgent(source.useAgent ?? false);
        setAllowKeyboardInteractive(source.allowKeyboardInteractive ?? true);
        setUsePrivateKey(!!source.privateKeyPath);
        setPrivateKeyPath(source.privateKeyPath || '');
        setStartupCommand(source.startupCommand || '');
        setNotes(source.notes || '');
        setLogOutput(source.logOutput ?? false);
        setSavePassword(duplicateSource ? false : (source.savePassword ?? true));
        setPassword('');
      } else {
        setHost('');
        setUser('');
        setPassword('');
        setPort(parseInt(localStorage.getItem('ssh-default-port') || '22', 10));
        setName('');
        setFolderId(null);
        setTag(undefined);
        setUseAgent(false);
        setAllowKeyboardInteractive(true);
        setUsePrivateKey(false);
        setPrivateKeyPath('');
        setStartupCommand('');
        setNotes('');
        setLogOutput(false);
        setSavePassword(true);
      }
    }
  }

  // Saves the password and finishes the form. `masterPassword` is set when
  // the OS keychain is unavailable and the vault needs its master password;
  // `sessionIdOverride` keeps the generated id stable across the retry.
  const submitForm = async (masterPassword?: string, sessionIdOverride?: string) => {
    // Duplicates always take the create path below, even though the form
    // was pre-filled from the source session.
    if (editingSession && !duplicateSource) {
      let credentialError: string | null = null;
      const shouldSavePassword = savePassword && Boolean(password || editingSession.savePassword);
      try {
        if (savePassword && password) {
          await useCredentialStore
            .getState()
            .saveCredential(editingSession.id, password, masterPassword);
        } else if (!savePassword) {
          await useCredentialStore.getState().deleteCredential(editingSession.id, masterPassword);
        }
      } catch (error) {
        if (!masterPassword && isMasterPasswordRequired(error)) {
          setMasterPasswordPrompt({ sessionId: editingSession.id, secret: password });
          setIsConnecting(false);
          return;
        }
        credentialError = String(error);
      }

      updateSession(editingSession.id, {
        name: name || `${user}@${host}`,
        host,
        user,
        port,
        status: 'disconnected',
        folderId,
        tag,
        useAgent,
        jumpSessionId: jumpSessionId ?? undefined,
        allowKeyboardInteractive,
        privateKeyPath: !useAgent && usePrivateKey && privateKeyPath ? privateKeyPath : undefined,
        startupCommand: startupCommand.trim() || undefined,
        notes: notes.trim() || undefined,
        logOutput,
        savePassword: shouldSavePassword,
      });
      setIsConnecting(false);
      if (credentialError) {
        setSaveError(`Session details were saved, but the vault failed: ${credentialError}`);
      } else {
        onClose();
      }
      return;
    }

    const sessionId = sessionIdOverride ?? `ssh-${Date.now()}`;
    const shouldSavePassword = savePassword && Boolean(password);

    if (shouldSavePassword) {
      try {
        await useCredentialStore.getState().saveCredential(sessionId, password, masterPassword);
      } catch (error) {
        if (!masterPassword && isMasterPasswordRequired(error)) {
          setMasterPasswordPrompt({ sessionId, secret: password });
          setIsConnecting(false);
          return;
        }
        setSaveError(
          `Password was not saved: ${String(error)}. Retry or disable vault password saving.`,
        );
        setIsConnecting(false);
        return;
      }
    }

    addSession({
      id: sessionId,
      name: name || `${user}@${host}`,
      type: 'ssh',
      host,
      user,
      port,
      status: 'connecting',
      folderId,
      tag,
      useAgent,
      jumpSessionId: jumpSessionId ?? undefined,
      allowKeyboardInteractive,
      privateKeyPath: !useAgent && usePrivateKey && privateKeyPath ? privateKeyPath : undefined,
      startupCommand: startupCommand.trim() || undefined,
      notes: notes.trim() || undefined,
      logOutput,
      savePassword: shouldSavePassword,
      // Memory-only when the user declined vault saving (persisted stores
      // strip the password field); lets the terminal's own connect use it.
      password: shouldSavePassword ? undefined : password || undefined,
    });

    // The terminal tab owns the connect attempt: it registers its IPC
    // listeners before dialing, so host-key prompts and auth failures are
    // never raced by this modal's own direct ssh_connect (which used to
    // double-connect and lose first-connect host-key prompts).
    setIsConnecting(false);
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsConnecting(true);
    setSaveError(null);
    void submitForm();
  };

  const handleMasterPasswordConfirm = (values: Record<string, string>) => {
    const pending = masterPasswordPrompt;
    if (!pending) return;
    setMasterPasswordPrompt(null);
    setIsConnecting(true);
    setSaveError(null);
    void submitForm(values.password, pending.sessionId);
  };

  const authMethod: 'password' | 'key' | 'agent' = useAgent
    ? 'agent'
    : usePrivateKey
      ? 'key'
      : 'password';
  const setAuthMethod = (method: 'password' | 'key' | 'agent') => {
    setUseAgent(method === 'agent');
    setUsePrivateKey(method === 'key');
  };
  const title = duplicateSource
    ? t('session.duplicate')
    : editingSession
      ? t('session.edit')
      : t('session.new');
  const submitLabel = duplicateSource
    ? t('session.create')
    : editingSession
      ? t('session.saveChanges')
      : t('session.connect');
  const tagOptions = [
    { key: 'none', value: undefined, label: t('session.tag.none'), dot: 'fg.subtle' },
    { key: 'prod', value: 'prod' as const, label: t('session.tag.prod'), dot: 'danger.fg' },
    { key: 'staging', value: 'staging' as const, label: t('session.tag.staging'), dot: 'warn.fg' },
    { key: 'dev', value: 'dev' as const, label: t('session.tag.dev'), dot: 'success.fg' },
  ];

  return (
    <DialogRoot
      open={isOpen}
      onOpenChange={(e) => !e.open && onClose()}
      size="cover"
      placement="center"
    >
      <DialogContent
        bg="bg.panel"
        borderColor="border.subtle"
        w="764px"
        maxW="calc(100vw - 32px)"
        maxH="calc(100vh - 28px)"
        p={0}
        overflow="hidden"
        borderRadius="16px"
        boxShadow="0 40px 120px rgba(0, 0, 0, 0.55)"
      >
        <DialogBody
          p={0}
          display="flex"
          flexDirection="column"
          maxH="calc(100vh - 28px)"
          overflow="hidden"
        >
          <form
            id="session-form"
            onSubmit={handleSubmit}
            style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}
          >
            <button
              type="submit"
              aria-hidden="true"
              tabIndex={-1}
              style={{
                position: 'absolute',
                width: 1,
                height: 1,
                opacity: 0,
                pointerEvents: 'none',
              }}
            />
            {/* Header */}
            <Flex
              align="center"
              gap="12px"
              px="20px"
              py="15px"
              borderBottom="1px solid"
              borderColor="border.subtle"
              flexShrink={0}
            >
              <Flex
                w="40px"
                h="40px"
                borderRadius="11px"
                align="center"
                justify="center"
                flexShrink={0}
                bg="brand.subtle"
                color="brand.500"
                border="1px solid"
                borderColor="brand.500"
              >
                <LuTerminal size={19} />
              </Flex>
              <Box minW={0}>
                <DialogTitle
                  fontSize="17px"
                  fontWeight={700}
                  letterSpacing="-0.01em"
                  color="fg"
                  lineHeight="1.2"
                >
                  {title}
                </DialogTitle>
                <Text fontSize="11.5px" color="fg.muted" mt="2px" truncate>
                  {t('session.headerSubtitle')}
                </Text>
              </Box>
              <Box
                as="button"
                ml="auto"
                w="28px"
                h="28px"
                borderRadius="8px"
                display="grid"
                placeItems="center"
                color="fg.muted"
                bg="bg.muted"
                border="1px solid"
                borderColor="border.subtle"
                fontSize="15px"
                cursor="pointer"
                aria-label={t('common.close')}
                _hover={{ color: 'fg', borderColor: 'border.emphasized' }}
                onClick={(event) => {
                  event.preventDefault();
                  onClose();
                }}
              >
                ×
              </Box>
            </Flex>

            {/* Body */}
            <Box
              px="20px"
              py="13px"
              display="flex"
              flexDirection="column"
              gap="10px"
              overflowY="auto"
              className="custom-scrollbar"
              flex={1}
              minH={0}
            >
              {saveError && (
                <Text fontSize="12px" color="danger.fg" bg="danger.subtle" p={2} borderRadius="md">
                  {saveError}
                </Text>
              )}

              <Box display="grid" gridTemplateColumns="1.15fr 1fr" gap="10px">
                <FormField label={t('session.name')}>
                  <Input
                    {...dialogInputProps}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t('session.namePlaceholder')}
                  />
                </FormField>
                <FormField label={t('session.folder')}>
                  <select
                    value={folderId || ''}
                    onChange={(e) => setFolderId(e.target.value || null)}
                    style={dialogSelectStyle}
                  >
                    <option value="" style={{ background: 'var(--chakra-colors-bg-panel)' }}>
                      {t('session.uncategorized')}
                    </option>
                    {folders.map((f) => (
                      <option
                        key={f.id}
                        value={f.id}
                        style={{ background: 'var(--chakra-colors-bg-panel)' }}
                      >
                        {f.name}
                      </option>
                    ))}
                  </select>
                </FormField>
              </Box>

              <Box display="grid" gridTemplateColumns="1fr 94px" gap="10px">
                <FormField label={t('session.host')} required>
                  <Input
                    {...dialogInputProps}
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder={t('session.hostPlaceholder')}
                    fontFamily="monospace"
                    required
                  />
                </FormField>
                <FormField label={t('session.port')} required>
                  <Input
                    {...dialogInputProps}
                    type="number"
                    value={port}
                    onChange={(e) => setPort(parseInt(e.target.value))}
                    fontFamily="monospace"
                    required
                  />
                </FormField>
              </Box>

              <Box display="grid" gridTemplateColumns="1fr 1fr" gap="10px">
                <FormField label={t('session.username')} required>
                  <Input
                    {...dialogInputProps}
                    value={user}
                    onChange={(e) => setUser(e.target.value)}
                    placeholder="root"
                    required
                  />
                </FormField>
                <Box display="flex" flexDirection="column" gap="4px" minW={0}>
                  <Text fontSize="11px" fontWeight={600} color="fg.muted">
                    {t('session.tag')}
                  </Text>
                  <HStack
                    gap="6px"
                    h="34px"
                    align="center"
                    role="radiogroup"
                    aria-label={t('session.tag')}
                  >
                    {tagOptions.map((option) => {
                      const on = (tag ?? undefined) === option.value;
                      return (
                        <Box
                          key={option.key}
                          as="button"
                          role="radio"
                          aria-checked={on}
                          display="flex"
                          alignItems="center"
                          gap="6px"
                          h="26px"
                          px="10px"
                          borderRadius="full"
                          border="1px solid"
                          borderColor={on ? 'brand.500' : 'border.subtle'}
                          bg={on ? 'brand.subtle' : 'bg.muted'}
                          color={on ? 'brand.500' : 'fg.muted'}
                          fontSize="11px"
                          fontWeight={on ? 600 : 400}
                          cursor="pointer"
                          whiteSpace="nowrap"
                          onClick={(event) => {
                            event.preventDefault();
                            setTag(option.value);
                          }}
                        >
                          <Box w="6px" h="6px" borderRadius="full" bg={option.dot} />
                          {option.label}
                        </Box>
                      );
                    })}
                  </HStack>
                </Box>
              </Box>

              <SectionHeading>{t('session.sectionAuth')}</SectionHeading>
              <Box
                display="grid"
                gridTemplateColumns="repeat(3, minmax(0, 1fr))"
                gap="8px"
                role="radiogroup"
                aria-label={t('session.sectionAuth')}
              >
                <AuthMethodCard
                  active={authMethod === 'password'}
                  badge="••"
                  title={t('session.authPassword')}
                  subtitle={t('session.authPasswordHint')}
                  onClick={() => setAuthMethod('password')}
                />
                <AuthMethodCard
                  active={authMethod === 'key'}
                  badge="KEY"
                  title={t('session.authKey')}
                  subtitle={t('session.authKeyHint')}
                  onClick={() => setAuthMethod('key')}
                />
                <AuthMethodCard
                  active={authMethod === 'agent'}
                  badge="AG"
                  title={t('session.authAgent')}
                  subtitle={t('session.authAgentHint')}
                  onClick={() => setAuthMethod('agent')}
                />
              </Box>

              {authMethod === 'password' && (
                <Flex gap="10px" align="flex-end">
                  <FormField
                    label={t('session.password')}
                    helper={
                      editingSession?.savePassword
                        ? t('session.passwordKeep')
                        : t('session.passwordEmpty')
                    }
                    flex={1}
                  >
                    <Input
                      {...dialogInputProps}
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </FormField>
                  <Flex
                    h="34px"
                    px="10px"
                    align="center"
                    gap="9px"
                    borderRadius="8px"
                    bg="bg.muted"
                    border="1px solid"
                    borderColor="border.subtle"
                    flexShrink={0}
                  >
                    <Text fontSize="11.5px" color="fg" whiteSpace="nowrap">
                      {t('session.savePasswordShort')}
                    </Text>
                    <Switch.Root
                      checked={savePassword}
                      onCheckedChange={(event) => setSavePassword(event.checked)}
                      colorPalette="blue"
                      size="sm"
                    >
                      <Switch.HiddenInput />
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                    </Switch.Root>
                  </Flex>
                </Flex>
              )}

              {authMethod === 'key' && (
                <FormField label={t('session.keyPath')} required>
                  <HStack gap="8px">
                    <Input
                      {...dialogInputProps}
                      value={privateKeyPath}
                      onChange={(e) => setPrivateKeyPath(e.target.value)}
                      placeholder="/path/to/id_rsa"
                      flex={1}
                      fontFamily="monospace"
                      required
                    />
                    <Button
                      type="button"
                      size="sm"
                      h="34px"
                      variant="outline"
                      flexShrink={0}
                      onClick={async () => {
                        const selected = await open({
                          multiple: false,
                          directory: false,
                        });
                        if (selected && typeof selected === 'string') {
                          setPrivateKeyPath(selected);
                        }
                      }}
                    >
                      {t('session.browse')}
                    </Button>
                  </HStack>
                </FormField>
              )}

              {authMethod === 'agent' && (
                <Text fontSize="11px" color="fg.muted">
                  {t('session.agentHelper')}
                </Text>
              )}

              <ToggleRow
                label={t('session.allowKbi')}
                desc={t('session.allowKbiHelper')}
                checked={allowKeyboardInteractive}
                onChange={setAllowKeyboardInteractive}
              />

              <SectionHeading>{t('session.sectionConnection')}</SectionHeading>
              <Box display="grid" gridTemplateColumns="1fr 1fr" gap="10px">
                <FormField label={t('session.jump')}>
                  <select
                    aria-label={t('session.jumpAria')}
                    value={jumpSessionId ?? ''}
                    onChange={(event) => setJumpSessionId(event.target.value || null)}
                    style={dialogSelectStyle}
                  >
                    <option value="" style={{ background: 'var(--chakra-colors-bg-panel)' }}>
                      {t('session.jumpDirect')}
                    </option>
                    {jumpCandidates.map((candidate) => (
                      <option
                        key={candidate.id}
                        value={candidate.id}
                        style={{ background: 'var(--chakra-colors-bg-panel)' }}
                      >
                        {candidate.name} ({candidate.user}@{candidate.host})
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label={t('session.startup')}>
                  <Input
                    {...dialogInputProps}
                    value={startupCommand}
                    onChange={(e) => setStartupCommand(e.target.value)}
                    placeholder={t('session.startupPlaceholder')}
                    fontFamily="monospace"
                  />
                </FormField>
              </Box>

              <ToggleRow
                label={t('session.logOutput')}
                desc={t('session.logOutputHelper')}
                checked={logOutput}
                onChange={setLogOutput}
              />

              <FormField label={t('session.notes')}>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('session.notesPlaceholder')}
                  size="sm"
                  rows={2}
                  minH="46px"
                  fontSize="12px"
                  bg="bg.muted"
                  border="1px solid"
                  borderColor="border.subtle"
                  borderRadius="8px"
                  _focus={{
                    borderColor: 'brand.500',
                    boxShadow: '0 0 0 3px var(--app-accent-soft)',
                  }}
                />
              </FormField>
            </Box>

            {/* Footer */}
            <Flex
              align="center"
              gap="10px"
              px="20px"
              py="12px"
              borderTop="1px solid"
              borderColor="border.subtle"
              flexShrink={0}
            >
              <Text fontSize="10.5px" color="fg.subtle" maxW="360px" lineHeight="1.4">
                {t('session.footerHint')}
              </Text>
              <HStack ml="auto" gap="8px" flexShrink={0}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={onClose}
                  disabled={isConnecting}
                >
                  {t('common.cancel')}
                </Button>
                <Button type="submit" colorPalette="brand" size="sm" loading={isConnecting}>
                  {submitLabel}
                </Button>
              </HStack>
            </Flex>
          </form>
        </DialogBody>
      </DialogContent>

      <PromptModal
        isOpen={masterPasswordPrompt !== null}
        title={t('session.unlockVault')}
        fields={[
          {
            key: 'password',
            label: t('session.vaultPassword'),
            type: 'password',
            placeholder: t('session.masterPasswordPlaceholder'),
          },
        ]}
        onConfirm={handleMasterPasswordConfirm}
        onClose={() => setMasterPasswordPrompt(null)}
      />
    </DialogRoot>
  );
};

export default NewSessionModal;
