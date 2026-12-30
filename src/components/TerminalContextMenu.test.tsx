import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Provider } from './ui/provider';
import TerminalContextMenu from './TerminalContextMenu';
import { useLocaleStore } from '../store/useLocaleStore';

const renderMenu = (overrides: Partial<React.ComponentProps<typeof TerminalContextMenu>> = {}) => {
  const calls = {
    onClose: vi.fn(),
    onOpenLink: vi.fn(),
    onCopyLink: vi.fn(),
    onCopySelection: vi.fn(),
    onPaste: vi.fn(),
    onSelectAll: vi.fn(),
  };
  render(
    <Provider>
      <TerminalContextMenu
        x={20}
        y={30}
        linkUri={null}
        hasSelection={false}
        {...calls}
        {...overrides}
      />
    </Provider>,
  );
  return calls;
};

const button = (name: string) => screen.getByRole('button', { name });

describe('TerminalContextMenu', () => {
  it('shows only paste and select-all without a link or selection', () => {
    useLocaleStore.setState({ locale: 'en' });
    const calls = renderMenu();
    expect(screen.queryByRole('button', { name: 'Open link' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy link' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy selection' })).not.toBeInTheDocument();
    fireEvent.click(button('Paste'));
    fireEvent.click(button('Select all'));
    expect(calls.onPaste).toHaveBeenCalledTimes(1);
    expect(calls.onSelectAll).toHaveBeenCalledTimes(1);
    expect(calls.onClose).toHaveBeenCalled();
  });

  it('shows link and selection actions with the captured link target', () => {
    useLocaleStore.setState({ locale: 'en' });
    const calls = renderMenu({
      linkUri: 'https://example.com/docs',
      hasSelection: true,
    });
    fireEvent.click(button('Open link'));
    fireEvent.click(button('Copy link'));
    fireEvent.click(button('Copy selection'));
    expect(calls.onOpenLink).toHaveBeenCalledWith('https://example.com/docs');
    expect(calls.onCopyLink).toHaveBeenCalledWith('https://example.com/docs');
    expect(calls.onCopySelection).toHaveBeenCalledTimes(1);
  });
});
