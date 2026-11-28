import type { PaneEntry } from '../components/FilePane';

/** Sorting of one file pane listing. Duplicated in localStorage by
 * rememberFilePaneSort, so keep the shape serialization-friendly. */
export type FileSortField = 'name' | 'size' | 'modified';

export interface FileSort {
  field: FileSortField;
  descending: boolean;
}

export const DEFAULT_FILE_SORT: FileSort = { field: 'name', descending: false };

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const isSortField = (value: unknown): value is FileSortField =>
  value === 'name' || value === 'size' || value === 'modified';

/** Clicking the active column flips the direction; a new column starts
 * ascending (or naturally ascending for the field). */
export function toggleFileSort(current: FileSort, field: FileSortField): FileSort {
  if (current.field === field) return { field, descending: !current.descending };
  return { field, descending: false };
}

/** Validate a persisted sort; corrupt values fall back to name ascending. */
export function normalizeFileSort(candidate: unknown): FileSort {
  if (!candidate || typeof candidate !== 'object') return { ...DEFAULT_FILE_SORT };
  const fields = candidate as Record<string, unknown>;
  if (!isSortField(fields.field)) return { ...DEFAULT_FILE_SORT };
  return { field: fields.field, descending: fields.descending === true };
}

/** Sort a listing snapshot for rendering. Directories always sort first
 * (the existing listing convention), independent of the direction; the
 * chosen field decides the order within each group. Entries with an
 * unknown modification time always sort last. */
export function sortPaneEntries(entries: PaneEntry[], sort: FileSort): PaneEntry[] {
  const sign = sort.descending ? -1 : 1;
  return [...entries].sort((left, right) => {
    if (left.isDir !== right.isDir) return left.isDir ? -1 : 1;
    switch (sort.field) {
      case 'size':
        return sign * (left.size - right.size);
      case 'modified': {
        if (left.modified === null && right.modified === null) return 0;
        if (left.modified === null) return 1;
        if (right.modified === null) return -1;
        return sign * (left.modified - right.modified);
      }
      default:
        return sign * collator.compare(left.name, right.name);
    }
  });
}

export type FilePaneKind = 'local' | 'remote';

const storageKey = (kind: FilePaneKind): string => `files-sort-${kind}`;

/** Read the remembered sort for one pane; missing or corrupt values fall
 * back to the default name-ascending sort. */
export function loadFileSort(
  kind: FilePaneKind,
  storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage === 'undefined'
    ? undefined
    : localStorage,
): FileSort {
  const raw = storage?.getItem(storageKey(kind));
  if (raw === null || raw === undefined) return { ...DEFAULT_FILE_SORT };
  try {
    return normalizeFileSort(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_FILE_SORT };
  }
}

/** Persist the sort for one pane and return the normalized value. A
 * read-only storage area must not block sorting. */
export function saveFileSort(
  kind: FilePaneKind,
  sort: FileSort,
  storage: Pick<Storage, 'setItem'> | undefined = typeof localStorage === 'undefined'
    ? undefined
    : localStorage,
): FileSort {
  try {
    storage?.setItem(storageKey(kind), JSON.stringify(sort));
  } catch {
    // Ignore storage failures; the sort still applies for this session.
  }
  return sort;
}
