<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { getSceneDuration } from "@xivstrat/diagram-core";
import { useEditorContext } from "../composables/editorContext";
import UiIcon from "./UiIcon.vue";

defineEmits<{ preview: []; keyframes: [] }>();

const editor = useEditorContext();
const {
  scene,
  path,
  sortedKeyframes,
  selectedKeyframeId,
  selectedKeyframe,
  addNewKeyframe,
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

function formatMs(ms: number): string {
  return (ms / 1000).toFixed(2);
}

onBeforeUnmount(() => {
  dragId.value = "";
  dragTime.value = null;
});
</script>

<template>
  <div class="timeline-card">
    <div class="timeline-head">
      <button class="btn primary icon preview" type="button" :title="path.previewStart !== undefined ? '从上一帧试播移动路径' : '从当前关键帧试播'" aria-label="试播" @click="$emit('preview')">
        <UiIcon name="play" :size="16" />
      </button>
      <span class="timer mono"><b>{{ formatMs(dragTime ?? selectedKeyframe?.atMs ?? 0) }}</b> / {{ formatMs(duration) }} s</span>
      <span class="spacer"></span>
      <button class="btn flat small" title="编辑关键帧时间" @click="$emit('keyframes')"><UiIcon name="frame" :size="15" />关键帧 {{ markers.length }}</button>
      <button type="button" class="btn small" :disabled="structureBusy" title="在末尾添加关键帧" @click="addNewKeyframe">
        <UiIcon name="plus" :size="15" />关键帧
      </button>
    </div>
    <div ref="trackRef" class="track" aria-label="关键帧时间轴">
      <div class="track-line"></div>
      <span v-for="tick in 5" :key="tick" class="tick" :style="{ left: ((tick - 1) * 25) + '%' }">
        {{ formatMs(duration * ((tick - 1) / 4)) }}
      </span>
      <button
        v-for="marker in markers"
        :key="marker.keyframeId"
        type="button"
        class="keyframe-marker"
        :class="{ active: marker.keyframeId === selectedKeyframeId, dragging: marker.keyframeId === dragId, fixed: marker.first }"
        :style="{ left: percent(marker.atMs) + '%' }"
        :aria-pressed="marker.keyframeId === selectedKeyframeId"
        :title="`关键帧 ${marker.index + 1} · ${Math.round(marker.atMs)} ms${marker.first ? '（首帧固定）' : '，可拖动'}`"
        @keydown.enter="selectKeyframe(marker.keyframeId)"
        @keydown.space.prevent="selectKeyframe(marker.keyframeId)"
        @pointerdown="onMarkerPointerDown($event, marker)"
        @pointermove="onMarkerPointerMove"
        @pointerup="onMarkerPointerUp"
        @pointercancel="dragId = ''; dragTime = null"
      ><span class="marker-dot"></span></button>
    </div>
  </div>
</template>

<style scoped>
.timeline-card { border-top: 1px solid var(--border); background: var(--surface); padding: 10px 17px 8px; }
.timeline-head { display: flex; align-items: center; gap: 8px; }
.preview { border-radius: 50%; }
.timer { font-size: 13px; color: var(--muted); white-space: nowrap; }
.timer b { font-weight: 600; color: var(--accent-strong); }
.track { position: relative; margin: 5px 10px 0; height: 39px; }
.track-line { position: absolute; top: 12px; left: 0; right: 0; height: 3px; background: #d3cfc6; }
.track-line::before { content: ""; position: absolute; bottom: 3px; left: 0; right: 0; height: 5px; background: repeating-linear-gradient(to right, #d3cfc6 0 1px, transparent 1px 2.5%); }
.tick { position: absolute; top: 23px; transform: translateX(-50%); font: 11px Consolas, monospace; color: var(--muted); }
.keyframe-marker { position: absolute; top: 1px; transform: translateX(-50%); width: 24px; height: 24px; display: grid; place-items: center; padding: 0; background: transparent; border: 0; cursor: grab; touch-action: none; }
.keyframe-marker.fixed { cursor: pointer; }
.keyframe-marker.dragging { cursor: grabbing; }
.marker-dot { width: 13px; height: 13px; border-radius: 2px; border: 2px solid var(--surface); background: #918eab; transform: rotate(45deg); }
.keyframe-marker.active { z-index: 1; }
.keyframe-marker.active .marker-dot { background: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
@media (max-width: 560px) {
  .timeline-card { padding: 8px 10px; }
  .timeline-head { gap: 4px; }
  .timer { font-size: 11px; }
  .timeline-head .btn.small { padding-inline: 4px; }
}
@media (max-height: 500px) {
  .timeline-card { display: flex; align-items: center; gap: 12px; padding-block: 2px; }
  .track { flex: 1; }
}
</style>
