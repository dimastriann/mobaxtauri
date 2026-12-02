import React, { useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { Stack, Input, Textarea, Button, HStack, Text } from '@chakra-ui/react';
import { Session, useSessionStore } from '../store/useSessionStore';
import { useCredentialStore, VAULT_MASTER_PASSWORD_REQUIRED } from '../store/useCredentialStore';
import {
  DialogRoot,
  DialogContent,
  DialogHeader,
  DialogBody,
  DialogFooter,
  DialogTitle,
  DialogCloseTrigger,
} from './ui/dialog';
import { Field } from './ui/field';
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

  return (
    <DialogRoot
      open={isOpen}
      onOpenChange={(e) => !e.open && onClose()}
      size="sm"
      placement="center"
    >
      <DialogContent bg="bg.panel" borderColor="border.subtle">
        <DialogHeader>
          <DialogTitle color="fg.default">
            {duplicateSource
              ? t('session.duplicate')
              : editingSession
                ? t('session.edit')
                : t('session.new')}
          </DialogTitle>
        </DialogHeader>

        <DialogBody pb={6}>
          <form id="session-form" onSubmit={handleSubmit}>
            <Stack gap={4}>
              {saveError && (
                <Text fontSize="12px" color="red.fg" bg="red.subtle" p={2} borderRadius="md">
                  {saveError}
                </Text>
              )}
              <Field label={t('session.name')}>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('session.namePlaceholder')}
                  size="sm"
                />
              </Field>

              <Field label={t('session.folder')}>
                <select
                  value={folderId || ''}
                  onChange={(e) => setFolderId(e.target.value || null)}
                  style={{
                    width: '100%',
                    height: '32px',
                    backgroundColor: 'transparent',
                    border: '1px solid',
                    borderColor: 'var(--chakra-colors-border-subtle)',
                    borderRadius: '4px',
                    padding: '0 8px',
                    fontSize: '14px',
                    color: 'inherit',
                    outline: 'none',
                  }}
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
              </Field>

              <Field label={t('session.tag')}>
                <select
                  value={tag || ''}
                  onChange={(e) => setTag((e.target.value as Session['tag']) || undefined)}
                  style={{
                    width: '100%',
                    height: '32px',
                    backgroundColor: 'transparent',
                    border: '1px solid',
                    borderColor: 'var(--chakra-colors-border-subtle)',
                    borderRadius: '4px',
                    padding: '0 8px',
                    fontSize: '14px',
                    color: 'inherit',
                    outline: 'none',
                  }}
                >
                  <option value="" style={{ background: 'var(--chakra-colors-bg-panel)' }}>
                    {t('session.tag.none')}
                  </option>
                  <option
                    value="prod"
                    style={{
                      background: 'var(--chakra-colors-bg-panel)',
                      color: 'var(--chakra-colors-red-400)',
                    }}
                  >
                    {t('session.tag.prod')}
                  </option>
                  <option
                    value="staging"
                    style={{
                      background: 'var(--chakra-colors-bg-panel)',
                      color: 'var(--chakra-colors-orange-400)',
                    }}
                  >
                    {t('session.tag.staging')}
                  </option>
                  <option
                    value="dev"
                    style={{
                      background: 'var(--chakra-colors-bg-panel)',
                      color: 'var(--chakra-colors-green-400)',
                    }}
                  >
                    {t('session.tag.dev')}
                  </option>
                </select>
              </Field>

              <Field label={t('session.host')} required>
                <Input
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder={t('session.hostPlaceholder')}
                  size="sm"
                  required
                />
              </Field>

              <HStack gap={4} align="flex-start">
                <Field label={t('session.username')} flex={1} required>
                  <Input
                    value={user}
                    onChange={(e) => setUser(e.target.value)}
                    placeholder="root"
                    size="sm"
                    required
                  />
                </Field>
                <Field label={t('session.port')} w="80px" required>
                  <Input
                    type="number"
                    value={port}
                    onChange={(e) => setPort(parseInt(e.target.value))}
                    size="sm"
                    required
                  />
                </Field>
              </HStack>

              <Field label={t('session.jump')}>
                <select
                  aria-label={t('session.jumpAria')}
                  value={jumpSessionId ?? ''}
                  onChange={(event) => setJumpSessionId(event.target.value || null)}
                  style={{
                    width: '100%',
                    height: '32px',
                    backgroundColor: 'transparent',
                    border: '1px solid',
                    borderColor: 'var(--chakra-colors-border-subtle)',
                    borderRadius: '4px',
                    padding: '0 8px',
                    fontSize: '14px',
                    color: 'inherit',
                    outline: 'none',
                  }}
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
                <Text fontSize="11px" color="fg.muted" mt={1}>
                  {t('session.jumpHelper')}
                </Text>
              </Field>

              <HStack gap={2} mt={2}>
                <input
                  type="checkbox"
                  id="use-ssh-agent"
                  checked={useAgent}
                  onChange={(e) => setUseAgent(e.target.checked)}
                />
                <label htmlFor="use-ssh-agent" style={{ fontSize: '14px', cursor: 'pointer' }}>
                  {t('session.useAgent')}
                </label>
              </HStack>

              {useAgent ? (
                <Text fontSize="12px" color="fg.muted" pl={6}>
                  {t('session.agentHelper')}
                </Text>
              ) : (
                <>
                  <HStack gap={2} mt={2}>
                    <input
                      type="checkbox"
                      id="use-private-key"
                      checked={usePrivateKey}
                      onChange={(e) => setUsePrivateKey(e.target.checked)}
                    />
                    <label
                      htmlFor="use-private-key"
                      style={{ fontSize: '14px', cursor: 'pointer' }}
                    >
                      {t('session.useKey')}
                    </label>
                  </HStack>

                  {usePrivateKey ? (
                    <Field label={t('session.keyPath')} required>
                      <HStack w="full">
                        <Input
                          value={privateKeyPath}
                          onChange={(e) => setPrivateKeyPath(e.target.value)}
                          placeholder="/path/to/id_rsa"
                          size="sm"
                          flex={1}
                          required
                        />
                        <Button
                          size="sm"
                          variant="outline"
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
                    </Field>
                  ) : (
                    <Stack gap={2}>
                      <Field
                        label={t('session.password')}
                        helperText={
                          editingSession?.savePassword
                            ? t('session.passwordKeep')
                            : t('session.passwordEmpty')
                        }
                      >
                        <Input
                          type="password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          size="sm"
                        />
                      </Field>
                      <HStack gap={2} mt={1}>
                        <input
                          type="checkbox"
                          id="save-password"
                          checked={savePassword}
                          onChange={(e) => setSavePassword(e.target.checked)}
                        />
                        <label
                          htmlFor="save-password"
                          style={{
                            fontSize: '13px',
                            cursor: 'pointer',
                            color: 'var(--chakra-colors-fg-muted)',
                          }}
                        >
                          {t('session.savePassword')}
                        </label>
                      </HStack>
                    </Stack>
                  )}
                </>
              )}

              <HStack gap={2} mt={2}>
                <input
                  type="checkbox"
                  id="allow-keyboard-interactive"
                  checked={allowKeyboardInteractive}
                  onChange={(event) => setAllowKeyboardInteractive(event.target.checked)}
                />
                <label
                  htmlFor="allow-keyboard-interactive"
                  style={{ fontSize: '14px', cursor: 'pointer' }}
                >
                  {t('session.allowKbi')}
                </label>
              </HStack>
              <Text fontSize="12px" color="fg.muted" pl={6}>
                {t('session.allowKbiHelper')}
              </Text>

              <HStack gap={2} mt={2}>
                <input
                  type="checkbox"
                  id="log-session-output"
                  checked={logOutput}
                  onChange={(event) => setLogOutput(event.target.checked)}
                />
                <label htmlFor="log-session-output" style={{ fontSize: '14px', cursor: 'pointer' }}>
                  {t('session.logOutput')}
                </label>
              </HStack>
              <Text fontSize="12px" color="fg.muted" pl={6}>
                {t('session.logOutputHelper')}
              </Text>

              <Field label={t('session.startup')} helperText={t('session.startupHelper')}>
                <Input
                  value={startupCommand}
                  onChange={(e) => setStartupCommand(e.target.value)}
                  placeholder={t('session.startupPlaceholder')}
                  size="sm"
                  fontFamily="monospace"
                />
              </Field>

              <Field label={t('session.notes')} helperText={t('session.notesHelper')}>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('session.notesPlaceholder')}
                  size="sm"
                  rows={2}
                />
              </Field>
            </Stack>
          </form>
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={isConnecting}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            form="session-form"
            colorPalette="blue"
            size="sm"
            loading={isConnecting}
          >
            {duplicateSource
              ? t('session.create')
              : editingSession
                ? t('session.saveChanges')
                : t('session.connect')}
          </Button>
        </DialogFooter>
        <DialogCloseTrigger />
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
