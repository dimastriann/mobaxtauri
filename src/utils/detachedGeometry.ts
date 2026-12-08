/**
 * Remembered pop-out window geometry, keyed by saved profile. The main
 * window owns the store so the value survives detached windows opening and
 * closing (each webview has its own storage scope).
 */

export interface DetachedGeometry {
  width: number;
  height: number;
  x?: number;
  y?: number;
}

const MIN_WIDTH = 480;
const MIN_HEIGHT = 320;
const MAX_SIZE = 10000;

const storageKey = (configId: string) => `detached-geometry:${configId}`;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

export function loadDetachedGeometry(configId: string): DetachedGeometry | null {
  if (!configId || typeof localStorage === 'undefined') return null;
  const raw = localStorage.getItem(storageKey(configId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DetachedGeometry>;
    if (!isFiniteNumber(parsed.width) || !isFiniteNumber(parsed.height)) return null;
    return {
      width: Math.min(Math.max(Math.round(parsed.width), MIN_WIDTH), MAX_SIZE),
      height: Math.min(Math.max(Math.round(parsed.height), MIN_HEIGHT), MAX_SIZE),
      x: isFiniteNumber(parsed.x) ? Math.round(parsed.x) : undefined,
      y: isFiniteNumber(parsed.y) ? Math.round(parsed.y) : undefined,
    };
  } catch {
    return null;
  }
}

export function saveDetachedGeometry(configId: string, geometry: DetachedGeometry): void {
  if (!configId || typeof localStorage === 'undefined') return;
  if (!isFiniteNumber(geometry.width) || !isFiniteNumber(geometry.height)) return;
  const clamped: DetachedGeometry = {
    width: Math.min(Math.max(Math.round(geometry.width), MIN_WIDTH), MAX_SIZE),
    height: Math.min(Math.max(Math.round(geometry.height), MIN_HEIGHT), MAX_SIZE),
    x: isFiniteNumber(geometry.x) ? Math.round(geometry.x) : undefined,
    y: isFiniteNumber(geometry.y) ? Math.round(geometry.y) : undefined,
  };
  localStorage.setItem(storageKey(configId), JSON.stringify(clamped));
}
