<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { resolveActorIconUrls } from "../assets";
import { useEditorContext } from "../composables/editorContext";
import { formatShortcut, type ContextMenuEntry, type ContextMenuSearchOption } from "../composables/useContextMenu";
import ShapePresetIcon from "./ShapePresetIcon.vue";
import UiIcon from "./UiIcon.vue";

type SearchEntry = Extract<ContextMenuEntry, { type: "search" }>;

const { contextMenu } = useEditorContext();
const state = contextMenu.state;

const menuRef = ref<HTMLElement | null>(null);
const searchInputRef = ref<HTMLInputElement | HTMLInputElement[] | null>(null);
const pos = ref({ left: 0, top: 0 });
const activeIndex = ref(-1);
const openSubIndex = ref(-1);
const subFlipX = ref(false);
const subShiftY = ref(0);
const searchQuery = ref("");
const searchActiveIndex = ref(0);

const items = computed(() => state.value.items);

function getSearchResults(entry: SearchEntry): ContextMenuSearchOption[] {
  if (!searchQuery.value.trim()) return [];
  return entry.search(searchQuery.value);
}

function getSearchInputEl(): HTMLInputElement | null {
  const raw = searchInputRef.value;
  return Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

async function selectSearchOption(entry: SearchEntry, key: string): Promise<void> {
  if (entry.disabled) return;
  contextMenu.closeMenu();
  await entry.onSelect(key);
}

function clearSearchQuery(): void {
  searchQuery.value = "";
  searchActiveIndex.value = 0;
  void nextTick(() => getSearchInputEl()?.focus({ preventScroll: true }));
}

function onSearchKeydown(event: KeyboardEvent, entry: SearchEntry): void {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    contextMenu.closeMenu();
    return;
  }
  const results = getSearchResults(entry);
  if (event.key === "ArrowDown") {
    event.preventDefault();
    event.stopPropagation();
    if (results.length > 0) {
      searchActiveIndex.value = (searchActiveIndex.value + 1) % results.length;
      void nextTick(() => {
        menuRef.value
          ?.querySelector<HTMLElement>(`[data-cm-search-idx="${searchActiveIndex.value}"]`)
          ?.scrollIntoView({ block: "nearest" });
      });
    } else if (!searchQuery.value.trim()) {
      (event.target as HTMLElement | null)?.blur();
      moveFocus(1);
    }
    return;
  }
  if (event.key === "ArrowUp") {
    event.preventDefault();
    event.stopPropagation();
    if (results.length > 0) {
      searchActiveIndex.value = (searchActiveIndex.value - 1 + results.length) % results.length;
      void nextTick(() => {
        menuRef.value
          ?.querySelector<HTMLElement>(`[data-cm-search-idx="${searchActiveIndex.value}"]`)
          ?.scrollIntoView({ block: "nearest" });
      });
    } else if (!searchQuery.value.trim()) {
      (event.target as HTMLElement | null)?.blur();
      moveFocus(-1);
    }
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    event.stopPropagation();
    const chosen = results[searchActiveIndex.value] ?? results[0];
    if (chosen) {
      void selectSearchOption(entry, chosen.key);
    }
  }
}

function isActionable(entry: ContextMenuEntry | undefined): entry is Extract<ContextMenuEntry, { type: "item" }> {
  return !!entry && entry.type === "item" && !entry.disabled;
}

function clampMainPosition(): void {
  const el = menuRef.value;
  if (!el) {
    pos.value = { left: state.value.x, top: state.value.y };
    return;
  }
  const margin = 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rect = el.getBoundingClientRect();
  let left = state.value.x;
  let top = state.value.y;
  if (left + rect.width + margin > vw) left = Math.max(margin, vw - rect.width - margin);
  if (top + rect.height + margin > vh) top = Math.max(margin, vh - rect.height - margin);
  pos.value = { left, top };
}

function adjustSubmenu(index: number, triggerEl: HTMLElement | null): void {
  subFlipX.value = false;
  subShiftY.value = 0;
  if (!triggerEl) return;
  nextTick(() => {
    const sub = triggerEl.querySelector<HTMLElement>(":scope > .cm-submenu");
    if (!sub) return;
    const margin = 8;
    const rect = sub.getBoundingClientRect();
    if (rect.right + margin > window.innerWidth) {
      subFlipX.value = true;
    }
    let shiftY = 0;
    if (rect.bottom + margin > window.innerHeight) {
      shiftY = Math.round(window.innerHeight - margin - rect.bottom);
    }
    if (rect.top + shiftY < margin) {
      shiftY = Math.round(margin - rect.top);
    }
    subShiftY.value = shiftY;
  });
}

function onItemEnter(index: number, entry: ContextMenuEntry, event: MouseEvent): void {
  if (!isActionable(entry)) {
    activeIndex.value = -1;
    openSubIndex.value = -1;
    return;
  }
  activeIndex.value = index;
  if (entry.children?.length) {
    openSubIndex.value = index;
    adjustSubmenu(index, event.currentTarget as HTMLElement);
  } else {
    openSubIndex.value = -1;
  }
}

async function runEntry(entry: ContextMenuEntry): Promise<void> {
  if (!isActionable(entry)) return;
  if (entry.children?.length) return;
  contextMenu.closeMenu();
  await entry.action?.();
}

function moveFocus(delta: 1 | -1): void {
  const list = items.value;
  if (list.length === 0) return;
  let cursor = activeIndex.value;
  for (let step = 0; step < list.length; step++) {
    cursor = (cursor + delta + list.length) % list.length;
    if (isActionable(list[cursor])) {
      activeIndex.value = cursor;
      openSubIndex.value = -1;
      return;
    }
  }
}

function onGlobalPointerDown(event: PointerEvent): void {
  if (!state.value.open) return;
  const target = event.target as Node | null;
  if (target && menuRef.value?.contains(target)) return;
  contextMenu.closeMenu();
}

function onGlobalKeydown(event: KeyboardEvent): void {
  if (!state.value.open) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest(".cm-search-box")) {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      contextMenu.closeMenu();
    }
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    contextMenu.closeMenu();
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    event.stopPropagation();
    moveFocus(1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    event.stopPropagation();
    moveFocus(-1);
  } else if (event.key === "ArrowRight") {
    const entry = items.value[activeIndex.value];
    if (isActionable(entry) && entry.children?.length) {
      event.preventDefault();
      event.stopPropagation();
      openSubIndex.value = activeIndex.value;
      const el = menuRef.value?.querySelector<HTMLElement>(`[data-cm-idx="${activeIndex.value}"]`) ?? null;
      adjustSubmenu(activeIndex.value, el);
    }
  } else if (event.key === "ArrowLeft") {
    if (openSubIndex.value >= 0) {
      event.preventDefault();
      event.stopPropagation();
      openSubIndex.value = -1;
    }
  } else if (event.key === "Enter") {
    const entry = items.value[activeIndex.value];
    if (isActionable(entry) && !entry.children?.length) {
      event.preventDefault();
      event.stopPropagation();
      void runEntry(entry);
    }
  }
}

function onGlobalScroll(event: Event): void {
  if (!state.value.open) return;
  const target = event.target as Node | null;
  if (target && menuRef.value?.contains(target)) return;
  contextMenu.closeMenu();
}

function close(): void {
  if (state.value.open) contextMenu.closeMenu();
}

watch(searchQuery, () => {
  searchActiveIndex.value = 0;
  if (state.value.open) {
    void nextTick(() => clampMainPosition());
  }
});

watch(
  () => [state.value.open, state.value.x, state.value.y, state.value.items] as const,
  async ([open]) => {
    activeIndex.value = -1;
    openSubIndex.value = -1;
    subFlipX.value = false;
    subShiftY.value = 0;
    searchQuery.value = "";
    searchActiveIndex.value = 0;
    if (!open) return;
    pos.value = { left: state.value.x, top: state.value.y };
    await nextTick();
    clampMainPosition();
    if (items.value.some((entry) => entry.type === "search" && entry.autoFocus && !entry.disabled)) {
      getSearchInputEl()?.focus({ preventScroll: true });
    }
  },
);

window.addEventListener("pointerdown", onGlobalPointerDown, true);
window.addEventListener("keydown", onGlobalKeydown, true);
window.addEventListener("resize", close);
window.addEventListener("blur", close);
window.addEventListener("scroll", onGlobalScroll, true);

onBeforeUnmount(() => {
  window.removeEventListener("pointerdown", onGlobalPointerDown, true);
  window.removeEventListener("keydown", onGlobalKeydown, true);
  window.removeEventListener("resize", close);
  window.removeEventListener("blur", close);
  window.removeEventListener("scroll", onGlobalScroll, true);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="state.open"
      ref="menuRef"
      class="cm-panel"
      role="menu"
      :style="{ left: pos.left + 'px', top: pos.top + 'px' }"
      @contextmenu.prevent
    >
      <template v-for="(entry, index) in items" :key="entry.type === 'item' || entry.type === 'search' ? entry.id : `${entry.type}-${index}`">
        <div v-if="entry.type === 'separator'" class="cm-sep" role="separator"></div>
        <div v-else-if="entry.type === 'header'" class="cm-header">{{ entry.label }}</div>
        <div v-else-if="entry.type === 'search'" class="cm-search-box" @pointerdown.stop>
          <div class="cm-search-input-wrap" :class="{ disabled: entry.disabled }">
            <UiIcon name="plus" :size="13" class="cm-search-plus" />
            <input
              ref="searchInputRef"
              v-model="searchQuery"
              type="search"
              class="cm-search-input"
              :placeholder="entry.placeholder"
              :aria-label="entry.placeholder"
              :disabled="entry.disabled"
              autocomplete="off"
              @keydown="onSearchKeydown($event, entry)"
            />
            <button
              v-if="searchQuery"
              type="button"
              class="cm-search-clear"
              aria-label="清空搜索"
              @click="clearSearchQuery"
            >
              ×
            </button>
            <span v-else class="cm-search-kbd" aria-hidden="true">↵</span>
          </div>
          <template v-if="searchQuery.trim()">
            <div v-if="getSearchResults(entry).length" class="cm-search-results" role="listbox">
              <button
                v-for="(opt, optIdx) in getSearchResults(entry)"
                :key="opt.key"
                type="button"
                role="option"
                class="cm-search-option"
                :class="{ active: optIdx === searchActiveIndex }"
                :aria-selected="optIdx === searchActiveIndex"
                :data-cm-search-idx="optIdx"
                :disabled="entry.disabled"
                @mouseenter="searchActiveIndex = optIdx"
                @click="selectSearchOption(entry, opt.key)"
              >
                <img
                  v-if="!opt.glyph && !opt.shapePreset && resolveActorIconUrls(opt.key)?.[0]"
                  class="cm-search-icon"
                  :src="resolveActorIconUrls(opt.key)?.[0]"
                  alt=""
                  draggable="false"
                />
                <ShapePresetIcon v-else-if="opt.shapePreset" :preset-key="opt.key" :size="16" class="cm-search-icon" />
                <svg v-else-if="opt.glyph === 'waymark'" class="cm-search-icon" viewBox="0 0 40 40" aria-hidden="true">
                  <path d="M20 7 L33 20 L20 33 L7 20 Z" fill="#f59e0b" stroke="#b45309" stroke-width="2" stroke-linejoin="round" />
                </svg>
                <svg v-else-if="opt.glyph === 'marker'" class="cm-search-icon" viewBox="0 0 40 40" aria-hidden="true">
                  <circle cx="20" cy="20" r="7" fill="#f59e0b" />
                </svg>
                <svg v-else-if="opt.glyph === 'text'" class="cm-search-icon" viewBox="0 0 40 40" aria-hidden="true">
                  <text x="20" y="27" text-anchor="middle" font-size="26" font-family="Georgia, serif" font-weight="600" fill="#454155">T</text>
                </svg>
                <span class="cm-search-label">{{ opt.label }}</span>
                <span class="cm-search-cat">{{ opt.category }}</span>
                <span v-if="optIdx === searchActiveIndex" class="cm-search-enter" aria-hidden="true">↵</span>
              </button>
            </div>
            <div v-else class="cm-search-empty">未找到匹配素材</div>
          </template>
        </div>
        <div
          v-else
          :data-cm-idx="index"
          class="cm-item-wrap"
          @mouseenter="onItemEnter(index, entry, $event)"
        >
          <button
            type="button"
            class="cm-item"
            role="menuitem"
            :class="{
              active: activeIndex === index,
              danger: entry.danger,
              'has-sub': !!entry.children?.length,
            }"
            :disabled="entry.disabled"
            @click="runEntry(entry)"
          >
            <span class="cm-check" aria-hidden="true">{{ entry.checked ? "✓" : "" }}</span>
            <span class="cm-label">{{ entry.label }}</span>
            <span v-if="entry.shortcut" class="cm-shortcut">{{ formatShortcut(entry.shortcut) }}</span>
            <span v-if="entry.children?.length" class="cm-arrow" aria-hidden="true">›</span>
          </button>

          <div
            v-if="entry.children?.length && openSubIndex === index"
            class="cm-panel cm-submenu"
            role="menu"
            :class="{ 'flip-x': subFlipX }"
            :style="subShiftY ? { top: subShiftY + 'px' } : undefined"
          >
            <template
              v-for="(sub, subIdx) in entry.children"
              :key="sub.type === 'item' ? sub.id : `sub-${sub.type}-${subIdx}`"
            >
              <div v-if="sub.type === 'separator'" class="cm-sep" role="separator"></div>
              <div v-else-if="sub.type === 'header'" class="cm-header">{{ sub.label }}</div>
              <button
                v-else-if="sub.type === 'item'"
                type="button"
                class="cm-item"
                role="menuitem"
                :class="{ danger: sub.danger }"
                :disabled="sub.disabled"
                @click="runEntry(sub)"
              >
                <span class="cm-check" aria-hidden="true">{{ sub.checked ? "✓" : "" }}</span>
                <span class="cm-label">{{ sub.label }}</span>
                <span v-if="sub.shortcut" class="cm-shortcut">{{ formatShortcut(sub.shortcut) }}</span>
              </button>
            </template>
          </div>
        </div>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.cm-panel {
  position: fixed;
  z-index: 9000;
  min-width: 204px;
  max-width: 272px;
  padding: 5px;
  background: var(--paper-bg-strong);
  backdrop-filter: var(--paper-blur);
  -webkit-backdrop-filter: var(--paper-blur);
  color: var(--text);
  border: 1px solid var(--paper-border);
  border-radius: 12px;
  box-shadow: var(--paper-shadow);
  font-size: 13px;
  user-select: none;
}
.cm-item-wrap {
  position: relative;
}
.cm-header {
  padding: 4px 10px 3px;
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cm-sep {
  height: 1px;
  margin: 4px 6px;
  background: var(--border);
}
.cm-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}
.cm-item:hover:not(:disabled),
.cm-item.active:not(:disabled) {
  background: var(--accent-soft);
  color: var(--accent-strong);
}
.cm-item.danger:not(:disabled) {
  color: var(--danger);
}
.cm-item.danger:hover:not(:disabled),
.cm-item.danger.active:not(:disabled) {
  background: var(--danger-soft);
  color: var(--danger);
}
.cm-item:disabled {
  color: var(--muted);
  opacity: 0.52;
  cursor: default;
}
.cm-check {
  width: 14px;
  flex: none;
  text-align: center;
  font-size: 12px;
  font-weight: 700;
  color: var(--accent);
}
.cm-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cm-shortcut {
  margin-left: 14px;
  font-size: 11px;
  color: var(--muted);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
}
.cm-arrow {
  margin-left: 6px;
  color: var(--muted);
  font-size: 14px;
  line-height: 1;
}
.cm-submenu {
  position: absolute;
  top: -5px;
  left: calc(100% - 2px);
  max-height: min(72vh, 520px);
  overflow-y: auto;
}
.cm-submenu.flip-x {
  left: auto;
  right: calc(100% - 2px);
}
.cm-search-box {
  padding: 2px 2px 1px;
}
.cm-search-input-wrap {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 29px;
  padding: 0 6px 0 8px;
  border: 1px solid rgba(164, 152, 134, 0.24);
  border-radius: 7px;
  background: rgba(60, 50, 41, 0.045);
  transition: background 0.12s, border-color 0.12s, box-shadow 0.12s;
}
.cm-search-input-wrap:focus-within {
  background: rgba(255, 254, 249, 0.92);
  border-color: rgba(15, 118, 110, 0.46);
  box-shadow: 0 0 0 2px rgba(15, 118, 110, 0.1);
}
.cm-search-input-wrap.disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.cm-search-plus {
  color: var(--muted);
  flex: none;
  transition: color 0.12s;
}
.cm-search-input-wrap:focus-within .cm-search-plus {
  color: var(--accent);
}
.cm-search-input {
  flex: 1;
  min-width: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  font-size: 12.5px;
  color: var(--text);
}
.cm-search-input::placeholder {
  color: var(--muted);
  opacity: 0.85;
}
.cm-search-input:focus,
.cm-search-input:focus-visible {
  outline: none;
  box-shadow: none;
}
.cm-search-input:disabled {
  cursor: not-allowed;
}
.cm-search-input::-webkit-search-cancel-button {
  display: none;
}
.cm-search-kbd {
  flex: none;
  padding: 0 4px;
  border-radius: 4px;
  background: rgba(60, 50, 41, 0.06);
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--muted);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
}
.cm-search-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--muted);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}
.cm-search-clear:hover {
  background: rgba(60, 50, 41, 0.08);
  color: var(--text);
}
.cm-search-results {
  margin-top: 5px;
  padding-top: 4px;
  border-top: 1px dashed var(--paper-border);
  max-height: 204px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.cm-search-option {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 7px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
.cm-search-option.active,
.cm-search-option:hover:not(:disabled) {
  background: var(--accent-soft);
  color: var(--accent-strong);
}
.cm-search-option:disabled {
  opacity: 0.52;
  cursor: default;
}
.cm-search-icon {
  width: 16px;
  height: 16px;
  object-fit: contain;
  flex: none;
}
.cm-search-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cm-search-cat {
  flex: none;
  font-size: 10.5px;
  color: var(--muted);
  white-space: nowrap;
}
.cm-search-enter {
  flex: none;
  padding: 0 4px;
  border-radius: 4px;
  background: rgba(15, 118, 110, 0.12);
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--accent-strong);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
}
.cm-search-empty {
  margin-top: 5px;
  padding: 8px 6px 4px;
  border-top: 1px dashed var(--paper-border);
  font-size: 12px;
  color: var(--muted);
  text-align: center;
}
</style>
