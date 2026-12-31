<script setup lang="ts">
import { provide, ref, watch } from "vue";
import { navigate } from "../navigation";
import { editorKey } from "../composables/editorContext";
import { useEditor } from "../composables/useEditor";
import UiIcon from "../components/UiIcon.vue";
import EditorHeader from "../components/EditorHeader.vue";
import ObjectListPanel from "../components/ObjectListPanel.vue";
import AssetPanel from "../components/AssetPanel.vue";
import ObjectPropertiesPanel from "../components/ObjectPropertiesPanel.vue";
import CanvasPanel from "../components/CanvasPanel.vue";
import KeyframePanel from "../components/KeyframePanel.vue";
import StepPanel from "../components/StepPanel.vue";
import ArenaSettingsPanel from "../components/ArenaSettingsPanel.vue";

const props = defineProps<{ id: string }>();

const editor = useEditor(props.id);
provide(editorKey, editor);

const tabs = [
  { id: "canvas", label: "画布", icon: "cursor" },
  { id: "objects", label: "素材", icon: "elements" },
  { id: "props", label: "属性", icon: "settings" },
  { id: "keyframes", label: "关键帧", icon: "frame" },
  { id: "steps", label: "步骤", icon: "steps" },
] as const;
const inspectorTabs = [
  { id: "props", label: "属性" },
  { id: "arena", label: "场地" },
  { id: "keyframes", label: "关键帧" },
  { id: "steps", label: "步骤" },
] as const;
type Tab = (typeof tabs)[number]["id"] | "arena";
const active = ref<Tab>("canvas");
const focused = ref(false);
const confirmDialog = ref<HTMLDialogElement>();
const inspector = ref<HTMLElement>();

const {
  selectedObjectId,
  pendingDelete,
  confirmDelete,
  cancelDelete,
  fatalError,
  loadingStage,
  ready,
  scene,
  uiError,
  issues,
  downloadDraft,
  recoverToValid,
} = editor;

watch(pendingDelete, (pending) => {
  if (pending) confirmDialog.value?.showModal();
  else confirmDialog.value?.close();
}, { flush: "post" });

watch(selectedObjectId, (id) => {
  if (id && active.value !== "canvas" && !window.matchMedia("(max-width: 920px)").matches) active.value = "props";
});
watch(active, (tab) => {
  inspector.value?.scrollTo(0, 0);
  if (tab !== "canvas" && window.matchMedia("(max-width: 920px)").matches) editor.path.finish();
});
watch(() => editor.path.editing, (editing) => {
  if (editing) active.value = "canvas";
});
</script>

<template>
  <main class="editor-page" :class="{ focused }">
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

      <p v-if="uiError" class="alert" role="alert">{{ uiError }}</p>
      <div v-if="issues.length" class="alert" role="alert">
        当前草稿未通过校验，画面保留上一次有效结果。恢复会覆盖草稿，建议先下载备份。
        <ul>
          <li v-for="(issue, index) in issues.slice(0, 5)" :key="index">{{ issue.message }}</li>
        </ul>
        <div class="row" style="margin-top: 8px; gap: 8px;">
          <button class="btn small" type="button" @click="downloadDraft">下载当前草稿</button>
          <button class="btn small primary" type="button" @click="recoverToValid">恢复为已校验版本</button>
        </div>
      </div>

      <div class="editor-grid" :class="'show-' + active">
        <aside class="side-panel left-panel" aria-label="素材与对象">
          <AssetPanel @added="active = 'canvas'" />
          <ObjectListPanel />
        </aside>
        <CanvasPanel
          :focused="focused"
          @focus-mode="focused = !focused"
          @steps="active = 'steps'; focused = false"
          @keyframes="active = 'keyframes'; focused = false"
        />
        <aside class="side-panel right-panel" aria-label="编辑属性">
          <div class="inspector-tabs">
            <button v-for="tab in inspectorTabs" :key="tab.id" type="button"
              class="tab-btn" :aria-pressed="active === tab.id || (tab.id === 'props' && (active === 'canvas' || active === 'objects'))"
              @click="active = tab.id">{{ tab.label }}</button>
          </div>
          <div ref="inspector" class="inspector">
            <ArenaSettingsPanel v-if="active === 'arena'" />
            <KeyframePanel v-else-if="active === 'keyframes'" />
            <StepPanel v-else-if="active === 'steps'" />
            <ObjectPropertiesPanel v-else-if="selectedObjectId" />
            <div v-else class="empty-inspector">
              <div class="empty muted"><UiIcon name="cursor" :size="26" /><p>选择场地或列表中的对象以编辑属性</p></div>
              <ArenaSettingsPanel />
            </div>
          </div>
        </aside>
      </div>
      <nav class="mobile-tabs" aria-label="编辑器面板">
        <button v-for="tab in tabs" :key="tab.id" type="button" class="tab-btn" :aria-pressed="active === tab.id" @click="active = tab.id">
          <UiIcon :name="tab.icon" />{{ tab.label }}
        </button>
      </nav>
      <dialog ref="confirmDialog" @cancel="cancelDelete" aria-labelledby="delete-title">
        <h2 id="delete-title">删除「{{ pendingDelete?.label }}」？</h2>
        <p class="muted">此操作无法撤销{{ editor.localMode ? '。' : '，也会影响其他协作者。' }}</p>
        <div class="row">
          <button class="btn" autofocus @click="cancelDelete">取消</button>
          <button class="btn danger" @click="confirmDelete">确认删除</button>
        </div>
      </dialog>
    </template>
  </main>
</template>

<style scoped>
.panel { padding: 20px 22px; }
.error-card, .loading-card { max-width: 620px; margin: 30px auto; }
.editor-page { display: flex; flex-direction: column; height: 100dvh; overflow: hidden; }
.editor-page > .alert { flex: none; margin: 0; max-height: 105px; overflow: auto; }
.editor-grid { display: grid; grid-template-columns: clamp(236px, 19vw, 302px) minmax(0, 1fr) clamp(272px, 21vw, 338px); grid-template-rows: minmax(0, 1fr); flex: 1; min-height: 0; }
.side-panel { min-width: 0; min-height: 0; background: var(--surface); }
.left-panel { overflow: auto; overscroll-behavior: contain; border-right: 1px solid var(--border); }
.right-panel { display: flex; flex-direction: column; border-left: 1px solid var(--border); }
.inspector-tabs { display: flex; padding: 0 12px; border-bottom: 1px solid var(--border); gap: 18px; }
.inspector { overflow: auto; overscroll-behavior: contain; padding: 15px; }
.tab-btn { border: 0; background: none; padding: 0 5px; height: 46px; font-size: 14px; cursor: pointer; color: var(--muted); }
.tab-btn:hover { color: var(--accent); }
.tab-btn[aria-pressed=true] { color: var(--accent-strong); box-shadow: inset 0 -3px var(--accent); font-weight: 600; }
.empty { padding: 28px 10px 18px; text-align: center; }
.empty-inspector { display: flex; flex-direction: column; gap: 12px; }
.mobile-tabs { display: none; }
dialog { max-width: min(91vw, 440px); border-radius: var(--radius); border: 1px solid var(--border); color: var(--text); background: var(--surface); padding: 22px; overflow-wrap: anywhere; }
dialog p { margin: 12px 0 20px; }
dialog .row { justify-content: flex-end; }
dialog::backdrop { background: #271d1855; }
@media (min-width: 921px) {
  .focused .side-panel { display: none; }
  .focused .editor-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 920px) {
  .editor-grid { grid-template-columns: minmax(0, 1fr); }
  .mobile-tabs { display: flex; border-top: 1px solid var(--border); background: var(--surface); padding-bottom: env(safe-area-inset-bottom); }
  .tab-btn { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 12px; gap: 3px; height: 54px; }
  .tab-btn[aria-pressed=true] { box-shadow: inset 0 3px var(--accent); }
  .editor-grid:not(.show-objects) .left-panel, .editor-grid:not(.show-canvas) :deep(.canvas-column),
  .show-objects .right-panel, .show-canvas .right-panel, .inspector-tabs { display: none; }
  .inspector { padding: 16px max(16px, (100vw - 560px) / 2); }
}
@media (max-height: 500px) {
  .tab-btn { flex-direction: row; height: 34px; }
}
</style>
