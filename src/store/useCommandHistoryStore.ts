import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type {
  CommandHistoryEntry,
  CommandHistoryQuery,
  CommandHistoryRecordInput,
  CommandHistoryStatus,
} from '../types/commandHistory';

interface CommandHistoryState {
  enabled: boolean;
  skipSensitive: boolean;
  count: number;
  pinnedCount: number;
  ready: boolean;
  loadStatus: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
  setSkipSensitive: (skipSensitive: boolean) => Promise<void>;
  record: (input: CommandHistoryRecordInput) => Promise<CommandHistoryEntry | null>;
  search: (query: CommandHistoryQuery) => Promise<CommandHistoryEntry[]>;
  setPinned: (id: string, pinned: boolean) => Promise<boolean>;
  deleteEntry: (id: string) => Promise<boolean>;
  clearAll: () => Promise<number>;
}

const applyStatus = (status: CommandHistoryStatus) => ({
  enabled: status.enabled,
  skipSensitive: status.skipSensitive,
  count: status.count,
  pinnedCount: status.pinnedCount,
  ready: true,
});

export const useCommandHistoryStore = create<CommandHistoryState>((set, get) => ({
  enabled: false,
  skipSensitive: true,
  count: 0,
  pinnedCount: 0,
  ready: false,

  loadStatus: async () => {
    try {
      const status = await invoke<CommandHistoryStatus>('command_history_status');
      set(applyStatus(status));
    } catch (error) {
      console.warn('[CommandHistory] Failed to load status:', error);
      set({ ready: true });
    }
  },

  setEnabled: async (enabled) => {
    try {
      const status = await invoke<CommandHistoryStatus>('command_history_set_enabled', {
        enabled,
      });
      set(applyStatus(status));
    } catch (error) {
      console.warn('[CommandHistory] Failed to update enabled state:', error);
    }
  },

  setSkipSensitive: async (skipSensitive) => {
    try {
      const status = await invoke<CommandHistoryStatus>('command_history_set_skip_sensitive', {
        skipSensitive,
      });
      set(applyStatus(status));
    } catch (error) {
      console.warn('[CommandHistory] Failed to update sensitive filter:', error);
    }
  },

  record: async (input) => {
    if (!get().enabled) return null;
    try {
      const entry = await invoke<CommandHistoryEntry | null>('command_history_record', {
        input,
      });
      if (entry) set((state) => ({ count: state.count + 1 }));
      return entry;
    } catch (error) {
      console.warn('[CommandHistory] Failed to record command:', error);
      return null;
    }
  },

  search: async (query) => {
    try {
      return await invoke<CommandHistoryEntry[]>('command_history_search', { query });
    } catch (error) {
      console.warn('[CommandHistory] Failed to search history:', error);
      return [];
    }
  },

  setPinned: async (id, pinned) => {
    try {
      const ok = await invoke<boolean>('command_history_set_pinned', { id, pinned });
      if (ok) await get().loadStatus();
      return ok;
    } catch (error) {
      console.warn('[CommandHistory] Failed to update pin:', error);
      return false;
    }
  },

  deleteEntry: async (id) => {
    try {
      const removed = await invoke<boolean>('command_history_delete', { id });
      if (removed) await get().loadStatus();
      return removed;
    } catch (error) {
      console.warn('[CommandHistory] Failed to delete entry:', error);
      return false;
    }
  },

  clearAll: async () => {
    try {
      const removed = await invoke<number>('command_history_clear_all');
      await get().loadStatus();
      return removed;
    } catch (error) {
      console.warn('[CommandHistory] Failed to clear history:', error);
      return 0;
    }
  },
}));
