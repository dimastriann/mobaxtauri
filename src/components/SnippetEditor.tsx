import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Input, Stack, Text, Textarea } from '@chakra-ui/react';
import { invoke } from '@tauri-apps/api/core';
import { useTranslation } from '../store/useLocaleStore';
import { useSessionStore, type Snippet } from '../store/useSessionStore';

export function SnippetDialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useTranslation();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={onClose}
      style={{ margin: 'auto', width: 'min(90vw, 480px)', maxHeight: '90vh', borderRadius: 12 }}
    >
      <Stack bg="bg.panel" color="fg" p={5} gap={3}>
        <Text fontWeight="bold">{title}</Text>
        {children}
        <Button variant="ghost" onClick={onClose}>
          {t('snippet.cancel')}
        </Button>
      </Stack>
    </dialog>
  );
}

export function SnippetEditor({ initial, onSaved }: { initial?: Snippet; onSaved?: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial?.name ?? '');
  const [command, setCommand] = useState(initial?.command ?? '');
  const [parameterized, setParameterized] = useState(initial?.parameterized === true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  useEffect(
    () => () => {
      pending.current = false;
    },
    [],
  );

  const save = async () => {
    if (pending.current || !name.trim() || !command.trim()) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      if (parameterized) await invoke('snippet_parameters', { template: command });
      if (!pending.current) return;
      const { addSnippet, updateSnippet } = useSessionStore.getState();
      if (initial?.id) updateSnippet(initial.id, { name: name.trim(), command, parameterized });
      else addSnippet(name.trim(), command, parameterized);
      setName('');
      setCommand('');
      setParameterized(false);
      onSaved?.();
    } catch (reason) {
      setError(t(reason === 'invalidTemplate' ? 'snippet.invalid' : 'snippet.error'));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return (
    <Stack gap={2}>
      <Input
        aria-label={t('app.snippetName')}
        placeholder={t('settings.snippets.namePlaceholder')}
        value={name}
        disabled={saving}
        onChange={(e) => setName(e.target.value)}
      />
      <Textarea
        aria-label={t('snippet.command')}
        placeholder={t('settings.snippets.commandPlaceholder')}
        value={command}
        disabled={saving}
        fontFamily="monospace"
        onChange={(e) => {
          setCommand(e.target.value);
          setError('');
        }}
      />
      <label>
        <input
          type="checkbox"
          disabled={saving}
          checked={parameterized}
          onChange={(e) => {
            setParameterized(e.target.checked);
            setError('');
          }}
        />{' '}
        {t('snippet.parameters')}
      </label>
      {parameterized && <Text fontSize="sm">{t('snippet.hint')}</Text>}
      {error && <Text role="alert">{error}</Text>}
      <Button
        colorPalette="blue"
        disabled={saving || !name.trim() || !command.trim()}
        onClick={save}
      >
        {t(initial?.id ? 'snippet.save' : 'settings.snippets.add')}
      </Button>
    </Stack>
  );
}
