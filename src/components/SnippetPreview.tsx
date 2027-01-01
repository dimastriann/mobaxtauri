import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Input, Text, Textarea } from '@chakra-ui/react';
import { invoke } from '@tauri-apps/api/core';
import { useTranslation } from '../store/useLocaleStore';
import { useSessionStore, type Session, type Snippet } from '../store/useSessionStore';
import { SnippetDialog } from './SnippetEditor';

export function SnippetPreview({
  snippet,
  target,
  onClose,
  send,
}: {
  snippet: Snippet;
  target: Session;
  onClose: () => void;
  send: (id: string, command: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [names, setNames] = useState<string[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const revision = useRef(0);
  const sent = useRef(false);
  const isActive = useCallback(
    (state: ReturnType<typeof useSessionStore.getState>) =>
      state.activeSessionId === target.id &&
      state.openTabs.includes(target.id) &&
      state.sessions.some((session) => session.id === target.id && session.status === 'connected'),
    [target.id],
  );
  const active = useSessionStore(isActive);
  const [expired, setExpired] = useState(!active);
  useEffect(
    () =>
      useSessionStore.subscribe((state) => {
        if (!isActive(state)) setExpired(true);
      }),
    [isActive],
  );

  useEffect(() => {
    const requests = revision;
    let cancelled = false;
    invoke<string[]>('snippet_parameters', { template: snippet.command })
      .then((result) => {
        if (!cancelled) setNames(result);
      })
      .catch((reason) => {
        if (!cancelled)
          setError(t(reason === 'invalidTemplate' ? 'snippet.invalid' : 'snippet.error'));
      });
    return () => {
      cancelled = true;
      requests.current++;
    };
  }, [snippet.command, t]);

  const change = (name: string, value: string) => {
    const next = { ...values, [name]: value };
    setValues(next);
    setPreview('');
    setError('');
    const current = ++revision.current;
    if (names.some((key) => !Object.prototype.hasOwnProperty.call(next, key) || !next[key].trim()))
      return;
    invoke<string>('snippet_preview', { template: snippet.command, values: next })
      .then((result) => {
        if (revision.current === current) setPreview(result);
      })
      .catch((reason) => {
        if (revision.current === current)
          setError(t(reason === 'invalidValue' ? 'snippet.value' : 'snippet.error'));
      });
  };

  const run = async () => {
    if (sent.current || !preview || expired) return;
    const state = useSessionStore.getState();
    if (!isActive(state)) {
      setExpired(true);
      return;
    }
    sent.current = true;
    setSending(true);
    try {
      await send(target.id, preview);
      onClose();
    } catch {
      sent.current = false;
      setSending(false);
      setError(t('snippet.error'));
    }
  };

  return (
    <SnippetDialog title={snippet.name} onClose={onClose}>
      <Text>
        {target.name} ({target.type.toUpperCase()})
      </Text>
      <Text fontSize="sm">{t('snippet.hint')}</Text>
      {names.map((name) => (
        <label key={name}>
          {name}
          <Input
            autoComplete="off"
            disabled={sending}
            value={Object.prototype.hasOwnProperty.call(values, name) ? values[name] : ''}
            onChange={(event) => change(name, event.target.value)}
          />
        </label>
      ))}
      <label>
        {t('snippet.preview')}
        <Textarea readOnly fontFamily="monospace" value={preview} />
      </label>
      <Text fontSize="sm">{t('snippet.history')}</Text>
      {(error || expired) && <Text role="alert">{expired ? t('snippet.target') : error}</Text>}
      <Button
        colorPalette="blue"
        disabled={!active || expired || !preview || sending}
        onClick={run}
      >
        {t('snippet.run')}
      </Button>
    </SnippetDialog>
  );
}
