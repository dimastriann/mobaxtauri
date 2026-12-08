import { beforeEach, describe, expect, it } from 'vitest';
import { loadDetachedGeometry, saveDetachedGeometry } from './detachedGeometry';

describe('detached window geometry', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('round-trips size and position', () => {
    saveDetachedGeometry('ssh-prod', { width: 1000, height: 700, x: 40, y: 60 });
    expect(loadDetachedGeometry('ssh-prod')).toEqual({
      width: 1000,
      height: 700,
      x: 40,
      y: 60,
    });
  });

  it('clamps tiny and huge sizes', () => {
    saveDetachedGeometry('tiny', { width: 10, height: 10 });
    expect(loadDetachedGeometry('tiny')).toEqual({
      width: 480,
      height: 320,
      x: undefined,
      y: undefined,
    });
    saveDetachedGeometry('huge', { width: 99999, height: 5000 });
    expect(loadDetachedGeometry('huge')).toEqual({
      width: 10000,
      height: 5000,
      x: undefined,
      y: undefined,
    });
  });

  it('ignores corrupt or missing entries', () => {
    expect(loadDetachedGeometry('missing')).toBeNull();
    localStorage.setItem('detached-geometry:broken', 'not json');
    expect(loadDetachedGeometry('broken')).toBeNull();
    localStorage.setItem('detached-geometry:wrong', '{"width":"wide"}');
    expect(loadDetachedGeometry('wrong')).toBeNull();
  });

  it('keeps profiles independent', () => {
    saveDetachedGeometry('a', { width: 600, height: 400 });
    saveDetachedGeometry('b', { width: 800, height: 500 });
    expect(loadDetachedGeometry('a')?.width).toBe(600);
    expect(loadDetachedGeometry('b')?.width).toBe(800);
  });
});
