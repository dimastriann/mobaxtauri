/** Mirrors Rust file_search::SearchOutcome. */
export type FileSearchScope = 'local' | 'remote';

export interface FileSearchResult {
  name: string;
  path: string;
  parentPath: string;
  relativePath: string;
  isDir: boolean;
  size: number;
  modified: number | null;
}

export interface SearchOutcome {
  results: FileSearchResult[];
  cancelled: boolean;
  truncated: boolean;
  scannedDirectories: number;
  scannedEntries: number;
  skippedDirectories: number;
}
