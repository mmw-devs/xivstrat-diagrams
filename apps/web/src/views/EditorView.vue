<script setup lang="ts">
import { onBeforeUnmount, onMounted, provide, ref, watch } from "vue";
import { navigate } from "../navigation";
import { editorKey } from "../composables/editorContext";
import { useEditor } from "../composables/useEditor";
import UiIcon from "../components/UiIcon.vue";
import EditorHeader from "../components/EditorHeader.vue";
import ObjectListPanel from "../components/ObjectListPanel.vue";
import AssetPanel from "../components/AssetPanel.vue";
import ObjectPropertiesPanel from "../components/ObjectPropertiesPanel.vue";
import CanvasPanel from "../components/CanvasPanel.vue";
import ArenaSettingsPanel from "../components/ArenaSettingsPanel.vue";
import ContextMenu from "../components/ContextMenu.vue";

const props = defineProps<{ id: string }>();

const editor = useEditor(props.id);
provide(editorKey, editor);

const tabs = [
  { id: "canvas", label: "画布", icon: "cursor" },
  { id: "objects", label: "素材", icon: "elements" },
  { id: "props", label: "属性", icon: "settings" },
  { id: "arena", label: "场地", icon: "grid" },
] as const;
const inspectorTabs = [
  { id: "props", label: "属性" },
  { id: "arena", label: "场地" },
] as const;
type Tab = (typeof tabs)[number]["id"];
const active = ref<Tab>("canvas");
const focused = ref(false);
const confirmDialog = ref<HTMLDialogElement>();
const inspector = ref<HTMLElement>();
const workspaceRef = ref<HTMLElement>();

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
  floatingPanels,
  contextMenu,
} = editor;

function onWindowResize(): void {
  floatingPanels.reclampAllPanels(workspaceRef.value ?? null);
}

onMounted(() => {
  window.addEventListener("resize", onWindowResize);
});

onBeforeUnmount(() => {
  window.removeEventListener("resize", onWindowResize);
});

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

      <div ref="workspaceRef" class="editor-workspace" :class="'show-' + active">
        <CanvasPanel
          :focused="focused"
          @focus-mode="focused = !focused"
        />
        <aside
          class="side-panel left-panel glass-surface"
          :class="{
            'is-dragging-panel': floatingPanels.draggingId.value === 'assets',
            'is-collapsed': floatingPanels.collapsed.value.assets,
          }"
          :style="floatingPanels.panelStyle('assets')"
          data-panel-id="assets"
          aria-label="素材与对象"
          @pointerdown.capture="floatingPanels.bringToFront('assets')"
        >
          <div
            class="floating-panel-head"
            data-panel-handle="assets"
            title="拖动移动面板，双击归位"
            @pointerdown="floatingPanels.startPanelDrag('assets', $event, { onDragStart: contextMenu.closeMenu })"
            @dblclick="floatingPanels.resetPanel('assets')"
          >
            <span class="panel-grip" aria-hidden="true"></span>
            <span class="floating-panel-title grow">素材与对象</span>
            <button
              type="button"
              class="panel-collapse-btn"
              :title="floatingPanels.collapsed.value.assets ? '展开面板' : '折叠面板'"
              :aria-label="floatingPanels.collapsed.value.assets ? '展开素材与对象面板' : '折叠素材与对象面板'"
              :aria-expanded="!floatingPanels.collapsed.value.assets"
              @click.stop="floatingPanels.toggleCollapsed('assets')"
            >
              <UiIcon name="down" :size="14" :class="{ 'is-rotated': floatingPanels.collapsed.value.assets }" />
            </button>
          </div>
          <div class="side-panel-scroll">
            <AssetPanel @added="active = 'canvas'" />
            <ObjectListPanel />
          </div>
        </aside>
        <aside
          class="side-panel right-panel glass-surface"
          :class="{
            'is-dragging-panel': floatingPanels.draggingId.value === 'inspector',
            'is-collapsed': floatingPanels.collapsed.value.inspector,
          }"
          :style="floatingPanels.panelStyle('inspector')"
          data-panel-id="inspector"
          aria-label="编辑属性"
          @pointerdown.capture="floatingPanels.bringToFront('inspector')"
        >
          <div
            class="inspector-tabs"
            data-panel-handle="inspector"
            title="拖动移动面板，双击归位"
            @pointerdown="floatingPanels.startPanelDrag('inspector', $event, { onDragStart: contextMenu.closeMenu })"
            @dblclick="floatingPanels.resetPanel('inspector')"
          >
            <span class="panel-grip" aria-hidden="true"></span>
            <button v-for="tab in inspectorTabs" :key="tab.id" type="button"
              class="tab-btn" :aria-pressed="active === tab.id || (tab.id === 'props' && (active === 'canvas' || active === 'objects'))"
              @click="active = tab.id">{{ tab.label }}</button>
            <span class="spacer"></span>
            <button
              type="button"
              class="panel-collapse-btn"
              :title="floatingPanels.collapsed.value.inspector ? '展开面板' : '折叠面板'"
              :aria-label="floatingPanels.collapsed.value.inspector ? '展开属性面板' : '折叠属性面板'"
              :aria-expanded="!floatingPanels.collapsed.value.inspector"
              @click.stop="floatingPanels.toggleCollapsed('inspector')"
            >
              <UiIcon name="down" :size="14" :class="{ 'is-rotated': floatingPanels.collapsed.value.inspector }" />
            </button>
          </div>
          <div ref="inspector" class="inspector">
            <ArenaSettingsPanel v-if="active === 'arena'" />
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
      <ContextMenu />
    </template>
  </main>
</template>

<style scoped>
.panel { padding: 20px 22px; }
.error-card, .loading-card { max-width: 620px; margin: 30px auto; }
.editor-page {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100dvh;
  overflow: hidden;
  background-color: #ebe5d6;
  background-image:
    radial-gradient(ellipse 75% 65% at 50% 42%, rgba(255, 252, 242, 0.72), transparent 72%),
    radial-gradient(rgba(116, 102, 82, 0.16) 1px, transparent 1px);
  background-size: 100% 100%, 20px 20px;
}
.editor-page > .alert {
  position: relative;
  z-index: 35;
  flex: none;
  margin: 8px var(--dock-gap) 0;
  border-radius: 12px;
  max-height: 105px;
  overflow: auto;
  box-shadow: var(--paper-shadow-sm);
}
.editor-workspace {
  --dock-left: clamp(244px, 19vw, 298px);
  --dock-right: clamp(268px, 21vw, 330px);
  --dock-top: 62px;
  --dock-bottom: 220px;
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.side-panel {
  position: absolute;
  top: var(--dock-gap);
  max-height: calc(100% - var(--dock-gap) * 2);
  z-index: 20;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.side-panel.is-collapsed .side-panel-scroll,
.side-panel.is-collapsed .inspector {
  display: none;
}
.panel-collapse-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  flex: none;
}
.panel-collapse-btn:hover {
  background: rgba(60, 50, 41, 0.08);
  color: var(--text);
}
.panel-collapse-btn :deep(.is-rotated) {
  transform: rotate(-90deg);
}
.left-panel { left: var(--dock-gap); width: var(--dock-left); }
.right-panel { right: var(--dock-gap); width: var(--dock-right); }
.floating-panel-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  height: 36px;
  padding: 0 14px;
  border-bottom: 1px solid var(--paper-border);
  background: var(--paper-bg-soft);
}
.floating-panel-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
  letter-spacing: 0.02em;
}
.side-panel-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
.inspector-tabs {
  display: flex;
  align-items: center;
  flex: none;
  padding: 0 12px;
  border-bottom: 1px solid var(--paper-border);
  background: var(--paper-bg-soft);
  gap: 14px;
}
.inspector { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 14px; }
.tab-btn { border: 0; background: none; padding: 0 5px; height: 38px; font-size: 13px; cursor: pointer; color: var(--muted); }
.tab-btn:hover { color: var(--accent); }
.tab-btn[aria-pressed=true] { color: var(--accent-strong); box-shadow: inset 0 -2.5px var(--accent); font-weight: 600; }
.empty { padding: 28px 10px 18px; text-align: center; }
.empty-inspector { display: flex; flex-direction: column; gap: 12px; }
.mobile-tabs { display: none; }
dialog {
  max-width: min(91vw, 440px);
  border-radius: var(--paper-radius);
  border: 1px solid var(--paper-border);
  color: var(--text);
  background: var(--paper-bg-strong);
  backdrop-filter: var(--paper-blur);
  -webkit-backdrop-filter: var(--paper-blur);
  box-shadow: var(--paper-shadow);
  padding: 22px;
  overflow-wrap: anywhere;
}
dialog p { margin: 12px 0 20px; }
dialog .row { justify-content: flex-end; }
dialog::backdrop { background: rgba(39, 29, 24, 0.34); backdrop-filter: blur(2px); }
@media (min-width: 921px) {
  .focused .side-panel { display: none; }
  .focused .editor-workspace { --dock-left: 0px; --dock-right: 0px; }
}
@media (min-width: 921px) and (max-height: 680px) {
  .editor-workspace { --dock-top: 56px; --dock-bottom: 190px; }
}
@media (min-width: 921px) and (max-height: 540px) {
  .editor-workspace { --dock-top: 50px; --dock-bottom: 118px; }
}
@media (max-width: 920px) {
  .editor-workspace {
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .side-panel {
    position: static;
    width: auto;
    max-height: none;
    flex: 1;
    margin: 8px 8px 0;
    border-radius: 14px;
    transform: none !important;
  }
  .floating-panel-head .panel-grip,
  .inspector-tabs .panel-grip,
  .panel-collapse-btn { display: none; }
  .side-panel.is-collapsed .side-panel-scroll,
  .side-panel.is-collapsed .inspector { display: block; }
  .mobile-tabs {
    display: flex;
    flex: none;
    margin: 8px;
    border-radius: 14px;
    background: var(--paper-bg-strong);
    backdrop-filter: var(--paper-blur);
    -webkit-backdrop-filter: var(--paper-blur);
    border: 1px solid var(--paper-border);
    box-shadow: var(--paper-shadow-sm);
    padding-bottom: env(safe-area-inset-bottom);
  }
  .tab-btn { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 12px; gap: 3px; height: 50px; }
  .tab-btn[aria-pressed=true] { box-shadow: inset 0 3px var(--accent); }
  .editor-workspace:not(.show-objects) .left-panel,
  .editor-workspace:not(.show-canvas) :deep(.canvas-column),
  .show-objects .right-panel,
  .show-canvas .right-panel,
  .inspector-tabs { display: none; }
  .inspector { padding: 14px max(14px, (100vw - 560px) / 2); }
}
@media (max-height: 500px) {
  .tab-btn { flex-direction: row; height: 34px; }
}
</style>
