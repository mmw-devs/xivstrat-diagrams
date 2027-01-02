<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { resolveBackgroundUrl } from "../assets";
import { useEditorContext } from "../composables/editorContext";
import { useEditorHost } from "../platform/host";
import { hasLocalAssetPrefix, isLocalAssetId } from "../platform/localAssets";
import NumberStepper from "./NumberStepper.vue";
import PanelBox from "./PanelBox.vue";

defineProps<{ embedded?: boolean }>();

const host = useEditorHost();
const {
  scene,
  isLite,
  setArenaBackground,
  setArenaMetersPerUnit,
  onArenaBackgroundChange,
} = useEditorContext();

const picking = ref(false);
const pickError = ref("");
const localAvailable = ref<boolean | null>(null);
let checkSeq = 0;

const assetId = computed(() => scene.value?.arena.background?.assetId ?? "");
const hasLocalPrefix = computed(() => hasLocalAssetPrefix(assetId.value));
const isValidLocalId = computed(() => isLocalAssetId(assetId.value));
const resolvedUrl = computed(() => resolveBackgroundUrl(assetId.value));

watch(
  assetId,
  (id) => {
    const seq = ++checkSeq;
    pickError.value = "";
    if (!isLocalAssetId(id) || !host.resolveLocalAssetUrl) {
      localAvailable.value = null;
      return;
    }
    localAvailable.value = null;
    void host.resolveLocalAssetUrl(id).then(
      (url) => {
        if (seq !== checkSeq) return;
        localAvailable.value = Boolean(url);
      },
      () => {
        if (seq !== checkSeq) return;
        localAvailable.value = false;
      },
    );
  },
  { immediate: true },
);

async function pickLocalImage(): Promise<void> {
  if (!host.pickLocalBackground || picking.value) return;
  picking.value = true;
  pickError.value = "";
  try {
    const nextId = await host.pickLocalBackground();
    if (nextId) {
      setArenaBackground(nextId);
    }
  } catch (err) {
    pickError.value =
      err instanceof Error && err.message
        ? err.message
        : typeof err === "string" && err.trim()
          ? err.trim()
          : "导入本地背景图失败";
  } finally {
    picking.value = false;
  }
}
</script>

<template>
  <div v-if="scene && embedded" class="arena-embedded">
    <div class="arena-body">
      <div class="field-row">
        <span class="lbl">逻辑尺寸</span>
        <span class="mono">{{ scene.arena.width }} × {{ scene.arena.height }}</span>
      </div>

      <label class="field">
        背景图（素材路径或完整 URL）
        <div class="row bg-row">
          <input
            class="input mono"
            type="text"
            maxlength="120"
            :value="assetId"
            placeholder="例如 arenas/m5s-p2.webp"
            @change="onArenaBackgroundChange"
          />
          <button
            v-if="assetId"
            class="btn small"
            type="button"
            @click="setArenaBackground('')"
          >清除</button>
        </div>
        <div v-if="host.pickLocalBackground" class="row bg-local-row">
          <button
            class="btn small"
            type="button"
            :disabled="picking"
            @click="pickLocalImage"
          >{{ picking ? "正在导入…" : "选择本地图片" }}</button>
          <span class="muted bg-hint">PNG / WebP / JPG，最大 10 MB</span>
        </div>
      </label>

      <p v-if="pickError" class="muted bg-hint warn" role="alert">{{ pickError }}</p>
      <p v-if="hasLocalPrefix && !isLite" class="muted bg-hint warn">
        该背景图为桌面端本地素材，仅存于创建者本机，Web 版已自动回退为默认场地底图。
      </p>
      <p v-else-if="isValidLocalId && isLite && localAvailable === true" class="muted bg-hint">
        已关联本地背景图（离线可用，可导出 PNG/GIF）。
      </p>
      <p v-else-if="isValidLocalId && isLite && localAvailable === false" class="muted bg-hint warn">
        本机未找到该本地背景图，可点击「选择本地图片」重新指定。
      </p>
      <p v-else-if="assetId && resolvedUrl" class="muted bg-hint">
        当前解析地址：<span class="mono">{{ resolvedUrl }}</span>（加载失败时自动回退默认场地底图）
      </p>
      <p v-else-if="assetId" class="muted bg-hint warn">
        该背景图当前不可用，已回退默认场地底图；恢复联网后自动重试。
      </p>
      <p v-else class="muted bg-hint">
        未设置时使用默认场地网格。相对路径会自动拼接素材仓库基址。
      </p>

      <label class="field">
        比例尺（米 / 逻辑单位）
        <NumberStepper
          :value="scene.arena.metersPerUnit ?? ''"
          :min="0.01"
          :step="0.5"
          placeholder="可选"
          @change="setArenaMetersPerUnit($event)"
        />
      </label>
    </div>
  </div>
  <PanelBox v-else-if="scene" title="场地与背景" class="arena-panel">
    <div class="arena-body">
      <div class="field-row">
        <span class="lbl">逻辑尺寸</span>
        <span class="mono">{{ scene.arena.width }} × {{ scene.arena.height }}</span>
      </div>

      <label class="field">
        背景图（素材路径或完整 URL）
        <div class="row bg-row">
          <input
            class="input mono"
            type="text"
            maxlength="120"
            :value="assetId"
            placeholder="例如 arenas/m5s-p2.webp"
            @change="onArenaBackgroundChange"
          />
          <button
            v-if="assetId"
            class="btn small"
            type="button"
            @click="setArenaBackground('')"
          >清除</button>
        </div>
        <div v-if="host.pickLocalBackground" class="row bg-local-row">
          <button
            class="btn small"
            type="button"
            :disabled="picking"
            @click="pickLocalImage"
          >{{ picking ? "正在导入…" : "选择本地图片" }}</button>
          <span class="muted bg-hint">PNG / WebP / JPG，最大 10 MB</span>
        </div>
      </label>

      <p v-if="pickError" class="muted bg-hint warn" role="alert">{{ pickError }}</p>
      <p v-if="hasLocalPrefix && !isLite" class="muted bg-hint warn">
        该背景图为桌面端本地素材，仅存于创建者本机，Web 版已自动回退为默认场地底图。
      </p>
      <p v-else-if="isValidLocalId && isLite && localAvailable === true" class="muted bg-hint">
        已关联本地背景图（离线可用，可导出 PNG/GIF）。
      </p>
      <p v-else-if="isValidLocalId && isLite && localAvailable === false" class="muted bg-hint warn">
        本机未找到该本地背景图，可点击「选择本地图片」重新指定。
      </p>
      <p v-else-if="assetId && resolvedUrl" class="muted bg-hint">
        当前解析地址：<span class="mono">{{ resolvedUrl }}</span>（加载失败时自动回退默认场地底图）
      </p>
      <p v-else-if="assetId" class="muted bg-hint warn">
        该背景图当前不可用，已回退默认场地底图；恢复联网后自动重试。
      </p>
      <p v-else class="muted bg-hint">
        未设置时使用默认场地网格。相对路径会自动拼接素材仓库基址。
      </p>

      <label class="field">
        比例尺（米 / 逻辑单位）
        <NumberStepper
          :value="scene.arena.metersPerUnit ?? ''"
          :min="0.01"
          :step="0.5"
          placeholder="可选"
          @change="setArenaMetersPerUnit($event)"
        />
      </label>
    </div>
  </PanelBox>
</template>

<style scoped>
.arena-embedded { padding-top: 2px; }
.arena-body { display: flex; flex-direction: column; gap: 12px; }
.bg-row { flex-wrap: nowrap; gap: 6px; }
.bg-row .input { flex: 1; }
.bg-local-row { flex-wrap: nowrap; gap: 8px; margin-top: 6px; }
.bg-hint { font-size: 12px; line-height: 1.5; }
.bg-hint.warn { color: #9a5400; }
</style>
