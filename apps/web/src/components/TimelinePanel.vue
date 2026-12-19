<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { findActiveStepIndex, getSceneDuration } from "@xivstrat/diagram-core";
import { useEditorContext } from "../composables/editorContext";
import { round1 } from "../composables/utils";

const editor = useEditorContext();
const {
  scene,
  sortedKeyframes,
  selectedKeyframeId,
  steps,
  structureBusy,
  selectKeyframe,
  commitKeyframeTimeChange,
} = editor;

const trackRef = ref<HTMLElement | null>(null);
const dragId = ref("");
const dragTime = ref<number | null>(null);
let dragStartMs = 0;

const duration = computed(() => {
  if (!scene.value) return 1;
  return Math.max(1, getSceneDuration(scene.value));
});

interface Marker {
  keyframeId: string;
  atMs: number;
  index: number;
  first: boolean;
}

const markers = computed<Marker[]>(() =>
  sortedKeyframes.value.map((keyframe, index) => ({
    keyframeId: keyframe.id,
    atMs: keyframe.id === dragId.value && dragTime.value !== null ? dragTime.value : keyframe.atMs,
    index,
    first: index === 0,
  })),
);

const activeStepIndex = computed(() => {
  if (!scene.value) return -1;
  const keyframe = sortedKeyframes.value.find((item) => item.id === selectedKeyframeId.value);
  return findActiveStepIndex(scene.value, keyframe?.atMs ?? 0);
});

function percent(ms: number): number {
  return Math.max(0, Math.min(100, (ms / duration.value) * 100));
}

function timeFromClientX(clientX: number): number {
  const track = trackRef.value;
  if (!track) return 0;
  const rect = track.getBoundingClientRect();
  if (rect.width === 0) return 0;
  const ratio = (clientX - rect.left) / rect.width;
  return Math.round(Math.max(0, Math.min(1, ratio)) * duration.value / 10) * 10;
}

function onMarkerPointerDown(event: PointerEvent, marker: Marker): void {
  if (event.button !== 0) return;
  selectKeyframe(marker.keyframeId);
  const keyframe = sortedKeyframes.value.find((item) => item.id === marker.keyframeId);
  if (!keyframe) return;
  event.preventDefault();
  if (marker.first) return;
  dragId.value = marker.keyframeId;
  dragTime.value = keyframe.atMs;
  dragStartMs = keyframe.atMs;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}

function onMarkerPointerMove(event: PointerEvent): void {
  if (!dragId.value) return;
  dragTime.value = timeFromClientX(event.clientX);
}

async function onMarkerPointerUp(event: PointerEvent): Promise<void> {
  const target = event.currentTarget as HTMLElement;
  if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
  const id = dragId.value;
  const nextTime = dragTime.value;
  dragId.value = "";
  dragTime.value = null;
  if (!id || nextTime === null || nextTime === dragStartMs) return;
  if (structureBusy.value) return;
  await commitKeyframeTimeChange(id, nextTime);
}

function onStepClick(atMs: number): void {
  const candidates = [...sortedKeyframes.value].sort(
    (a, b) => Math.abs(a.atMs - atMs) - Math.abs(b.atMs - atMs),
  );
  if (candidates[0]) selectKeyframe(candidates[0].id);
}

function formatMs(ms: number): string {
  return ms >= 1000 ? `${round1(ms / 1000)}s` : `${Math.round(ms)}ms`;
}

onBeforeUnmount(() => {
  dragId.value = "";
  dragTime.value = null;
});
</script>

<template>
  <div class="card timeline-card">
    <div class="timeline-head">
      <strong>时间轴（{{ formatMs(duration) }}）</strong>
      <span class="muted">拖动关键帧标记改时间（松手后通过结构操作提交）；点步骤标记跳到最近的关键帧</span>
    </div>
    <div class="timeline-body">
      <div class="ticks">
        <span v-for="tick in 5" :key="tick" class="tick" :style="{ left: ((tick - 1) * 25) + '%' }">
          {{ formatMs(duration * ((tick - 1) / 4)) }}
        </span>
      </div>
      <div ref="trackRef" class="track">
        <div class="track-line"></div>
        <button
          v-for="marker in markers"
          :key="marker.keyframeId"
          type="button"
          class="keyframe-marker"
          :class="{ active: marker.keyframeId === selectedKeyframeId, dragging: marker.keyframeId === dragId, fixed: marker.first }"
          :style="{ left: percent(marker.atMs) + '%' }"
          :title="`关键帧 ${Math.round(marker.atMs)} ms${marker.first ? '（首帧固定）' : '，可拖动'}`"
          @pointerdown="onMarkerPointerDown($event, marker)"
          @pointermove="onMarkerPointerMove"
          @pointerup="onMarkerPointerUp"
          @pointercancel="onMarkerPointerUp"
        >
          <span class="marker-dot"></span>
          <span class="marker-label">K{{ marker.index + 1 }} · {{ Math.round(marker.atMs) }}ms</span>
        </button>
      </div>
      <div class="step-track">
        <button
          v-for="(step, index) in steps"
          :key="step.id"
          type="button"
          class="step-marker"
          :class="{ active: index === activeStepIndex }"
          :style="{ left: percent(step.atMs) + '%' }"
          :title="`步骤 ${index + 1}：${step.title}（${Math.round(step.atMs)} ms）`"
          @click="onStepClick(step.atMs)"
        >
          <span class="step-flag">#{{ index + 1 }} {{ step.title }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.timeline-card { margin-top: 0; padding: 12px; flex: 0 0 auto; }
.timeline-head { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-size: 13px; margin-bottom: 22px; }
.timeline-body { padding: 0 6px 6px; }
.ticks { position: relative; height: 16px; }
.tick { position: absolute; top: 0; transform: translateX(-50%); font-size: 10px; color: var(--muted); white-space: nowrap; }
.tick:first-child { transform: none; }
.track { position: relative; height: 26px; }
.track-line { position: absolute; left: 0; right: 0; top: 10px; height: 3px; background: #dbe3ee; border-radius: 2px; }
.keyframe-marker { position: absolute; top: 0; transform: translateX(-50%); border: 0; background: transparent; padding: 0; cursor: grab; display: flex; flex-direction: column; align-items: center; gap: 2px; touch-action: none; }
.keyframe-marker.fixed { cursor: pointer; }
.keyframe-marker.dragging { cursor: grabbing; }
.marker-dot { width: 12px; height: 12px; margin-top: 6px; border-radius: 3px; background: #94a3b8; border: 2px solid #ffffff; box-shadow: 0 0 0 1px #94a3b8; }
.keyframe-marker.active .marker-dot { background: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.marker-label { font-size: 10px; color: var(--muted); white-space: nowrap; }
.keyframe-marker.active .marker-label { color: #174ea6; font-weight: 600; }
.step-track { position: relative; height: 26px; margin-top: 14px; border-top: 1px dashed var(--border); }
.step-marker { position: absolute; top: 4px; transform: translateX(-50%); border: 0; background: transparent; padding: 0; cursor: pointer; }
.step-flag { display: inline-block; max-width: 110px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px; padding: 1px 5px; border-radius: 4px; background: #eef4ff; color: #174ea6; }
.step-marker.active .step-flag { background: var(--accent); color: #fff; }
</style>
