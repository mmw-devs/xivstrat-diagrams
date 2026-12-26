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
      <button class="btn small" type="button" :disabled="structureBusy" @click="addNewStep">+ 步骤</button>
    </template>
    <p v-if="steps.length === 0" class="muted">还没有步骤。步骤是给观众看的阅读顺序，可以落到任意时间点，不必和关键帧一一对应。</p>
    <div
      v-for="(step, index) in steps"
      :key="step.id"
      class="step-editor"
      :class="{ dragging: dragId === step.id, 'drag-over': dragOverId === step.id && dragId !== step.id }"
      @dragover="onDragOver(step.id, $event)"
      @drop.prevent="onDrop(step.id)"
    >
      <div class="step-main">
        <div class="step-thumb stage-wrap" title="步骤预览" v-html="thumbFor(step.id)"></div>
        <div class="step-fields">
          <div class="row">
            <span class="drag-handle" draggable="true" title="拖动调整顺序，时间按新顺序重新分配"
              @dragstart="onDragStart(step.id, $event)" @dragend="onDragEnd">⠿</span>
            <strong>步骤 {{ index + 1 }}</strong>
            <span class="spacer"></span>
            <button class="btn link small" type="button" :disabled="structureBusy" @click="removeStepById(step.id)">删除</button>
          </div>
          <input class="input" maxlength="40" :value="step.title" aria-label="步骤标题" @change="onStepTitleChange($event, step.id, step.title)" />
        </div>
      </div>
      <label class="field-row"><span class="lbl">时间 (ms)</span>
        <input class="input" type="number" min="0" step="100" :value="step.atMs" aria-label="步骤时间" @change="onStepTimeChange($event, step.id, index, step.atMs)" />
      </label>
      <textarea class="input" rows="2" maxlength="240" aria-label="步骤说明" placeholder="步骤说明（可选）" :value="step.description ?? ''"
        @change="onStepDescriptionChange($event, step.id)"></textarea>
    </div>
  </PanelBox>
</template>

<style scoped>
.step-editor { border-top: 1px solid var(--border); padding: 12px 0; display: grid; grid-template-columns: minmax(0,1fr); gap: 8px; }
.step-main { display: grid; grid-template-columns: 70px minmax(0,1fr); align-items: center; gap: 10px; }
.step-thumb { box-shadow: none; }
.step-fields .row { gap: 3px; font-size: 12px; margin-bottom: 4px; }
.drag-handle { cursor: grab; color: var(--muted); font-size: 18px; padding: 0 4px; user-select: none; }
.step-editor.dragging { opacity: 0.5; }
.step-editor.drag-over { border-color: var(--accent); }
</style>
