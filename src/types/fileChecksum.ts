import type { FileSearchScope } from './fileSearch';

/** Mirrors Rust file_checksum::ChecksumResult. */
export interface ChecksumResult {
  algorithm: string;
  digest: string;
  size: number;
  path: string;
}

/** Mirrors Rust file_checksum::ChecksumVerification. */
export interface ChecksumVerification {
  validFormat: boolean;
  normalizedExpected: string | null;
  matches: boolean;
}

export type ChecksumScope = FileSearchScope;
