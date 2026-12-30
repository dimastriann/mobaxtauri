import { describe, expect, it } from 'vitest';
import {
  httpTerminalLinkTarget,
  isTerminalLinkModifierClick,
  type TerminalLinkModifiers,
} from './terminalLinks';

const click = (overrides: Partial<TerminalLinkModifiers> = {}): TerminalLinkModifiers => ({
  button: 0,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...overrides,
});

describe('terminal link helpers', () => {
  it('requires a primary-button Ctrl/Cmd click without other modifiers', () => {
    expect(isTerminalLinkModifierClick(click({ ctrlKey: true }))).toBe(true);
    expect(isTerminalLinkModifierClick(click({ metaKey: true }))).toBe(true);
    expect(isTerminalLinkModifierClick(click())).toBe(false);
    expect(isTerminalLinkModifierClick(click({ ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isTerminalLinkModifierClick(click({ metaKey: true, altKey: true }))).toBe(false);
    expect(isTerminalLinkModifierClick(click({ button: 2, ctrlKey: true }))).toBe(false);
  });

  it('accepts only HTTP(S) URLs with a host and no embedded credentials', () => {
    expect(httpTerminalLinkTarget('  https://example.com/docs?q=1#top  ')).toBe(
      'https://example.com/docs?q=1#top',
    );
    expect(httpTerminalLinkTarget('http://127.0.0.1:8080/health')).toBe(
      'http://127.0.0.1:8080/health',
    );
    for (const rejected of [
      '',
      'not a url',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'mailto:ops@example.com',
      'ftp://example.com/file',
      'https://example.com/has space',
      'https://user:password@example.com/path',
      '/relative/path',
    ]) {
      expect(httpTerminalLinkTarget(rejected)).toBeNull();
    }
  });
});
