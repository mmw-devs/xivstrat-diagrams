<script setup lang="ts">
import { computed } from "vue";
import { resolveBackgroundUrl } from "../assets";
import { useEditorContext } from "../composables/editorContext";
import NumberStepper from "./NumberStepper.vue";
import PanelBox from "./PanelBox.vue";

defineProps<{ embedded?: boolean }>();

const {
  scene,
  setArenaBackground,
  setArenaMetersPerUnit,
  onArenaBackgroundChange,
} = useEditorContext();

const assetId = computed(() => scene.value?.arena.background?.assetId ?? "");
const resolvedUrl = computed(() => resolveBackgroundUrl(assetId.value));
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
      </label>

      <p v-if="assetId && resolvedUrl" class="muted bg-hint">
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
      </label>

      <p v-if="assetId && resolvedUrl" class="muted bg-hint">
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
.bg-hint { font-size: 12px; line-height: 1.5; }
.bg-hint.warn { color: #9a5400; }
</style>
