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
