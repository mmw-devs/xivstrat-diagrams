<script setup lang="ts">
import { computed, ref } from "vue";
import { ACTOR_ROLE_OPTIONS, resolveActorIconUrls } from "../assets";
import {
  buildAssetCategories,
  filterAssetCategories,
  ghostAssetName,
  loadCollapsedCategories,
  saveCollapsedCategories,
  shortAssetName,
  type AssetCategoryCollapseState,
  type AssetCategoryId,
  type AssetItem,
} from "../assetCatalog";
import { useEditorContext } from "../composables/editorContext";
import ShapePresetIcon from "./ShapePresetIcon.vue";

const emit = defineEmits<{ added: [] }>();
const { addObjectAt, structureBusy, assetDrag } = useEditorContext();

const categories = buildAssetCategories(ACTOR_ROLE_OPTIONS);
const collapsed = ref<AssetCategoryCollapseState>(loadCollapsedCategories());
const searchQuery = ref("");

const isSearching = computed(() => searchQuery.value.trim().length > 0);
const visibleCategories = computed(() => filterAssetCategories(categories, searchQuery.value));
const allCollapsed = computed(() => categories.every((group) => collapsed.value[group.id]));

function clearSearch(event?: KeyboardEvent): void {
  searchQuery.value = "";
  if (event?.target instanceof HTMLElement) event.target.blur();
}

function isCategoryCollapsed(id: AssetCategoryId): boolean {
  return isSearching.value ? false : collapsed.value[id];
}

function toggleCategory(id: AssetCategoryId): void {
  const next: AssetCategoryCollapseState = {
    ...collapsed.value,
    [id]: !collapsed.value[id],
  };
  collapsed.value = next;
  saveCollapsedCategories(next);
}

function toggleAllCategories(): void {
  const target = !allCollapsed.value;
  const next: AssetCategoryCollapseState = { ...collapsed.value };
  for (const group of categories) next[group.id] = target;
  collapsed.value = next;
  saveCollapsedCategories(next);
}

async function insert(kind: string) {
  if (assetDrag.wasJustDragging()) return;
  if (await addObjectAt(kind)) emit("added");
}

const itemByKey = new Map<string, AssetItem>(
  categories.flatMap((category) => category.items.map((item) => [item.key, item] as const)),
);

const ghostItem = computed(() => {
  const drag = assetDrag.state.value;
  if (!drag.active || drag.overStage) return null;
  return itemByKey.get(drag.kind) ?? null;
});

function onAssetPointerDown(item: AssetItem, event: PointerEvent): void {
  if (structureBusy.value) return;
  assetDrag.startAssetDrag(item.key, ghostAssetName(item), event, {
    onAdded: () => emit("added"),
  });
}
</script>

<template>
  <div class="asset-panel">
    <div class="panel-search">
      <input
        v-model="searchQuery"
        type="search"
        class="panel-search-input"
        placeholder="搜索素材（如 D1、A、月环）"
        aria-label="搜索素材"
        @keydown.escape.prevent="clearSearch($event)"
      />
      <button
        v-if="searchQuery"
        type="button"
        class="panel-search-clear"
        aria-label="清空素材搜索"
        @click="clearSearch()"
      >
        ×
      </button>
    </div>

    <div class="asset-toolbar">
      <p class="muted asset-hint">拖到画布，或点击添加</p>
      <button
        v-if="!isSearching"
        type="button"
        class="collapse-all-btn"
        :title="allCollapsed ? '展开全部素材品类' : '折叠全部素材品类'"
        @click="toggleAllCategories"
      >
        {{ allCollapsed ? "全部展开" : "全部折叠" }}
      </button>
      <span v-else class="search-count">{{ visibleCategories.reduce((sum, g) => sum + g.items.length, 0) }} 项</span>
    </div>

    <div v-if="isSearching && visibleCategories.length === 0" class="asset-empty">
      <span>未找到匹配的素材</span>
      <button type="button" class="collapse-all-btn" @click="clearSearch()">清空搜索</button>
    </div>

    <section
      v-for="group in visibleCategories"
      :key="group.id"
      class="asset-category"
      :class="{ 'is-collapsed': isCategoryCollapsed(group.id) }"
    >
      <button
        type="button"
        class="category-head"
        :data-category-id="group.id"
        :aria-expanded="!isCategoryCollapsed(group.id)"
        :disabled="isSearching"
        @click="toggleCategory(group.id)"
      >
        <span class="category-arrow" :class="{ collapsed: isCategoryCollapsed(group.id) }" aria-hidden="true">▾</span>
        <span class="category-title">{{ group.title }}</span>
        <span class="category-count">{{ group.items.length }}</span>
      </button>

      <div
        v-show="!isCategoryCollapsed(group.id)"
        class="asset-grid"
        :style="{ '--cols': group.columns }"
      >
        <button
          v-for="item in group.items"
          :key="item.key"
          type="button"
          class="asset-item"
          :class="{ 'is-dragging-source': assetDrag.state.value.active && assetDrag.state.value.kind === item.key }"
          :aria-label="`添加${ghostAssetName(item)}`"
          :title="`${ghostAssetName(item)}：拖到画布，或点击添加到画布中间`"
          :disabled="structureBusy"
          @pointerdown="onAssetPointerDown(item, $event)"
          @click="insert(item.key)"
        >
          <img
            v-if="!item.glyph && !item.shapePreset && resolveActorIconUrls(item.key)?.[0]"
            class="asset-icon"
            :src="resolveActorIconUrls(item.key)?.[0]"
            :alt="ghostAssetName(item)"
            loading="lazy"
            draggable="false"
          />
          <ShapePresetIcon v-else-if="item.shapePreset" :preset-key="item.key" :size="28" class="asset-icon" />
          <span v-else-if="!item.glyph" class="asset-unavailable" title="图标加载失败">{{ shortAssetName(item) }}</span>
          <svg v-else-if="item.glyph === 'waymark'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
            <path d="M20 7 L33 20 L20 33 L7 20 Z" fill="#f59e0b" stroke="#b45309" stroke-width="2" stroke-linejoin="round" />
          </svg>
          <svg v-else-if="item.glyph === 'marker'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="7" fill="#f59e0b" />
          </svg>
          <svg v-else class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
            <text x="20" y="26" text-anchor="middle" font-size="28" font-family="Georgia, serif" font-weight="600" fill="#454155">T</text>
          </svg>
          <span v-if="item.glyph || item.shapePreset || resolveActorIconUrls(item.key)?.[0]" class="asset-name">{{ shortAssetName(item) }}</span>
        </button>
      </div>
    </section>

    <Teleport to="body">
      <div
        v-if="ghostItem"
        class="asset-drag-ghost glass-bar"
        :style="{ left: assetDrag.state.value.clientX + 'px', top: assetDrag.state.value.clientY + 'px' }"
        aria-hidden="true"
      >
        <img
          v-if="!ghostItem.glyph && !ghostItem.shapePreset && resolveActorIconUrls(ghostItem.key)?.[0]"
          class="ghost-icon"
          :src="resolveActorIconUrls(ghostItem.key)?.[0]"
          alt=""
        />
        <ShapePresetIcon v-else-if="ghostItem.shapePreset" :preset-key="ghostItem.key" :size="20" class="ghost-icon" />
        <svg v-else-if="ghostItem.glyph === 'waymark'" class="ghost-icon" viewBox="0 0 40 40">
          <path d="M20 7 L33 20 L20 33 L7 20 Z" fill="#f59e0b" stroke="#b45309" stroke-width="2" stroke-linejoin="round" />
        </svg>
        <svg v-else-if="ghostItem.glyph === 'marker'" class="ghost-icon" viewBox="0 0 40 40">
          <circle cx="20" cy="20" r="7" fill="#f59e0b" />
        </svg>
        <svg v-else class="ghost-icon" viewBox="0 0 40 40">
          <text x="20" y="26" text-anchor="middle" font-size="28" font-family="Georgia, serif" font-weight="600" fill="#454155">T</text>
        </svg>
        <span class="ghost-label">{{ ghostAssetName(ghostItem) }}</span>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.asset-panel { padding: var(--panel-body-padding); display: flex; flex-direction: column; gap: 6px; }
.panel-search { position: relative; display: flex; align-items: center; }
.panel-search-input {
  width: 100%;
  height: 26px;
  padding: 0 24px 0 8px;
  border: 1px solid var(--paper-border);
  border-radius: 7px;
  background: rgba(255, 254, 249, 0.78);
  font-size: 11.5px;
  color: var(--text);
}
.panel-search-input:focus { outline: 2px solid rgba(15, 118, 110, 0.24); border-color: var(--accent); background: #fffef9; }
.panel-search-input::-webkit-search-cancel-button { display: none; }
.panel-search-clear {
  position: absolute;
  right: 4px;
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
.panel-search-clear:hover { background: rgba(60, 50, 41, 0.08); color: var(--text); }
.search-count { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
.asset-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 18px 8px;
  font-size: 12px;
  color: var(--muted);
}
.asset-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 0 2px 2px; }
.asset-hint { font-size: 11px; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.collapse-all-btn {
  flex: none;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--muted);
  font-size: 11px;
  padding: 2px 5px;
  cursor: pointer;
  white-space: nowrap;
}
.collapse-all-btn:hover { background: rgba(60, 50, 41, 0.08); color: var(--text); }

.asset-category {
  border: 1px solid var(--paper-border);
  border-radius: 10px;
  background: var(--paper-bg-soft);
  overflow: hidden;
}
.category-head {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  height: 28px;
  padding: 0 8px 0 6px;
  border: 0;
  background: transparent;
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  text-align: left;
  user-select: none;
}
.category-head:hover { background: rgba(60, 50, 41, 0.05); }
.category-arrow {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  font-size: 11px;
  color: var(--muted);
  transition: transform 0.14s ease;
  flex: none;
}
.category-arrow.collapsed { transform: rotate(-90deg); }
.category-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.category-count {
  flex: none;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.asset-grid {
  display: grid;
  grid-template-columns: repeat(var(--cols, 5), minmax(0, 1fr));
  gap: 2px;
  padding: 4px 5px 6px;
  border-top: 1px solid rgba(164, 152, 134, 0.18);
  background: rgba(255, 254, 249, 0.35);
}
.asset-item {
  display: grid;
  justify-items: center;
  gap: 2px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  padding: 4px 1px 3px;
  font-size: 11px;
  cursor: grab;
  overflow-wrap: anywhere;
  user-select: none;
}
.asset-item:hover { background: var(--accent-soft); border-color: var(--accent-border); }
.asset-item.is-dragging-source { opacity: 0.45; }
.asset-item:disabled { opacity: .5; }
.asset-icon { width: 28px; height: 28px; object-fit: contain; transition: transform .15s; }
.asset-unavailable { grid-row: 1 / 3; display: grid; place-items: center; min-height: 46px; color: var(--muted); }
.asset-item:hover .asset-icon { transform: translateY(-2px); }
.asset-icon, .asset-name { pointer-events: none; }
.asset-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.25; }

.asset-drag-ghost {
  position: fixed;
  z-index: 9500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px 5px 7px;
  transform: translate(-50%, -50%);
  pointer-events: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  box-shadow: 0 12px 28px rgba(46, 36, 24, 0.22), 0 2px 6px rgba(46, 36, 24, 0.12);
}
.ghost-icon {
  width: 24px;
  height: 24px;
  object-fit: contain;
  flex: none;
}
.ghost-label {
  white-space: nowrap;
}
@media (max-width: 920px) {
  .asset-grid { grid-template-columns: repeat(auto-fill, minmax(54px, 1fr)); }
}
</style>
