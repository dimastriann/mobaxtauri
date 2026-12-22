import '@testing-library/jest-dom';
import { vi } from 'vitest';

// Mock Tauri's internals to prevent real backend calls during frontend tests
vi.stubGlobal('__TAURI_INTERNALS__', {
  invoke: vi.fn(async () => []),
  transformCallback: vi.fn().mockReturnValue(0),
  metadata: {},
});

vi.stubGlobal('__TAURI_EVENT_PLUGIN_INTERNALS__', {
  unregisterListener: vi.fn(),
});

// jsdom does not implement scrollIntoView; palette and list navigation call it.
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = vi.fn();
}

// Polyfill matchMedia for next-themes/Chakra UI
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(), // Deprecated
    removeListener: vi.fn(), // Deprecated
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});
