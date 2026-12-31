<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useEditorContext } from "../composables/editorContext";
import { formatShortcut, type ContextMenuEntry } from "../composables/useContextMenu";

const { contextMenu } = useEditorContext();
const state = contextMenu.state;

const menuRef = ref<HTMLElement | null>(null);
const pos = ref({ left: 0, top: 0 });
const activeIndex = ref(-1);
const openSubIndex = ref(-1);
const subFlipX = ref(false);
const subShiftY = ref(0);

const items = computed(() => state.value.items);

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
  if (event.key === "ArrowDown") {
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

watch(
  () => [state.value.open, state.value.x, state.value.y, state.value.items] as const,
  async ([open]) => {
    activeIndex.value = -1;
    openSubIndex.value = -1;
    subFlipX.value = false;
    subShiftY.value = 0;
    if (!open) return;
    pos.value = { left: state.value.x, top: state.value.y };
    await nextTick();
    clampMainPosition();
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
      <template v-for="(entry, index) in items" :key="entry.type === 'item' ? entry.id : `${entry.type}-${index}`">
        <div v-if="entry.type === 'separator'" class="cm-sep" role="separator"></div>
        <div v-else-if="entry.type === 'header'" class="cm-header">{{ entry.label }}</div>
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
                v-else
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
  min-width: 196px;
  max-width: 280px;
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
</style>
