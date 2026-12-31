<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { findActiveStepIndex } from "@xivstrat/diagram-core";
import { useEditorContext } from "../composables/editorContext";
import { GRID_DIVISIONS, snapPoint } from "../gridSnap";
import { ASSET_MIME } from "../assetDrag";
import { clamp } from "../composables/utils";
import type { TrailMode } from "../trails";
import CanvasToolbar from "./CanvasToolbar.vue";
import CanvasStatusBar from "./CanvasStatusBar.vue";
import RemotePresenceLayer from "./RemotePresenceLayer.vue";
import SceneStage from "./SceneStage.vue";
import TimelinePanel from "./TimelinePanel.vue";
import PlayerPanel from "./PlayerPanel.vue";
import PathOverlay from "./PathOverlay.vue";

defineProps<{ focused: boolean }>();
const emit = defineEmits<{ focusMode: []; steps: []; keyframes: [] }>();

const editor = useEditorContext();
const {
  scene,
  frame,
  previewing: showPlayer,
  steps,
  sortedKeyframes,
  selectKeyframe,
  selectedKeyframeId,
  selectedKeyframe,
  selectedObjectIds,
  selectedObjectId,
  path,
  members,
  room,
  dragging,
  snapEnabled,
  shouldSnap,
  marqueeRect,
  canDrag,
  addObjectAt,
  onCanvasPointerDown,
  onCanvasPointerMove,
  onCanvasPointerUp,
  onCanvasPointerLeave,
} = editor;

const stageRef = ref<HTMLElement | null>(null);
const assetDragOver = ref(false);
const grid = ref(true);
// 策略 A：编辑器默认只显示选中对象的运动尾迹，避免遮挡视线。
const trailMode = ref<TrailMode>("selected");
const routing = computed(() => !showPlayer.value && path.editing && !!path.segment);

function cycleTrailMode(): void {
  if (trailMode.value === "selected") trailMode.value = "all";
  else if (trailMode.value === "all") trailMode.value = "off";
  else trailMode.value = "selected";
}

function toggleSnap() {
  snapEnabled.value = !snapEnabled.value;
  if (snapEnabled.value) grid.value = true;
}

function toggleGrid() {
  grid.value = !grid.value;
  if (!grid.value) snapEnabled.value = false;
}

const player = ref<InstanceType<typeof PlayerPanel>>();

const stepIndex = computed(() => showPlayer.value
  ? player.value?.activeStepIndex ?? -1
  : scene.value ? findActiveStepIndex(scene.value, selectedKeyframe.value?.atMs ?? 0) : -1);

function jump(index: number) {
  if (showPlayer.value) return player.value?.jumpToStep(index);
  const target = steps.value[index].atMs;
  const closest = sortedKeyframes.value.reduce((best, item) =>
    Math.abs(item.atMs - target) < Math.abs(best.atMs - target) ? item : best);
  selectKeyframe(closest.id);
}

const previewStart = ref(0);
async function preview() {
  previewStart.value = path.previewStart ?? selectedKeyframe.value?.atMs ?? 0;
  showPlayer.value = true;
  await nextTick();
  player.value?.focus();
  player.value?.togglePlay();
}

const selfClientId = computed(() => room.value?.doc.clientID ?? -1);

/** 场地宽高比，用来在编辑区可用空间内等比缩放画布。 */
const arenaRatio = computed(() => {
  const arena = scene.value?.arena;
  if (!arena || arena.width <= 0 || arena.height <= 0) return 1;
  return arena.width / arena.height;
});

/** 与本地停在同一个关键帧的编辑者，才渲染他们的光标和选中框。 */
const sameFrameEditors = computed(() => {
  const current = selectedKeyframeId.value;
  if (!current) return [];
  return members.value.filter(
    (member) =>
      member.clientId !== selfClientId.value &&
      member.role === "editor" &&
      member.keyframeId === current,
  );
});

function onAssetDragOver(event: DragEvent): void {
  if (!event.dataTransfer?.types.includes(ASSET_MIME)) return;
  event.dataTransfer.dropEffect = "copy";
  assetDragOver.value = true;
}

async function onAssetDrop(event: DragEvent): Promise<void> {
  assetDragOver.value = false;
  const raw = event.dataTransfer?.getData(ASSET_MIME);
  const current = scene.value;
  const stage = stageRef.value;
  if (!raw || !current || !stage || showPlayer.value) return;
  let kind = "";
  try {
    kind = String((JSON.parse(raw) as { kind?: unknown }).kind ?? "");
  } catch {
    return;
  }
  if (!kind) return;
  const rect = stage.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  const x = clamp(((event.clientX - rect.left) / rect.width) * current.arena.width, 0, current.arena.width);
  const y = clamp(((event.clientY - rect.top) / rect.height) * current.arena.height, 0, current.arena.height);
  const [targetX, targetY] = shouldSnap(event) ? snapPoint([x, y], current.arena) : [x, y];
  await addObjectAt(kind, targetX, targetY);
}
</script>

<template>
  <section class="canvas-column" :class="{ 'no-grid': !grid }">
    <CanvasToolbar
      :focused="focused"
      :grid="grid"
      :step-index="stepIndex"
      :routing="routing"
      :trail-mode="trailMode"
      @focus-mode="emit('focusMode')"
      @toggle-grid="toggleGrid"
      @toggle-snap="toggleSnap"
      @cycle-trail="cycleTrailMode"
      @steps="emit('steps')"
      @jump="jump"
    />
    <PlayerPanel v-if="showPlayer" ref="player" :scene="scene" :initial-time-ms="previewStart" :show-steps="false" />
    <template v-else>
      <div class="stage-area" :class="{ routing: path.editing }">
        <div class="stage-host" :style="{ '--arena-ratio': arenaRatio, '--grid-divisions': GRID_DIVISIONS }">
          <div
            ref="stageRef"
            class="editor-stage"
            :class="{ dragging, routing: path.editing, 'no-drag': !canDrag, 'asset-over': assetDragOver }"
            @dragover.prevent="onAssetDragOver"
            @dragleave="assetDragOver = false"
            @drop.prevent="onAssetDrop"
            @pointerdown="onCanvasPointerDown"
            @pointermove="onCanvasPointerMove"
            @pointerup="onCanvasPointerUp"
            @pointercancel="onCanvasPointerUp"
            @lostpointercapture="onCanvasPointerUp"
            @pointerleave="onCanvasPointerLeave"
          >
            <SceneStage
              v-if="scene && frame"
              :scene="scene"
              :frame="frame"
              :time-ms="selectedKeyframe?.atMs ?? 0"
              :show-grid="grid"
              :show-snap-grid="snapEnabled"
              :grid-divisions="GRID_DIVISIONS"
              :trail-mode="path.editing ? 'off' : trailMode"
              :selected-ids="selectedObjectIds"
              :primary-selected-id="selectedObjectId"
            />
          </div>
          <RemotePresenceLayer
            :stage-element="stageRef"
            :show-player="showPlayer"
            :same-frame-editors="sameFrameEditors"
          />
          <PathOverlay v-if="path.editing" />
          <div
            v-if="marqueeRect"
            class="marquee"
            :style="{
              left: marqueeRect.left + 'px',
              top: marqueeRect.top + 'px',
              width: marqueeRect.width + 'px',
              height: marqueeRect.height + 'px',
            }"
          ></div>
        </div>
      </div>
      <CanvasStatusBar :same-frame-editor-count="sameFrameEditors.length" />
      <TimelinePanel @preview="preview" @keyframes="emit('keyframes')" />
    </template>
  </section>
</template>

<style scoped>
.canvas-column { container-type: inline-size; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.stage-area { flex: 1 1 0; min-height: 0; container-type: size; display: flex; align-items: center; justify-content: center; overflow: hidden; margin: 20px 20px 0; }
.stage-host { position: relative; width: min(100cqw, calc(100cqh * var(--arena-ratio))); aspect-ratio: var(--arena-ratio); max-width: 100%; max-height: 100%; flex: 0 0 auto; }
.editor-stage { position: relative; width: 100%; height: 100%; cursor: crosshair; touch-action: none; user-select: none; }
.editor-stage :deep(g[data-id]) { cursor: grab; }
.editor-stage :deep(g.is-selected) { filter: drop-shadow(0 0 1.3px white) drop-shadow(0 0 5px #81aaff); }
.editor-stage :deep(g.is-primary) { filter: drop-shadow(0 0 3px #1d4ed8) drop-shadow(0 0 7px rgba(29, 78, 216, 0.85)); }
.editor-stage.dragging, .editor-stage.dragging :deep(g) { cursor: grabbing; }
.editor-stage.no-drag { cursor: default; }
.editor-stage.asset-over { outline: 3px dashed var(--accent); outline-offset: 2px; }
.stage-area.routing { margin: 16px 18px 11px; overflow: visible; }
.editor-stage.routing :deep(g[data-id]:not(.is-selected)) { opacity: .55; }
.marquee { position: absolute; border: 1px dashed #2563eb; background: rgba(37, 99, 235, 0.12); pointer-events: none; }
@media (max-width: 920px) {
  .stage-area.routing { margin-inline: 14px; }
  .stage-area { margin: 10px 10px 0; }
}
@media (max-height: 540px) {
  .stage-area { margin: 6px; }
}
</style>
