/** Pure selection helpers for the Sidebar session list. */

const isSelectable = (id: string): boolean => Boolean(id) && id !== 'local';

export function toggleSelectedId(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/**
 * Select the inclusive range between the anchor and target in visible order.
 * Local and unknown entries are never selectable.
 */
export function selectRange(
  visibleIds: readonly string[],
  anchorId: string | null,
  targetId: string,
): Set<string> {
  const selectable = visibleIds.filter(isSelectable);
  const targetIndex = selectable.indexOf(targetId);
  if (targetIndex < 0) return new Set();
  const anchorIndex = anchorId ? selectable.indexOf(anchorId) : -1;
  if (anchorIndex < 0) return new Set([targetId]);
  const start = Math.min(anchorIndex, targetIndex);
  const end = Math.max(anchorIndex, targetIndex);
  return new Set(selectable.slice(start, end + 1));
}

export function pruneSelection(
  selected: ReadonlySet<string>,
  visibleIds: readonly string[],
): Set<string> {
  const allowed = new Set(visibleIds.filter(isSelectable));
  return new Set([...selected].filter((id) => allowed.has(id)));
}
