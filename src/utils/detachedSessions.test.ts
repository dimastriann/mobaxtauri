import { describe, expect, it } from 'vitest';
import {
  consumeDetached,
  consumePendingAttach,
  markDetached,
  markPendingAttach,
} from './detachedSessions';

describe('detached session bookkeeping', () => {
  it('consumes the detach mark exactly once', () => {
    markDetached('session-a');
    expect(consumeDetached('session-a')).toBe(true);
    expect(consumeDetached('session-a')).toBe(false);
  });

  it('tracks pending attaches per session', () => {
    markPendingAttach('session-a');
    markPendingAttach('session-b');
    expect(consumePendingAttach('session-b')).toBe(true);
    expect(consumePendingAttach('session-a')).toBe(true);
    expect(consumePendingAttach('session-a')).toBe(false);
  });

  it('leaves never-flagged sessions alone', () => {
    expect(consumeDetached('session-c')).toBe(false);
    expect(consumePendingAttach('session-c')).toBe(false);
  });

  it('keeps the detach mark and pending attach independent', () => {
    markDetached('session-d');
    markPendingAttach('session-d');
    expect(consumePendingAttach('session-d')).toBe(true);
    expect(consumeDetached('session-d')).toBe(true);
  });
});
