<script setup lang="ts">
import { computed, ref } from "vue";
import { ACTOR_ROLE_OPTIONS, resolveActorIconUrls } from "../assets";
import { ASSET_MIME, type AssetDragPayload } from "../assetDrag";
import { useEditorContext } from "../composables/editorContext";
import PanelBox from "./PanelBox.vue";

const editor = useEditorContext();
const { addObjectAt, structureBusy } = editor;

type Glyph = "circle" | "ring" | "sector" | "line" | "text" | "waymark" | "marker";

interface AssetItem {
  key: string;
  label: string;
  iconUrl?: string;
  glyph?: Glyph;
  tone?: string;
}

interface AssetCategory {
  id: string;
  title: string;
  items: AssetItem[];
}

const roleItems: AssetItem[] = ACTOR_ROLE_OPTIONS.filter(
  (option) => option.value !== "waymark" && option.value !== "marker",
).map((option) => ({
  key: option.value,
  label: option.label,
  iconUrl: resolveActorIconUrls(option.value)?.[0],
}));

const markItems: AssetItem[] = [
  { key: "waymark", label: "标点", glyph: "waymark" },
  { key: "marker", label: "标记", glyph: "marker" },
];

const shapeItems: AssetItem[] = [
  { key: "circle", label: "圆形", glyph: "circle" },
  { key: "ring", label: "环形", glyph: "ring" },
  { key: "sector", label: "扇形", glyph: "sector" },
  { key: "line", label: "线段（带箭头）", glyph: "line" },
];

const textItems: AssetItem[] = [{ key: "label", label: "文字", glyph: "text" }];

const categories = computed<AssetCategory[]>(() => [
  { id: "role", title: "角色", items: roleItems },
  { id: "mark", title: "标点", items: markItems },
  { id: "shape", title: "图元", items: shapeItems },
  { id: "text", title: "文字", items: textItems },
]);

const activeCategory = ref("role");
const currentItems = computed(
  () => categories.value.find((category) => category.id === activeCategory.value)?.items ?? [],
);

function onDragStart(item: AssetItem, event: DragEvent): void {
  if (structureBusy.value) {
    event.preventDefault();
    return;
  }
  const payload: AssetDragPayload = { kind: item.key };
  event.dataTransfer?.setData(ASSET_MIME, JSON.stringify(payload));
  event.dataTransfer?.setData("text/plain", item.label);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
}
</script>

<template>
  <PanelBox title="素材" class="asset-panel">
    <template #actions>
      <span class="muted asset-hint">拖到画布，或点击放到中间</span>
    </template>
    <div class="asset-tabs" role="tablist" aria-label="素材分类">
      <button
        v-for="category in categories"
        :key="category.id"
        type="button"
        role="tab"
        class="asset-tab"
        :class="{ active: activeCategory === category.id }"
        :aria-selected="activeCategory === category.id"
        @click="activeCategory = category.id"
      >{{ category.title }}</button>
    </div>
    <div class="asset-grid">
      <button
        v-for="item in currentItems"
        :key="item.key"
        type="button"
        class="asset-item"
        :class="{ 'has-icon': !!item.iconUrl }"
        :title="`${item.label}：拖到画布，或点击添加到画布中间`"
        draggable="true"
        :disabled="structureBusy"
        @dragstart="onDragStart(item, $event)"
        @click="addObjectAt(item.key)"
      >
        <img
          v-if="item.iconUrl"
          class="asset-icon"
          :src="item.iconUrl"
          :alt="item.label"
          loading="lazy"
          draggable="false"
        />
        <svg v-else-if="item.glyph === 'circle'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="12" fill="#dbeafe" stroke="#2563eb" stroke-width="2" />
        </svg>
        <svg v-else-if="item.glyph === 'ring'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="14" fill="none" stroke="#2563eb" stroke-width="4" />
        </svg>
        <svg v-else-if="item.glyph === 'sector'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
          <path d="M20 20 L20 4 A16 16 0 0 1 36 20 Z" fill="#fde68a" stroke="#d97706" stroke-width="2" />
        </svg>
        <svg v-else-if="item.glyph === 'line'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
          <path d="M6 32 L32 8" stroke="#2563eb" stroke-width="3" stroke-linecap="round" />
          <path d="M24 8 L32 8 L32 16" fill="none" stroke="#2563eb" stroke-width="3" />
        </svg>
        <svg v-else-if="item.glyph === 'waymark'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="11" fill="none" stroke="#b45309" stroke-width="2.5" />
          <path d="M20 5 V35 M5 20 H35" stroke="#b45309" stroke-width="2" />
        </svg>
        <svg v-else-if="item.glyph === 'marker'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
          <path d="M20 5 L24 16 L35 20 L24 24 L20 35 L16 24 L5 20 L16 16 Z" fill="#fef3c7" stroke="#b45309" stroke-width="2" />
        </svg>
        <svg v-else class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
          <text x="20" y="26" text-anchor="middle" font-size="18" font-weight="600" fill="#334155">文</text>
        </svg>
        <span class="asset-name">{{ item.label }}</span>
      </button>
    </div>
  </PanelBox>
</template>

<style scoped>
.asset-panel { border-bottom: 1px solid var(--border); padding-bottom: 12px; margin-bottom: 12px; }
.asset-hint { font-size: 11px; }
.asset-tabs { display: flex; gap: 4px; margin-bottom: 8px; flex-wrap: wrap; }
.asset-tab { border: 1px solid var(--border); background: var(--surface); border-radius: 999px; padding: 2px 10px; font-size: 12px; cursor: pointer; }
.asset-tab.active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-strong); font-weight: 600; }
.asset-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.asset-item { display: flex; flex-direction: column; align-items: center; gap: 4px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); padding: 6px 4px; cursor: grab; font-size: 11px; color: inherit; }
.asset-item:hover { border-color: #9db4d6; }
.asset-item:disabled { opacity: 0.5; cursor: not-allowed; }
.asset-icon { width: 32px; height: 32px; object-fit: contain; pointer-events: none; }
.asset-name { width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: center; }
</style>
