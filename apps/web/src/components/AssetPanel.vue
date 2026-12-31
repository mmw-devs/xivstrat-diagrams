<script setup lang="ts">
import { ACTOR_ROLE_OPTIONS, resolveActorIconUrls } from "../assets";
import { ASSET_MIME, type AssetDragPayload } from "../assetDrag";
import { useEditorContext } from "../composables/editorContext";
import PanelBox from "./PanelBox.vue";

const emit = defineEmits<{ added: [] }>();
const { addObjectAt, structureBusy } = useEditorContext();

async function insert(kind: string) {
  if (await addObjectAt(kind)) emit("added");
}

type Glyph = "circle" | "ring" | "sector" | "line" | "text" | "waymark" | "marker";

interface AssetItem {
  key: string;
  label: string;
  glyph?: Glyph;
}

function shortAssetName(item: AssetItem): string {
  if (item.key === "any") return "任意";
  if (item.key.startsWith("waymark-")) return `标点 ${item.key.slice("waymark-".length).toUpperCase()}`;
  return item.label;
}

const roleOrder = ["all", "any", "tank", "healer", "dps", "melee", "ranged", "magic", "ranged-magic"];
const roles: AssetItem[] = ACTOR_ROLE_OPTIONS
  .filter((item) => !["waymark", "marker"].includes(item.value))
  .map((item) => ({ key: item.value, label: item.label }))
  .sort((a, b) => roleOrder.indexOf(a.key) - roleOrder.indexOf(b.key));

const categories: { title: string; items: AssetItem[] }[] = [
  { title: "角色", items: roles.filter((item) => !["boss", "enemy-level1"].includes(item.key)) },
  { title: "敌人与标记", items: [
    ...roles.filter((item) => ["boss", "enemy-level1"].includes(item.key)),
    { key: "waymark", label: "标点", glyph: "waymark" },
    { key: "marker", label: "标记", glyph: "marker" },
  ] },
  { title: "范围与文字", items: [
    { key: "circle", label: "圆形", glyph: "circle" },
    { key: "ring", label: "环形", glyph: "ring" },
    { key: "sector", label: "扇形", glyph: "sector" },
    { key: "line", label: "箭头", glyph: "line" },
    { key: "label", label: "文字", glyph: "text" },
  ] },
];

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
    <div v-for="group in categories" :key="group.title" class="asset-group">
      <h3>{{ group.title }}</h3>
      <div class="asset-grid">
        <button
          v-for="item in group.items"
          :key="item.key"
          type="button"
          class="asset-item"
          :aria-label="`添加${item.label}`"
          :title="`${item.label}：拖到画布，或点击添加到画布中间`"
          draggable="true"
          :disabled="structureBusy"
          @dragstart="onDragStart(item, $event)"
          @click="insert(item.key)"
        >
          <img
            v-if="!item.glyph && resolveActorIconUrls(item.key)?.[0]"
            class="asset-icon"
            :src="resolveActorIconUrls(item.key)?.[0]"
            :alt="item.label"
            loading="lazy"
            draggable="false"
          />
          <span v-else-if="!item.glyph" class="asset-unavailable" title="图标加载失败">{{ item.label }}</span>
          <svg v-else-if="item.glyph === 'circle'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="12" fill="#ffad57" fill-opacity=".36" stroke="#e67c2c" stroke-width="2" />
          </svg>
          <svg v-else-if="item.glyph === 'ring'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="11" fill="none" stroke="#ff9e4c" stroke-width="7" />
          </svg>
          <svg v-else-if="item.glyph === 'sector'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
            <path d="M20 20 L20 4 A16 16 0 0 1 36 20 Z" fill="#ffb462" stroke="#dc6a14" stroke-width="2" />
          </svg>
          <svg v-else-if="item.glyph === 'line'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
            <path d="M6 32 L32 8" stroke="#6253c9" stroke-width="3" stroke-linecap="round" />
            <path d="M24 8 L32 8 L32 16" fill="none" stroke="#6253c9" stroke-width="3" />
          </svg>
          <svg v-else-if="item.glyph === 'waymark'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="11" fill="none" stroke="#bc4387" stroke-width="2.5" />
            <path d="M20 5 V35 M5 20 H35" stroke="#bc4387" stroke-width="2" />
          </svg>
          <svg v-else-if="item.glyph === 'marker'" class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
            <path d="M20 5 L24 16 L35 20 L24 24 L20 35 L16 24 L5 20 L16 16 Z" fill="#eca6d1" stroke="#bc4387" stroke-width="2" />
          </svg>
          <svg v-else class="asset-icon" viewBox="0 0 40 40" aria-hidden="true">
            <text x="20" y="26" text-anchor="middle" font-size="28" font-family="Georgia, serif" font-weight="600" fill="#454155">T</text>
          </svg>
          <span v-if="item.glyph || resolveActorIconUrls(item.key)?.[0]" class="asset-name">{{ shortAssetName(item) }}</span>
        </button>
      </div>
    </div>
  </PanelBox>
</template>

<style scoped>
.asset-panel { border-bottom: 1px solid var(--paper-border); padding: 12px 14px 16px; }
.asset-hint { font-size: 11px; }
.asset-group + .asset-group { margin-top: 10px; }
.asset-group h3 { display: flex; gap: 8px; align-items: center; margin-bottom: 5px; font-size: 12px; color: var(--muted); font-weight: 500; }
.asset-group h3::after { content: ""; height: 1px; background: var(--border); flex: 1; }
.asset-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 2px; }
.asset-item { display: grid; justify-items: center; gap: 3px; border: 1px solid transparent; border-radius: 6px; background: transparent; padding: 4px 0 2px; font-size: 12px; cursor: grab; overflow-wrap: anywhere; }
.asset-item:hover { background: var(--accent-soft); border-color: var(--accent-border); }
.asset-item:disabled { opacity: .5; }
.asset-icon { width: 32px; height: 32px; object-fit: contain; transition: transform .15s; }
.asset-unavailable { grid-row: 1 / 3; display: grid; place-items: center; min-height: 53px; color: var(--muted); }
.asset-item:hover .asset-icon { transform: translateY(-2px); }
.asset-icon, .asset-name { pointer-events: none; }
.asset-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 920px) {
  .asset-grid { grid-template-columns: repeat(auto-fill, minmax(54px, 1fr)); }
}
</style>
