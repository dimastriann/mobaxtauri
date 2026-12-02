/** Snapshot of a launch that ended before the UI finished mounting. */
export interface StartupReport {
  phase: string;
  since_ms: number;
  app_version: string;
  pid: number;
}
