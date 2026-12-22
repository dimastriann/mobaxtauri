import { describe, expect, it } from 'vitest';
import { pruneSelection, selectRange, toggleSelectedId } from './sessionSelection';

describe('sessionSelection', () => {
  it('toggles IDs in and out of a new selection set', () => {
    const initial = new Set<string>();
    const withFirst = toggleSelectedId(initial, 'ssh-prod');
    expect([...withFirst]).toEqual(['ssh-prod']);
    expect(initial.size).toBe(0);

    const withSecond = toggleSelectedId(withFirst, 'ssh-db');
    expect([...withSecond]).toEqual(['ssh-prod', 'ssh-db']);

    const toggledOff = toggleSelectedId(withSecond, 'ssh-prod');
    expect([...toggledOff]).toEqual(['ssh-db']);
  });

  it('selects a range in either direction and skips local', () => {
    const ids = ['ssh-prod', 'ssh-db', 'local', 'ssh-web', 'ssh-cache'];
    expect([...selectRange(ids, 'ssh-prod', 'ssh-web')]).toEqual(['ssh-prod', 'ssh-db', 'ssh-web']);
    expect([...selectRange(ids, 'ssh-cache', 'ssh-db')]).toEqual([
      'ssh-db',
      'ssh-web',
      'ssh-cache',
    ]);
    expect([...selectRange(ids, 'local', 'ssh-web')]).toEqual(['ssh-web']);
    expect([...selectRange(ids, 'ssh-prod', 'missing')]).toEqual([]);
  });

  it('prunes hidden or invalid selections', () => {
    const pruned = pruneSelection(new Set(['ssh-prod', 'ssh-db', 'local', 'gone']), [
      'ssh-db',
      'local',
      'ssh-web',
    ]);
    expect([...pruned]).toEqual(['ssh-db']);
  });
});
