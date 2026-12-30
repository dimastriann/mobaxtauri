import React from 'react';
import { Box, Button } from '@chakra-ui/react';
import { ContextMenu, ContextMenuSeparator } from './ContextMenu';
import { useTranslation } from '../store/useLocaleStore';

interface TerminalContextMenuProps {
  x: number;
  y: number;
  linkUri: string | null;
  hasSelection: boolean;
  onClose: () => void;
  onOpenLink: (uri: string) => void;
  onCopyLink: (uri: string) => void;
  onCopySelection: () => void;
  onPaste: () => void;
  onSelectAll: () => void;
}

const menuButtonProps = {
  type: 'button' as const,
  variant: 'ghost' as const,
  size: 'sm' as const,
  w: 'full',
  h: 'auto',
  px: 3,
  py: 2,
  justifyContent: 'flex-start',
  fontWeight: 'normal',
  fontSize: '12px',
  borderRadius: 'none',
  _hover: { bg: 'bg.emphasized' },
};

const TerminalContextMenu: React.FC<TerminalContextMenuProps> = ({
  x,
  y,
  linkUri,
  hasSelection,
  onClose,
  onOpenLink,
  onCopyLink,
  onCopySelection,
  onPaste,
  onSelectAll,
}) => {
  const { t } = useTranslation();

  return (
    <Box data-terminal-menu>
      <ContextMenu x={x} y={y} onClose={onClose}>
        {linkUri && (
          <>
            <Button {...menuButtonProps} onClick={() => onOpenLink(linkUri)}>
              {t('terminal.menu.openLink')}
            </Button>
            <Button {...menuButtonProps} onClick={() => onCopyLink(linkUri)}>
              {t('terminal.menu.copyLink')}
            </Button>
          </>
        )}
        {hasSelection && (
          <Button {...menuButtonProps} onClick={onCopySelection}>
            {t('terminal.menu.copySelection')}
          </Button>
        )}
        {(linkUri || hasSelection) && <ContextMenuSeparator />}
        <Button {...menuButtonProps} onClick={onPaste}>
          {t('terminal.menu.paste')}
        </Button>
        <Button {...menuButtonProps} onClick={onSelectAll}>
          {t('terminal.menu.selectAll')}
        </Button>
      </ContextMenu>
    </Box>
  );
};

export default TerminalContextMenu;
