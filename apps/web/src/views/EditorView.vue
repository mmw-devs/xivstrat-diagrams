<script setup lang="ts">
import { provide, ref } from "vue";
import { navigate } from "../navigation";
import { editorKey } from "../composables/editorContext";
import { useEditor } from "../composables/useEditor";
import EditorHeader from "../components/EditorHeader.vue";
import ObjectListPanel from "../components/ObjectListPanel.vue";
import AssetPanel from "../components/AssetPanel.vue";
import ObjectPropertiesPanel from "../components/ObjectPropertiesPanel.vue";
import CanvasPanel from "../components/CanvasPanel.vue";
import KeyframePanel from "../components/KeyframePanel.vue";
import StepPanel from "../components/StepPanel.vue";

const props = defineProps<{ id: string }>();

const editor = useEditor(props.id);
provide(editorKey, editor);

const mobileTabs = [
  { id: "canvas", label: "画布" },
  { id: "objects", label: "素材与对象" },
  { id: "keyframes", label: "关键帧" },
  { id: "steps", label: "步骤" },
] as const;
type MobileTab = (typeof mobileTabs)[number]["id"];
const mobileTab = ref<MobileTab>("canvas");

const {
  fatalError,
  loadingStage,
  ready,
  scene,
  uiError,
  issues,
  downloadDraft,
  recoverToValid,
} = editor;
</script>

<template>
  <main class="page-wide editor-page">
    <div v-if="fatalError" class="card panel error-card">
      <h2>打不开编辑器</h2>
      <p class="alert" style="margin: 12px 0 16px;">{{ fatalError }}</p>
      <button class="btn primary" type="button" @click="navigate('/')">回到首页</button>
    </div>

    <div v-else-if="!ready" class="card panel loading-card">
      <h2>{{ loadingStage }}</h2>
      <p class="muted">正在等待实时房间把场景同步过来。这个页面需要服务端和 WebSocket 都正常运行。</p>
    </div>

    <template v-else-if="scene">
      <EditorHeader />

      <p v-if="uiError" class="alert" style="margin-bottom: 10px;">{{ uiError }}</p>
      <div v-if="issues.length" class="alert" style="margin-bottom: 10px;">
        当前协作草稿未通过校验，界面保持在上一份有效场景。可以先下载草稿，再恢复为已校验版本（恢复会覆盖当前草稿）：
        <ul>
          <li v-for="(issue, index) in issues.slice(0, 5)" :key="index">{{ issue.message }}</li>
        </ul>
        <div class="row" style="margin-top: 8px; gap: 8px;">
          <button class="btn small" type="button" @click="downloadDraft">下载当前草稿</button>
          <button class="btn small primary" type="button" @click="recoverToValid">恢复为已校验版本</button>
        </div>
      </div>

      <div class="mobile-tabs" role="tablist" aria-label="编辑器面板">
        <button
          v-for="tab in mobileTabs"
          :key="tab.id"
          type="button"
          role="tab"
          class="mobile-tab"
          :class="{ active: mobileTab === tab.id }"
          :aria-selected="mobileTab === tab.id"
          @click="mobileTab = tab.id"
        >{{ tab.label }}</button>
      </div>

      <div class="editor-grid" :class="`mobile-${mobileTab}`">
        <!-- 左侧：素材、对象列表与属性 -->
        <aside class="card side-panel left-panel">
          <AssetPanel />
          <ObjectListPanel />
          <ObjectPropertiesPanel />
        </aside>

        <!-- 中间：画布与时间轴 -->
        <CanvasPanel />

        <!-- 右侧：关键帧与步骤 -->
        <aside class="card side-panel right-panel">
          <div class="keyframe-section"><KeyframePanel /></div>
          <div class="step-section"><StepPanel /></div>
        </aside>
      </div>
    </template>
  </main>
</template>

<style scoped>
.panel { padding: 20px 22px; }
.error-card, .loading-card { max-width: 620px; margin: 30px auto; }
.editor-page { width: 100%; display: flex; flex-direction: column; gap: 10px; padding: 10px 12px 12px; flex: 1 1 auto; min-height: 0; overflow: hidden; }
.editor-page > :deep(.editor-head) { flex: 0 0 auto; }
.editor-page > .alert { flex: 0 0 auto; margin: 0; max-height: 110px; overflow: auto; }
.editor-grid {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr) 300px;
  grid-template-rows: minmax(0, 1fr);
  gap: 10px;
  align-items: stretch;
  flex: 1 1 auto;
  min-height: 0;
}
.side-panel { padding: 12px; min-height: 0; overflow: auto; overscroll-behavior: contain; }
.right-panel { display: flex; flex-direction: column; gap: 12px; }
.right-panel .keyframe-section,
.right-panel .step-section { flex: 0 0 auto; }
.mobile-tabs { display: none; }
@media (max-width: 1250px) {
  .editor-grid { grid-template-columns: 220px minmax(0, 1fr) 250px; }
}
@media (max-width: 980px) {
  .editor-page { display: block; padding: 16px 16px 32px; overflow: visible; }
  .editor-page > .alert { margin-bottom: 10px; }
  .mobile-tabs { display: flex; gap: 6px; overflow-x: auto; margin-bottom: 10px; padding-bottom: 2px; }
  .mobile-tab { flex: 1 0 auto; border: 1px solid var(--border); background: var(--surface); border-radius: 8px; padding: 6px 12px; font-size: 13px; cursor: pointer; white-space: nowrap; }
  .mobile-tab.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); font-weight: 600; }
  .editor-grid { display: block; }
  .editor-grid .left-panel,
  .editor-grid .right-panel,
  .editor-grid :deep(.canvas-column) { display: none; position: static; max-height: none; }
  .editor-grid.mobile-objects .left-panel { display: block; }
  .editor-grid.mobile-canvas :deep(.canvas-column) { display: flex; }
  .editor-grid.mobile-keyframes .right-panel,
  .editor-grid.mobile-steps .right-panel { display: flex; gap: 0; }
  .editor-grid.mobile-keyframes .step-section { display: none; }
  .editor-grid.mobile-steps .keyframe-section { display: none; }
}
</style>
