import React, { useEffect, useRef, useState } from 'react';
import { Box, Icon, Text } from '@chakra-ui/react';
import { invoke } from '@tauri-apps/api/core';
import { LuChevronDown, LuPlus } from 'react-icons/lu';
import { useTranslation } from '../store/useLocaleStore';
import { localProfileShortName, type LocalShellOption } from '../utils/localShell';

interface LocalTerminalMenuProps {
  onOpenProfile: (profile: LocalShellOption) => void;
  onCustomShell: () => void;
  onNewSession: () => void;
}

const iconText = (kind: string): string => {
  switch (kind) {
    case 'pwsh':
    case 'powershell':
      return 'PS';
    case 'cmd':
      return '>_';
    case 'git-bash':
      return 'G';
    case 'wsl':
      return 'W';
    case 'unix':
      return 'sh';
    case 'auto':
      return 'A';
    default:
      return '…';
  }
};

const iconColors = (kind: string): { bg: string; color: string } => {
  switch (kind) {
    case 'auto':
    case 'cmd':
      return { bg: 'bg.muted', color: 'fg.muted' };
    case 'powershell':
      return { bg: 'yellow.subtle', color: 'yellow.fg' };
    case 'git-bash':
    case 'wsl':
      return { bg: 'purple.subtle', color: 'purple.fg' };
    default:
      return { bg: 'brand.subtle', color: 'brand.500' };
  }
};

interface MenuItemProps {
  icon: string;
  colors: { bg: string; color: string };
  title: string;
  subtitle: string;
  hint?: string;
  onClick: () => void;
}

const MenuItem: React.FC<MenuItemProps> = ({ icon, colors, title, subtitle, hint, onClick }) => (
  <Box
    as="button"
    role="menuitem"
    w="100%"
    textAlign="left"
    display="flex"
    alignItems="center"
    gap="9px"
    px="8px"
    py="7px"
    borderRadius="7px"
    cursor="pointer"
    _hover={{ bg: 'brand.subtle' }}
    onClick={onClick}
  >
    <Box
      w="28px"
      h="28px"
      borderRadius="7px"
      display="grid"
      placeItems="center"
      fontFamily="monospace"
      fontSize="10px"
      fontWeight={700}
      flexShrink={0}
      bg={colors.bg}
      color={colors.color}
    >
      {icon}
    </Box>
    <Box minW={0} flex={1}>
      <Text fontSize="12px" fontWeight={600} color="fg" truncate>
        {title}
      </Text>
      <Text fontSize="10px" color="fg.subtle" truncate>
        {subtitle}
      </Text>
    </Box>
    {hint && (
      <Text fontSize="9.5px" fontWeight={600} color="fg.subtle" flexShrink={0}>
        {hint}
      </Text>
    )}
  </Box>
);

/** Title-bar "Local" menu: detected shell profiles, custom shell, new SSH. */
const LocalTerminalMenu: React.FC<LocalTerminalMenuProps> = ({
  onOpenProfile,
  onCustomShell,
  onNewSession,
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [profiles, setProfiles] = useState<LocalShellOption[]>([]);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const toggle = () => {
    setOpen((current) => {
      const next = !current;
      if (next) {
        void invoke<LocalShellOption[]>('local_shell_options')
          .then((options) => setProfiles(Array.isArray(options) ? options : []))
          .catch(() => setProfiles([]));
      }
      return next;
    });
  };

  const profileLabel = (profile: LocalShellOption): string => {
    switch (profile.kind) {
      case 'auto':
        return t('localMenu.auto');
      case 'pwsh':
        return 'PowerShell 7 (pwsh)';
      case 'powershell':
        return t('settings.terminal.localShellPowershell');
      case 'cmd':
        return t('settings.terminal.localShellCmd');
      case 'git-bash':
        return 'Git Bash';
      case 'wsl':
        return `WSL \u00b7 ${profile.id.replace(/^wsl:/, '')}`;
      default:
        return localProfileShortName(profile);
    }
  };

  const choose = (profile: LocalShellOption) => {
    setOpen(false);
    onOpenProfile(profile);
  };

  return (
    <Box ref={wrapRef} position="relative">
      <Box
        as="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
        display="flex"
        alignItems="center"
        gap="5px"
        h="28px"
        px="9px"
        borderRadius="7px"
        border="1px solid"
        borderColor="border.subtle"
        bg="brand.subtle"
        color="brand.500"
        fontSize="11.5px"
        fontWeight={600}
        cursor="pointer"
        _hover={{ borderColor: 'brand.500' }}
        title={t('localMenu.title')}
      >
        <Icon as={LuPlus} boxSize="12px" />
        {t('localMenu.button')}
        <Icon as={LuChevronDown} boxSize="10px" opacity={0.8} />
      </Box>

      {open && (
        <Box
          position="absolute"
          top="36px"
          right="0"
          zIndex={60}
          w="332px"
          p="6px"
          bg="bg.panel"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="11px"
          boxShadow="0 18px 50px rgba(0, 0, 0, 0.45)"
          role="menu"
        >
          <Text
            px="8px"
            pt="6px"
            pb="5px"
            fontSize="9.5px"
            fontWeight={700}
            letterSpacing="0.13em"
            textTransform="uppercase"
            color="fg.subtle"
          >
            {t('localMenu.title')}
          </Text>
          {profiles.length === 0 && (
            <Text px="8px" py="6px" fontSize="11px" color="fg.subtle">
              …
            </Text>
          )}
          {profiles.map((profile) => (
            <MenuItem
              key={profile.id}
              icon={iconText(profile.kind)}
              colors={iconColors(profile.kind)}
              title={profileLabel(profile)}
              subtitle={profile.kind === 'auto' ? t('localMenu.autoHint') : profile.program}
              hint={profile.kind === 'auto' ? t('localMenu.defaultTag') : undefined}
              onClick={() => choose(profile)}
            />
          ))}
          <Box h="1px" bg="border.subtle" my="5px" />
          <MenuItem
            icon="…"
            colors={{ bg: 'bg.muted', color: 'fg.muted' }}
            title={t('localMenu.custom')}
            subtitle={t('localMenu.customHint')}
            onClick={() => {
              setOpen(false);
              onCustomShell();
            }}
          />
          <Box h="1px" bg="border.subtle" my="5px" />
          <MenuItem
            icon="SSH"
            colors={{ bg: 'yellow.subtle', color: 'yellow.fg' }}
            title={t('localMenu.newSsh')}
            subtitle={t('localMenu.newSshHint')}
            onClick={() => {
              setOpen(false);
              onNewSession();
            }}
          />
          <Text px="8px" pt="7px" pb="3px" fontSize="10px" color="fg.subtle" lineHeight="1.45">
            {t('localMenu.hint')}
          </Text>
        </Box>
      )}
    </Box>
  );
};

export default LocalTerminalMenu;
