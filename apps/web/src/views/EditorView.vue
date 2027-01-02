<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from "vue";
import { validateScene, type Scene } from "@xivstrat/diagram-core";
import { ASSET_MIME } from "../assetDrag";
import { navigate } from "../navigation";
import { useEditorHost } from "../platform/host";
import { normalizeImageExt } from "../platform/localAssets";
import { editorKey } from "../composables/editorContext";
import { useEditor } from "../composables/useEditor";
import UiIcon from "../components/UiIcon.vue";
import EditorHeader from "../components/EditorHeader.vue";
import ObjectListPanel from "../components/ObjectListPanel.vue";
import AssetPanel from "../components/AssetPanel.vue";
import ObjectPropertiesPanel from "../components/ObjectPropertiesPanel.vue";
import CanvasPanel from "../components/CanvasPanel.vue";
import ContextMenu from "../components/ContextMenu.vue";

const props = defineProps<{ id: string }>();

const editor = useEditor(props.id);
provide(editorKey, editor);
const host = useEditorHost();

const pendingDroppedScene = ref<{ scene: Scene; fileName: string } | null>(null);
const externalDragOver = ref(false);

function isExternalFileDrag(event: DragEvent): boolean {
  if (!editor.isLite) return false;
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return types.includes("Files") && !types.includes(ASSET_MIME);
}

function onWorkspaceDragOver(event: DragEvent): void {
  if (!isExternalFileDrag(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  externalDragOver.value = true;
}

function onWorkspaceDragLeave(event: DragEvent): void {
  if (!externalDragOver.value) return;
  if (event.currentTarget === event.target || !event.relatedTarget) {
    externalDragOver.value = false;
  }
}

async function onWorkspaceDrop(event: DragEvent): Promise<void> {
  externalDragOver.value = false;
  if (!isExternalFileDrag(event)) return;
  const file = event.dataTransfer?.files?.[0];
  if (!file) return;
  event.preventDefault();
  const lowerName = file.name.toLowerCase();
  const imageExt = normalizeImageExt(file.name || file.type);

  if (imageExt) {
    if (!host.importLocalBackgroundFile) {
      uiError.value = "当前环境不支持导入本地背景图";
      return;
    }
    try {
      const assetId = await host.importLocalBackgroundFile(file, file.name || file.type);
      editor.setArenaBackground(assetId);
      uiError.value = "";
    } catch (err) {
      uiError.value =
        err instanceof Error && err.message
          ? err.message
          : typeof err === "string" && err.trim()
            ? err.trim()
            : "导入本地背景图失败";
    }
    return;
  }

  if (lowerName.endsWith(".json") || file.type === "application/json") {
    try {
      if (file.size > 5_000_000) throw new Error("场景文件超过 5 MB");
      const parsed = JSON.parse(await file.text()) as unknown;
      const validation = validateScene(parsed);
      if (!validation.ok) {
        uiError.value = `场景文件校验未通过：${validation.issues[0]?.message ?? ""}`;
        return;
      }
      if (editor.isDirty.value) {
        pendingDroppedScene.value = { scene: validation.scene, fileName: file.name };
      } else {
        editor.loadScene(validation.scene, { filePath: null, markClean: true });
      }
    } catch (err) {
      uiError.value = err instanceof SyntaxError ? "拖入的文件不是合法的 JSON" : String(err instanceof Error ? err.message : err);
    }
    return;
  }

  uiError.value = "不支持拖入的文件类型，请拖入 .json 场景文件或 PNG / WebP / JPG 背景图";
}

async function saveAndOpenDropped(): Promise<void> {
  const pending = pendingDroppedScene.value;
  if (!pending) return;
  const saved = await editor.saveCurrentScene();
  if (!saved) return;
  pendingDroppedScene.value = null;
  editor.loadScene(pending.scene, { filePath: null, markClean: true });
}

function replaceWithDropped(): void {
  const pending = pendingDroppedScene.value;
  if (!pending) return;
  pendingDroppedScene.value = null;
  editor.loadScene(pending.scene, { filePath: null, markClean: true });
}

function cancelDropped(): void {
  pendingDroppedScene.value = null;
}

const tabs = [
  { id: "canvas", label: "画布", icon: "cursor" },
  { id: "assets", label: "素材", icon: "elements" },
  { id: "objects", label: "对象", icon: "layers" },
  { id: "props", label: "属性", icon: "settings" },
] as const;
type Tab = (typeof tabs)[number]["id"];
const active = ref<Tab>("canvas");
const focused = ref(false);
const deletePopoverRef = ref<HTMLElement>();
const workspaceRef = ref<HTMLElement>();
const lastPointer = ref<{ x: number; y: number; at: number } | null>(null);
const deletePopoverAnchor = ref<{ x: number; y: number } | null>(null);

const {
  objects,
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

function recordLastPointer(event: PointerEvent): void {
  if (event.button === 0 || event.button === 2) {
    lastPointer.value = { x: event.clientX, y: event.clientY, at: Date.now() };
  }
}

function onDeleteOutsidePointerDown(event: PointerEvent): void {
  if (!pendingDelete.value) return;
  const target = event.target as Node | null;
  if (target && deletePopoverRef.value?.contains(target)) return;
  cancelDelete();
}

const deletePopoverStyle = computed(() => {
  const anchor = deletePopoverAnchor.value;
  if (!anchor) {
    return { left: "50%", top: "120px", transform: "translateX(-50%)" };
  }
  const width = 292;
  const height = 96;
  const margin = 12;
  const maxX = Math.max(margin, window.innerWidth - width - margin);
  const maxY = Math.max(margin, window.innerHeight - height - margin);
  const left = Math.round(Math.max(margin, Math.min(maxX, anchor.x - width / 2)));
  const top = Math.round(Math.max(margin, Math.min(maxY, anchor.y + 12)));
  return { left: `${left}px`, top: `${top}px` };
});

onMounted(() => {
  window.addEventListener("resize", onWindowResize);
  window.addEventListener("pointerdown", recordLastPointer, true);
  window.addEventListener("pointerdown", onDeleteOutsidePointerDown, true);
});

onBeforeUnmount(() => {
  window.removeEventListener("resize", onWindowResize);
  window.removeEventListener("pointerdown", recordLastPointer, true);
  window.removeEventListener("pointerdown", onDeleteOutsidePointerDown, true);
});

watch(pendingDelete, (pending) => {
  if (!pending) {
    deletePopoverAnchor.value = null;
    return;
  }
  const recent = lastPointer.value;
  if (recent && Date.now() - recent.at < 8000) {
    deletePopoverAnchor.value = { x: recent.x, y: recent.y };
  } else {
    deletePopoverAnchor.value = null;
  }
});

watch(active, (tab) => {
  if (tab !== "canvas" && window.matchMedia("(max-width: 920px)").matches) editor.path.finish();
});
watch(() => editor.path.editing, (editing) => {
  if (editing) active.value = "canvas";
});
</script>

<template>
  <main
    class="editor-page"
    :class="{ focused, 'external-file-over': externalDragOver }"
    @dragover="onWorkspaceDragOver"
    @dragleave="onWorkspaceDragLeave"
    @drop="onWorkspaceDrop"
  >
    <div v-if="fatalError" class="card panel error-card">
      <h2>打不开编辑器</h2>
      <p class="alert" style="margin: 12px 0 16px;">{{ fatalError }}</p>
      <button v-if="editor.isLite" class="btn primary" type="button" @click="editor.newBlankScene()">新建空白场景</button>
      <button v-else class="btn primary" type="button" @click="navigate('/')">回到首页</button>
    </div>

    <div v-else-if="!ready" class="card panel loading-card">
      <h2>{{ loadingStage }}</h2>
      <p class="muted">{{ editor.isLite ? "正在准备本地场景与撤销历史…" : "正在等待实时房间把场景同步过来。这个页面需要服务端和 WebSocket 都正常运行。" }}</p>
    </div>

    <template v-else-if="scene">
      <EditorHeader />

      <div v-if="editor.isLite && editor.pendingRecovery.value" class="alert recovery-bar" role="status">
        <span>检测到上次未保存的自动恢复草稿{{ editor.pendingRecovery.value.savedAt ? `（${editor.formatClock(editor.pendingRecovery.value.savedAt)}）` : "" }}。</span>
        <div class="row" style="gap: 8px;">
          <button class="btn small primary" type="button" @click="editor.restoreRecovery()">恢复上次草稿</button>
          <button class="btn small" type="button" @click="editor.dismissRecovery()">忽略</button>
        </div>
      </div>

      <div v-if="editor.isLite && pendingDroppedScene" class="alert recovery-bar" role="alertdialog">
        <span>当前场景有未保存修改，是否替换为拖入的「{{ pendingDroppedScene.fileName }}」？</span>
        <div class="row" style="gap: 8px;">
          <button class="btn small primary" type="button" @click="saveAndOpenDropped">先保存并打开</button>
          <button class="btn small danger" type="button" @click="replaceWithDropped">直接替换</button>
          <button class="btn small" type="button" @click="cancelDropped">取消</button>
        </div>
      </div>

      <div v-if="editor.isLite && editor.pendingExternalOpen.value" class="alert recovery-bar" role="alertdialog">
        <span>当前场景有未保存修改，是否替换为打开的「{{ editor.pendingExternalOpen.value.fileName }}」？</span>
        <div class="row" style="gap: 8px;">
          <button class="btn small primary" type="button" @click="editor.saveAndOpenExternal()">先保存并打开</button>
          <button class="btn small danger" type="button" @click="editor.replaceWithExternal()">直接替换</button>
          <button class="btn small" type="button" @click="editor.cancelExternalOpen()">取消</button>
        </div>
      </div>

      <div
        v-if="editor.isLite && editor.pendingCloseConfirm.value"
        class="alert recovery-bar"
        role="alertdialog"
        aria-label="未保存退出确认"
      >
        <span>当前场景有未保存修改，是否在退出前保存？</span>
        <div class="row" style="gap: 8px;">
          <button class="btn small primary" type="button" @click="editor.confirmCloseWithSave()">保存并退出</button>
          <button class="btn small danger" type="button" @click="editor.confirmCloseDiscard()">不保存退出</button>
          <button class="btn small" type="button" @click="editor.cancelCloseConfirm()">取消</button>
        </div>
      </div>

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
          aria-label="素材"
          @pointerdown.capture="floatingPanels.bringToFront('assets')"
        >
          <div
            class="floating-panel-head"
            data-panel-handle="assets"
            title="拖动移动素材面板，双击归位"
            @pointerdown="floatingPanels.startPanelDrag('assets', $event, { onDragStart: contextMenu.closeMenu })"
            @dblclick="floatingPanels.resetPanel('assets')"
          >
            <span class="panel-grip" aria-hidden="true"></span>
            <span class="floating-panel-title grow">素材</span>
            <button
              type="button"
              class="panel-collapse-btn"
              :title="floatingPanels.collapsed.value.assets ? '展开素材面板' : '折叠素材面板'"
              :aria-label="floatingPanels.collapsed.value.assets ? '展开素材面板' : '折叠素材面板'"
              :aria-expanded="!floatingPanels.collapsed.value.assets"
              @click.stop="floatingPanels.toggleCollapsed('assets')"
            >
              <UiIcon name="down" :size="14" :class="{ 'is-rotated': floatingPanels.collapsed.value.assets }" />
            </button>
          </div>
          <div class="side-panel-scroll">
            <AssetPanel @added="active = 'canvas'" />
          </div>
        </aside>
        <aside
          class="side-panel right-panel glass-surface"
          :class="{
            'is-dragging-panel': floatingPanels.draggingId.value === 'objects',
            'is-collapsed': floatingPanels.collapsed.value.objects,
          }"
          :style="floatingPanels.panelStyle('objects')"
          data-panel-id="objects"
          aria-label="对象"
          @pointerdown.capture="floatingPanels.bringToFront('objects')"
        >
          <div
            class="floating-panel-head"
            data-panel-handle="objects"
            title="拖动移动对象面板，双击归位"
            @pointerdown="floatingPanels.startPanelDrag('objects', $event, { onDragStart: contextMenu.closeMenu })"
            @dblclick="floatingPanels.resetPanel('objects')"
          >
            <span class="panel-grip" aria-hidden="true"></span>
            <span class="floating-panel-title grow">对象（{{ objects.length }}）</span>
            <button
              type="button"
              class="panel-collapse-btn"
              :title="floatingPanels.collapsed.value.objects ? '展开对象面板' : '折叠对象面板'"
              :aria-label="floatingPanels.collapsed.value.objects ? '展开对象面板' : '折叠对象面板'"
              :aria-expanded="!floatingPanels.collapsed.value.objects"
              @click.stop="floatingPanels.toggleCollapsed('objects')"
            >
              <UiIcon name="down" :size="14" :class="{ 'is-rotated': floatingPanels.collapsed.value.objects }" />
            </button>
          </div>
          <div class="side-panel-scroll">
            <ObjectListPanel />
          </div>
        </aside>
        <aside
          class="mobile-props-panel glass-surface"
          :class="{ 'is-locked': !!editor.selectedObject.value?.locked }"
          aria-label="对象属性"
        >
          <div class="side-panel-scroll inspector">
            <ObjectPropertiesPanel v-if="selectedObjectId" />
            <div v-else class="empty muted">
              <UiIcon name="cursor" :size="26" />
              <p>先在画布或对象列表中选择一个对象</p>
            </div>
          </div>
        </aside>
      </div>
      <nav class="mobile-tabs" aria-label="编辑器面板">
        <button v-for="tab in tabs" :key="tab.id" type="button" class="tab-btn" :aria-pressed="active === tab.id" @click="active = tab.id">
          <UiIcon :name="tab.icon" />{{ tab.label }}
        </button>
      </nav>
      <div
        v-if="pendingDelete"
        ref="deletePopoverRef"
        class="delete-confirm-popover glass-surface"
        :style="deletePopoverStyle"
        role="alertdialog"
        aria-labelledby="delete-title"
        @pointerdown.stop
      >
        <div class="delete-confirm-head">
          <strong id="delete-title">删除「{{ pendingDelete.label }}」？</strong>
          <span class="muted delete-confirm-hint">{{ editor.structuralUndoable ? "删除后可撤销恢复" : (editor.localMode ? "不可撤销" : "不可撤销 · 影响协作者") }}</span>
        </div>
        <div class="delete-confirm-actions">
          <button class="btn small" type="button" @click="cancelDelete">取消 (Esc)</button>
          <button class="btn small danger" type="button" @click="confirmDelete">确认删除 (Enter)</button>
        </div>
      </div>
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
.editor-page.external-file-over {
  outline: 3px dashed var(--accent);
  outline-offset: -6px;
}
.recovery-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.editor-workspace {
  --dock-left: var(--panel-width);
  --dock-right: var(--panel-width);
  --dock-top: 62px;
  --dock-bottom: 186px;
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
  border-radius: var(--panel-radius);
}
.side-panel.is-collapsed .side-panel-scroll {
  display: none;
}
.mobile-props-panel {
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
  gap: 6px;
  flex: none;
  height: var(--panel-head-height);
  padding: var(--panel-head-padding);
  border-bottom: 1px solid var(--paper-border);
  background: var(--paper-bg-soft);
}
.floating-panel-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  letter-spacing: 0.01em;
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
.delete-confirm-popover {
  position: fixed;
  z-index: 60;
  width: min(92vw, 292px);
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--paper-bg-strong);
  border-color: rgba(177, 48, 50, 0.28);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.delete-confirm-head {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12.5px;
  overflow-wrap: anywhere;
}
.delete-confirm-hint {
  font-size: 11px;
}
.delete-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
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
  .panel-collapse-btn { display: none; }
  .side-panel.is-collapsed .side-panel-scroll { display: block; }
  .mobile-props-panel {
    flex: 1;
    margin: 8px 8px 0;
    border-radius: 14px;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .mobile-props-panel.is-locked {
    border-color: rgba(217, 119, 6, 0.72);
    box-shadow: 0 0 0 1px rgba(217, 119, 6, 0.25), var(--paper-shadow);
  }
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
  .editor-workspace:not(.show-assets) .left-panel,
  .editor-workspace:not(.show-objects) .right-panel,
  .editor-workspace:not(.show-canvas) :deep(.canvas-column),
  .editor-workspace:not(.show-props) .mobile-props-panel { display: none; }
  .inspector { padding: 14px max(14px, (100vw - 560px) / 2); }
}
@media (max-height: 500px) {
  .tab-btn { flex-direction: row; height: 34px; }
}
</style>
