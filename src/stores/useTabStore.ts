import { create } from 'zustand';

import type { MarkdownDocument } from '../types';

interface TabState {
  activeView: 'bookshelf' | 'editor';
  markdown: Record<string, MarkdownDocument>;
  openMarkdown: (doc: MarkdownDocument) => void;
  refreshMarkdown: (id: string) => Promise<void>;
  openTabIds: string[];
  activeTabId: string | null;
  isOutlineOpen: boolean;
  isSearchOpen: boolean;

  openNotebook: (id: string) => void;
  closeTab: (id: string) => void;
  setActiveTab: (id: string) => void;
  goToBookshelf: () => void;
  toggleOutline: () => void;
  setOutlineOpen: (open: boolean) => void;
  toggleSearch: () => void;
  setSearchOpen: (open: boolean) => void;
}

export const useTabStore = create<TabState>((set, get) => ({
  activeView: 'bookshelf',
  openTabIds: [],
  activeTabId: null,
  markdown: {},
  isOutlineOpen: true,
  isSearchOpen: false,

  openNotebook: (id) => set(state => ({
    openTabIds: state.openTabIds.includes(id) ? state.openTabIds : [...state.openTabIds, id],
    activeTabId: id,
    activeView: 'editor',
  })),

  openMarkdown: (doc) => {
    set(state => ({ markdown: { ...state.markdown, [doc.id]: doc } }));
    get().openNotebook(doc.id);
  },

  refreshMarkdown: async (id) => {
    const doc = get().markdown[id];
    if (!doc || !window.electronAPI) return;
    const source = await window.electronAPI.refreshMarkdown(id);
    set(state => state.markdown[id] === doc
      ? { markdown: { ...state.markdown, [id]: { ...doc, source } } }
      : state);
  },

  closeTab: (id) => {
    const state = get();
    const tabs = state.openTabIds.filter(tab => tab !== id);
    const active = state.activeTabId === id
      ? tabs[Math.max(0, state.openTabIds.indexOf(id) - 1)] ?? null
      : state.activeTabId;
    const markdown = { ...state.markdown };
    if (markdown[id]) {
      delete markdown[id];
      window.electronAPI?.closeMarkdown(id);
    }
    set({ markdown, openTabIds: tabs, activeTabId: active, activeView: active ? 'editor' : 'bookshelf' });
  },

  setActiveTab: (id) => {
    set({
      activeTabId: id,
      activeView: 'editor',
    });
  },

  goToBookshelf: () => {
    set({ activeView: 'bookshelf', activeTabId: null });
  },

  toggleOutline: () => {
    set((state) => ({ isOutlineOpen: !state.isOutlineOpen }));
  },

  setOutlineOpen: (open) => {
    set({ isOutlineOpen: open });
  },

  toggleSearch: () => {
    set((state) => ({ isSearchOpen: !state.isSearchOpen }));
  },

  setSearchOpen: (open) => {
    set({ isSearchOpen: open });
  },
}));
