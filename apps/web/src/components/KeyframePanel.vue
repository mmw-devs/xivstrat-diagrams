<script setup lang="ts">
import { useEditorContext } from "../composables/editorContext";
import PanelBox from "./PanelBox.vue";
import NumberStepper from "./NumberStepper.vue";

const editor = useEditorContext();
const {
  sortedKeyframes,
  selectedKeyframeId,
  selectedKeyframe,
  isFirstKeyframe,
  structureBusy,
  selectKeyframe,
  addNewKeyframe,
  removeCurrentKeyframe,
  onKeyframeTimeChange,
  pendingDelete,
  confirmDelete,
  cancelDelete,
} = editor;

function inputEvent(value: string): Event {
  return { target: { value } } as unknown as Event;
}
</script>

<template>
  <PanelBox class="keyframe-panel" :title="`关键帧（${sortedKeyframes.length}）`">
    <template #actions>
      <button class="btn small" type="button" :disabled="structureBusy" @click="addNewKeyframe">+ 关键帧</button>
      <button class="btn small danger" type="button" :disabled="structureBusy || isFirstKeyframe || sortedKeyframes.length <= 1" @click="removeCurrentKeyframe">删除</button>
    </template>
    <div v-if="pendingDelete?.kind === 'keyframe'" class="alert confirm-bar">
      <span>将删除「{{ pendingDelete.label }}」。删除属于结构操作，不进入本地撤销（Ctrl/Cmd+Z），删除后无法在编辑器内恢复。</span>
      <div class="row confirm-actions">
        <button class="btn small danger" type="button" @click="confirmDelete">确认删除</button>
        <button class="btn small" type="button" @click="cancelDelete">取消</button>
      </div>
    </div>
    <div class="keyframe-list">
      <button
        v-for="keyframe in sortedKeyframes"
        :key="keyframe.id"
        type="button"
        class="keyframe-chip"
        :class="{ active: keyframe.id === selectedKeyframeId }"
        @click="selectKeyframe(keyframe.id)"
      >
        <span>{{ Math.round(keyframe.atMs) }} ms</span>
        <span class="muted mono">{{ keyframe.id }}</span>
      </button>
    </div>
    <label v-if="selectedKeyframe" class="field keyframe-time">
      当前关键帧时间（毫秒，仅非首帧可改）
      <NumberStepper
        :value="selectedKeyframe.atMs"
        :min="0"
        :step="100"
        :disabled="structureBusy || isFirstKeyframe"
        @change="onKeyframeTimeChange(inputEvent($event))"
      />
    </label>
    <p class="muted">新增的关键帧会接在最后一帧后 1 秒。首帧固定为 0。</p>
  </PanelBox>
</template>

<style scoped>
.confirm-bar { display: flex; flex-direction: column; gap: 6px; font-size: 12px; margin-bottom: 8px; }
.confirm-actions { gap: 6px; }
.keyframe-time { margin-top: 10px; }
.keyframe-list { display: flex; flex-direction: column; gap: 4px; max-height: 180px; overflow: auto; }
.keyframe-chip { display: flex; justify-content: space-between; gap: 8px; border: 1px solid var(--border); background: var(--surface); border-radius: 7px; padding: 5px 8px; font-size: 12px; cursor: pointer; text-align: left; }
.keyframe-chip:hover { border-color: #9db4d6; }
.keyframe-chip.active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-strong); }
</style>
