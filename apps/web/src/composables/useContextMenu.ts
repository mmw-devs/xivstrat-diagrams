import { ref } from "vue";
import type { AssetGlyph } from "../assetCatalog";

export interface ContextMenuSearchOption {
  key: string;
  label: string;
  category: string;
  glyph?: AssetGlyph;
  shapePreset?: boolean;
}

export type ContextMenuEntry =
  | { type: "separator" }
  | { type: "header"; label: string }
  | {
      type: "search";
      id: string;
      placeholder: string;
      disabled?: boolean;
      autoFocus?: boolean;
      search: (query: string) => ContextMenuSearchOption[];
      onSelect: (key: string) => unknown;
    }
  | {
      type: "item";
      id: string;
      label: string;
      shortcut?: string;
      checked?: boolean;
      disabled?: boolean;
      danger?: boolean;
      action?: () => unknown;
      children?: ContextMenuEntry[];
    };

export interface ContextMenuState {
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuEntry[];
}

export function isMacPlatform(): boolean {
  const nav = (globalThis as { navigator?: { platform?: string; userAgent?: string } }).navigator;
  if (!nav) return false;
  return /mac|iphone|ipad|ipod/i.test(nav.platform || nav.userAgent || "");
}

/** 将统一的 `Mod+` 快捷键标记格式化为当前平台的惯用显示文字。 */
export function formatShortcut(spec: string): string {
  const mac = isMacPlatform();
  return spec
    .split("+")
    .map((part) => {
      const trimmed = part.trim();
      if (trimmed === "Mod") return mac ? "⌘" : "Ctrl";
      if (trimmed === "Alt") return mac ? "⌥" : "Alt";
      if (trimmed === "Shift") return mac ? "⇧" : "Shift";
      return trimmed;
    })
    .join(mac ? " " : "+");
}

function normalizeEntries(entries: readonly ContextMenuEntry[]): ContextMenuEntry[] {
  const result: ContextMenuEntry[] = [];
  for (const entry of entries) {
    if (entry.type === "separator") {
      if (result.length === 0 || result[result.length - 1]?.type === "separator") continue;
      result.push(entry);
      continue;
    }
    if (entry.type === "item" && entry.children) {
      result.push({ ...entry, children: normalizeEntries(entry.children) });
      continue;
    }
    result.push(entry);
  }
  while (result[result.length - 1]?.type === "separator") {
    result.pop();
  }
  return result;
}

/** 全局单一右键菜单状态，避免各面板各自维护浮层导致重叠或状态漂移。 */
export function useContextMenu() {
  const state = ref<ContextMenuState>({
    open: false,
    x: 0,
    y: 0,
    items: [],
  });

  function openMenu(x: number, y: number, items: readonly ContextMenuEntry[]): void {
    const normalized = normalizeEntries(items);
    if (normalized.length === 0) {
      closeMenu();
      return;
    }
    state.value = {
      open: true,
      x: Math.round(x),
      y: Math.round(y),
      items: normalized,
    };
  }

  function closeMenu(): void {
    if (!state.value.open && state.value.items.length === 0) return;
    state.value = { open: false, x: 0, y: 0, items: [] };
  }

  return {
    state,
    openMenu,
    closeMenu,
  };
}

export type ContextMenuController = ReturnType<typeof useContextMenu>;
