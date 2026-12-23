export interface CommandHistoryEntry {
  id: string;
  command: string;
  sessionId: string;
  sessionName: string;
  sessionKind: string;
  cwd?: string;
  exitCode?: number;
  pinned: boolean;
  timestamp: number;
}

export interface CommandHistoryStatus {
  enabled: boolean;
  skipSensitive: boolean;
  count: number;
  pinnedCount: number;
}

export interface CommandHistoryQuery {
  text?: string;
  sessionId?: string;
  pinnedOnly?: boolean;
  limit?: number;
}

export interface CommandHistoryRecordInput {
  command: string;
  sessionId: string;
  sessionName: string;
  sessionKind: string;
  cwd?: string | null;
  exitCode?: number | null;
}
