/**
 * Process-wide runtime switches owned by the main window. Safe mode is set
 * before terminals mount so they can skip GPU rendering, custom themes, and
 * automatic connections.
 */

let safeMode = false;

export const setSafeMode = (enabled: boolean): void => {
  safeMode = enabled;
};

export const isSafeMode = (): boolean => safeMode;

const manualConnect = new Set<string>();

/** Restored tabs must not auto-connect; the user opts in per tab. */
export const markManualConnect = (sessionId: string): void => {
  manualConnect.add(sessionId);
};

/** True once per restored tab; consumes the flag. */
export const consumeManualConnect = (sessionId: string): boolean => manualConnect.delete(sessionId);
