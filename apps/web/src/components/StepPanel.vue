<script setup lang="ts">
import { computed, ref } from "vue";
import { renderSceneSvg } from "@xivstrat/diagram-core";
import { resolveActorIconUrls } from "../assets";
import { useEditorContext } from "../composables/editorContext";
import PanelBox from "./PanelBox.vue";

const editor = useEditorContext();
const {
  scene,
  steps,
  addNewStep,
  reorderSteps,
  onStepTitleChange,
  onStepTimeChange,
  onStepDescriptionChange,
  removeStepById,
  pendingDelete,
  confirmDelete,
  cancelDelete,
  structureBusy,
} = editor;

const thumbs = computed<Map<string, string>>(() => {
  const current = scene.value;
  const map = new Map<string, string>();
  if (!current) return map;
  for (const step of steps.value) {
    map.set(
      step.id,
      renderSceneSvg(current, step.atMs, {
        ariaLabel: `步骤预览：${step.title}`,
        roleIconUrls: resolveActorIconUrls,
      }),
    );
  }
  return map;
});

const dragId = ref("");
const dragOverId = ref("");

function thumbFor(stepId: string): string {
  return thumbs.value.get(stepId) ?? "";
}

function onDragStart(stepId: string, event: DragEvent): void {
  if (structureBusy.value) {
    event.preventDefault();
    return;
  }
  dragId.value = stepId;
  event.dataTransfer?.setData("text/plain", stepId);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
}

function onDragOver(stepId: string, event: DragEvent): void {
  if (!dragId.value) return;
  event.preventDefault();
  dragOverId.value = stepId;
}

function onDragEnd(): void {
  dragId.value = "";
  dragOverId.value = "";
}

async function onDrop(targetId: string): Promise<void> {
  const movingId = dragId.value;
  dragId.value = "";
  dragOverId.value = "";
  if (!movingId || movingId === targetId) return;
  const ids = steps.value.map((step) => step.id);
  const from = ids.indexOf(movingId);
  const to = ids.indexOf(targetId);
  if (from < 0 || to < 0) return;
  const [moved] = ids.splice(from, 1);
  ids.splice(to, 0, moved!);
  await reorderSteps(ids);
}
</script>

<template>
  <PanelBox class="steps-section" :title="`步骤（${steps.length}）`">
    <template #actions>
      <button class="btn small" type="button" @click="addNewStep">+ 步骤</button>
    </template>
    <div v-if="pendingDelete?.kind === 'step'" class="alert confirm-bar">
      <span>将删除「{{ pendingDelete.label }}」。删除属于结构操作，不进入本地撤销（Ctrl/Cmd+Z），删除后无法在编辑器内恢复。</span>
      <div class="row confirm-actions">
        <button class="btn small danger" type="button" @click="confirmDelete">确认删除</button>
        <button class="btn small" type="button" @click="cancelDelete">取消</button>
      </div>
    </div>
    <p v-if="steps.length === 0" class="muted">还没有步骤。步骤是给观众看的阅读顺序，可以落到任意时间点，不必和关键帧一一对应。</p>
    <div
      v-for="(step, index) in steps"
      :key="step.id"
      class="step-editor"
      :class="{ dragging: dragId === step.id, 'drag-over': dragOverId === step.id && dragId !== step.id }"
      @dragover="onDragOver(step.id, $event)"
      @drop.prevent="onDrop(step.id)"
    >
      <div class="row step-main">
        <span
          class="drag-handle"
          draggable="true"
          title="拖动重排步骤（时间槽按新顺序重新分配）"
          @dragstart="onDragStart(step.id, $event)"
          @dragend="onDragEnd"
        >⋮⋮</span>
        <div class="step-thumb" title="该步骤对应时间点的缩略图" v-html="thumbFor(step.id)"></div>
        <div class="step-fields grow">
          <div class="row">
            <span class="tag">#{{ index + 1 }}</span>
            <input
          class="input small grow"
          maxlength="40"
          :value="step.title"
          aria-label="步骤标题"
          @change="onStepTitleChange($event, step.id, step.title)"
        />
        <input
          class="input small time-input"
          type="number"
          min="0"
          step="100"
          :value="step.atMs"
          aria-label="步骤时间"
          @change="onStepTimeChange($event, step.id, index, step.atMs)"
        />
            <span class="muted">ms</span>
            <button class="btn small danger" type="button" @click="removeStepById(step.id)">删除</button>
          </div>
          <textarea
        class="input"
        rows="2"
        maxlength="240"
        placeholder="步骤说明（最多 240 字，可选）"
        :value="step.description ?? ''"
            @change="onStepDescriptionChange($event, step.id)"
          ></textarea>
        </div>
      </div>
    </div>
  </PanelBox>
</template>

<style scoped>
.confirm-bar { display: flex; flex-direction: column; gap: 6px; font-size: 12px; margin-bottom: 8px; }
.confirm-actions { gap: 6px; }
.steps-section { border-top: 1px solid var(--border); padding-top: 10px; }
.step-editor { border: 1px solid var(--border); border-radius: 8px; padding: 8px; margin-top: 8px; display: flex; flex-direction: column; gap: 6px; }
.step-main { align-items: flex-start; }
.step-fields { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.step-fields .row { flex-wrap: nowrap; gap: 5px; }
.drag-handle { cursor: grab; color: var(--muted); font-size: 14px; padding: 2px 4px; user-select: none; }
.step-editor.dragging { opacity: 0.5; }
.step-editor.drag-over { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.step-thumb { width: 96px; flex-shrink: 0; border: 1px solid var(--border); border-radius: 6px; overflow: hidden; background: #fff; }
.step-thumb :deep(svg) { display: block; width: 100%; height: auto; }
.step-editor .input.small { padding: 3px 5px; font-size: 12px; }
.time-input { width: 72px; flex-shrink: 0; }
</style>
