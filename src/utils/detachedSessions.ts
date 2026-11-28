/**
 * Per-window bookkeeping for sessions whose terminal lives in a detached
 * window. Everything here is intentionally module-local: each WebView has
 * its own copy, so the main window and a detached window never share state.
 */

const detachedSessions = new Set<string>();
const pendingAttach = new Set<string>();

/** Mark a session as living in a detached window so unmounting its tab in
 * the main window skips the disconnect. */
export const markDetached = (sessionId: string): void => {
  detachedSessions.add(sessionId);
};

/** True when the session was detached; consumes the mark so a later tab
 * open/close cycle disconnects normally again. */
export const consumeDetached = (sessionId: string): boolean => detachedSessions.delete(sessionId);

/** Flag the next mount of `sessionId` to attach instead of connecting. */
export const markPendingAttach = (sessionId: string): void => {
  pendingAttach.add(sessionId);
};

/** True once per pending attach; consumes the flag. */
export const consumePendingAttach = (sessionId: string): boolean => pendingAttach.delete(sessionId);
