<script setup lang="ts">
import { computed, ref } from "vue";
import { renderObjectLocalSvg } from "@xivstrat/diagram-core";
import { resolveActorIconUrls } from "../assets";
import { useEditorContext } from "../composables/editorContext";
import { GRID_DIVISIONS, snapPoint } from "../gridSnap";
import { ASSET_MIME } from "../assetDrag";
import { clamp, round1 } from "../composables/utils";
import type { TrailMode } from "../trails";
import { buildCanvasBlankContextMenu, buildObjectContextMenu, buildPathContextMenu } from "../composables/editorContextMenus";
import CanvasToolbar from "./CanvasToolbar.vue";
import RemotePresenceLayer from "../platform/RemotePresenceSlot.vue";
import SceneStage from "./SceneStage.vue";
import TransformOverlay from "./TransformOverlay.vue";
import ObjectPropertiesPopover from "./ObjectPropertiesPopover.vue";
import TimelinePanel from "./TimelinePanel.vue";
import PathOverlay from "./PathOverlay.vue";

defineProps<{ focused: boolean }>();
const emit = defineEmits<{ focusMode: [] }>();

const editor = useEditorContext();
const {
  scene,
  selectedKeyframeId,
  selectedObjectIds,
  selectedObjectId,
  path,
  members,
  room,
  dragging,
  viewport,
  playback,
  contextMenu,
  assetDrag,
  grid,
  snapEnabled,
  cursorTrailsEnabled,
  toggleGrid,
  toggleSnap,
  shouldSnap,
  marqueeRect,
  canDrag,
  selectObject,
  objects,
  addObjectAt,
  onCanvasPointerDown,
  onCanvasPointerMove,
  onCanvasPointerUp,
  onCanvasPointerLeave,
  onWorkspacePointerMove,
  onCanvasDblClick,
} = editor;

const stageAreaRef = ref<HTMLElement | null>(null);
const safeBoxRef = ref<HTMLElement | null>(null);
const stageRef = ref<HTMLElement | null>(null);
const assetDragOver = ref(false);
// 策略 A：编辑器默认只显示选中对象的运动尾迹，播放中自动切为全员短拖尾。
const trailMode = ref<TrailMode>("selected");

const isOnKeyframe = computed(() => !playback.playing.value && !playback.isBetweenKeyframes.value);
const canInteract = computed(() => !playback.playing.value);
const routing = computed(() => isOnKeyframe.value && path.editing && !!path.segment);

const effectiveTrailMode = computed<TrailMode>(() => {
  if (routing.value) return "off";
  if (playback.playing.value && trailMode.value === "selected") return "active";
  return trailMode.value;
});

const assetDropPreview = computed(() => {
  const drag = assetDrag.state.value;
  const current = scene.value;
  if (!drag.active || !drag.overStage || !drag.arenaPoint || !drag.previewObject || !current) {
    return null;
  }
  const [x, y] = drag.arenaPoint;
  const parts = renderObjectLocalSvg(drag.previewObject, { roleIconUrls: resolveActorIconUrls });
  return {
    x,
    y,
    leftPct: (x / current.arena.width) * 100,
    topPct: (y / current.arena.height) * 100,
    snapped: drag.snapped,
    arenaWidth: current.arena.width,
    arenaHeight: current.arena.height,
    parts,
  };
});

function cycleTrailMode(): void {
  if (trailMode.value === "selected") trailMode.value = "all";
  else if (trailMode.value === "all") trailMode.value = "off";
  else trailMode.value = "selected";
}

function openCanvasContextMenuFromEvent(
  clientX: number,
  clientY: number,
  target: EventTarget | null,
  altKey: boolean,
): void {
  const el = target instanceof Element ? target : null;
  if (routing.value) {
    const hit = el?.closest<HTMLElement>("[data-point]");
    const idx = hit ? Number(hit.dataset.point) : -1;
    if (idx >= 0) path.selected = idx;
    contextMenu.openMenu(clientX, clientY, buildPathContextMenu(editor, idx));
    return;
  }
  if (playback.playing.value) playback.pause();
  const hitGroup = el?.closest("[data-id]");
  const hitId = hitGroup?.getAttribute("data-id") ?? "";
  const hitObj = hitId ? objects.value.find((item) => item.id === hitId) : undefined;
  if (hitObj) {
    if (!selectedObjectIds.value.includes(hitObj.id)) {
      if (hitObj.group) editor.selectGroup(hitObj.group, { primaryId: hitObj.id });
      else selectObject(hitObj.id);
    }
    contextMenu.openMenu(clientX, clientY, buildObjectContextMenu(editor, hitObj.id));
    return;
  }
  const current = scene.value;
  const stage = stageRef.value;
  if (!current || !stage) return;
  const rect = stage.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  const x = clamp(((clientX - rect.left) / rect.width) * current.arena.width, 0, current.arena.width);
  const y = clamp(((clientY - rect.top) / rect.height) * current.arena.height, 0, current.arena.height);
  const [tx, ty] = shouldSnap({ altKey } as MouseEvent) ? snapPoint([x, y], current.arena) : [x, y];
  contextMenu.openMenu(
    clientX,
    clientY,
    buildCanvasBlankContextMenu(editor, [round1(tx), round1(ty)]),
  );
}

function onStageAreaContextMenu(event: MouseEvent): void {
  // 右键拖动进行中或刚结束（macOS 会在 pointerdown 时就派发 contextmenu），交给 pointerup 判定。
  if (rightPanSession) return;
  if (suppressNextContextMenu) {
    suppressNextContextMenu = false;
    return;
  }
  openCanvasContextMenuFromEvent(event.clientX, event.clientY, event.target, event.altKey);
}

const selfClientId = computed(() => room.value?.doc.clientID ?? -1);

/** 场地宽高比，用来在编辑区可用空间内等比缩放画布。 */
const arenaRatio = computed(() => {
  const arena = scene.value?.arena;
  if (!arena || arena.width <= 0 || arena.height <= 0) return 1;
  return arena.width / arena.height;
});

const stageHostStyle = computed(() => ({
  "--arena-ratio": arenaRatio.value,
  "--grid-divisions": GRID_DIVISIONS,
  transform: `translate(${viewport.panX.value}px, ${viewport.panY.value}px) scale(${viewport.zoom.value})`,
}));

interface PanSession {
  pointerId: number;
  lastX: number;
  lastY: number;
}
interface RightPanSession {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  clientX: number;
  clientY: number;
  target: EventTarget | null;
  altKey: boolean;
  moved: boolean;
}
const RIGHT_PAN_THRESHOLD_PX = 4;
let panSession: PanSession | null = null;
let rightPanSession: RightPanSession | null = null;
let suppressNextContextMenu = false;

function onStageWheel(event: WheelEvent): void {
  contextMenu.closeMenu();
  if (!(event.ctrlKey || event.metaKey)) return;
  event.preventDefault();
  const anchor = safeBoxRef.value ?? stageAreaRef.value;
  if (!anchor) return;
  const rect = anchor.getBoundingClientRect();
  const offsetX = event.clientX - (rect.left + rect.width / 2);
  const offsetY = event.clientY - (rect.top + rect.height / 2);
  const factor = Math.exp(-event.deltaY * 0.002);
  viewport.zoomAt(viewport.zoom.value * factor, offsetX, offsetY);
}

function onPanPointerDownCapture(event: PointerEvent): void {
  if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
    document.activeElement.blur();
  }
  if (event.button === 2 && event.isPrimary) {
    suppressNextContextMenu = false;
    rightPanSession = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      clientX: event.clientX,
      clientY: event.clientY,
      target: event.target,
      altKey: event.altKey,
      moved: false,
    };
    return;
  }
  const isMiddle = event.button === 1;
  const isSpacePan = event.button === 0 && viewport.spaceHeld.value;
  if (!isMiddle && !isSpacePan) return;
  contextMenu.closeMenu();
  const area = stageAreaRef.value;
  if (!area) return;
  if (isSpacePan) viewport.markSpacePanned();
  panSession = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY };
  viewport.panning.value = true;
  area.setPointerCapture(event.pointerId);
  event.preventDefault();
  event.stopPropagation();
}

function onStageAreaPointerDown(event: PointerEvent): void {
  if (event.button !== 0 || !event.isPrimary) return;
  if (viewport.panning.value || viewport.spaceHeld.value) return;
  if (event.shiftKey || event.metaKey || event.ctrlKey) return;
  if (routing.value) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest(".editor-stage, .transform-overlay, .path-overlay, .object-popover, [data-panel-id]")) {
    return;
  }
  if (playback.playing.value) playback.pause();
  if (selectedObjectIds.value.length > 0) editor.clearSelection();
}

function onStageAreaPointerMove(event: PointerEvent): void {
  onPanPointerMove(event);
  onWorkspacePointerMove(event);
}

function onPanPointerMove(event: PointerEvent): void {
  if (rightPanSession && rightPanSession.pointerId === event.pointerId) {
    if (!rightPanSession.moved) {
      if (Math.hypot(event.clientX - rightPanSession.startX, event.clientY - rightPanSession.startY) < RIGHT_PAN_THRESHOLD_PX) {
        return;
      }
      rightPanSession.moved = true;
      suppressNextContextMenu = true;
      contextMenu.closeMenu();
      viewport.panning.value = true;
      const area = stageAreaRef.value;
      if (area && !area.hasPointerCapture(event.pointerId)) {
        area.setPointerCapture(event.pointerId);
      }
    }
    const dx = event.clientX - rightPanSession.lastX;
    const dy = event.clientY - rightPanSession.lastY;
    rightPanSession.lastX = event.clientX;
    rightPanSession.lastY = event.clientY;
    viewport.panBy(dx, dy);
    return;
  }
  if (!panSession || panSession.pointerId !== event.pointerId) return;
  const dx = event.clientX - panSession.lastX;
  const dy = event.clientY - panSession.lastY;
  panSession.lastX = event.clientX;
  panSession.lastY = event.clientY;
  viewport.panBy(dx, dy);
}

function onPanPointerUp(event: PointerEvent): void {
  if (rightPanSession && rightPanSession.pointerId === event.pointerId) {
    const session = rightPanSession;
    rightPanSession = null;
    const area = stageAreaRef.value;
    if (area?.hasPointerCapture(event.pointerId)) area.releasePointerCapture(event.pointerId);
    if (session.moved) {
      viewport.panning.value = false;
      suppressNextContextMenu = true;
    } else if (event.type === "pointerup") {
      suppressNextContextMenu = true;
      openCanvasContextMenuFromEvent(session.clientX, session.clientY, session.target, session.altKey);
    }
    return;
  }
  if (!panSession || panSession.pointerId !== event.pointerId) return;
  const area = stageAreaRef.value;
  if (area?.hasPointerCapture(event.pointerId)) area.releasePointerCapture(event.pointerId);
  panSession = null;
  viewport.panning.value = false;
}

/** 与本地停在同一个关键帧的编辑者，才渲染他们的光标和选中框。 */
const sameFrameEditors = computed(() => {
  const current = selectedKeyframeId.value;
  if (!current || !isOnKeyframe.value) return [];
  return members.value.filter(
    (member) =>
      member.clientId !== selfClientId.value &&
      member.role === "editor" &&
      member.keyframeId === current,
  );
});

function onAssetDragOver(event: DragEvent): void {
  if (!canInteract.value || !event.dataTransfer?.types.includes(ASSET_MIME)) return;
  event.dataTransfer.dropEffect = "copy";
  assetDragOver.value = true;
}

async function onAssetDrop(event: DragEvent): Promise<void> {
  assetDragOver.value = false;
  if (!canInteract.value) return;
  const raw = event.dataTransfer?.getData(ASSET_MIME);
  const current = scene.value;
  const stage = stageRef.value;
  if (!raw || !current || !stage) return;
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
    <div
      ref="stageAreaRef"
      class="stage-area"
      :class="{ routing, 'space-pan': viewport.spaceHeld.value, panning: viewport.panning.value }"
      @wheel="onStageWheel"
      @pointerdown.capture="onPanPointerDownCapture"
      @pointerdown="onStageAreaPointerDown"
      @pointermove="onStageAreaPointerMove"
      @pointerup="onPanPointerUp"
      @pointercancel="onPanPointerUp"
      @lostpointercapture="onPanPointerUp"
      @pointerleave="onCanvasPointerLeave"
      @contextmenu.prevent="onStageAreaContextMenu"
    >
      <div ref="safeBoxRef" class="stage-safe-box">
        <div class="stage-host" :style="stageHostStyle">
          <div
            ref="stageRef"
            class="editor-stage"
            :class="{ dragging, routing, playing: playback.playing.value, 'no-drag': !canDrag && !playback.playing.value, 'asset-over': assetDragOver || !!assetDropPreview }"
            @dragover.prevent="onAssetDragOver"
            @dragleave="assetDragOver = false"
            @drop.prevent="onAssetDrop"
            @pointerdown="onCanvasPointerDown"
            @pointermove="onCanvasPointerMove"
            @pointerup="onCanvasPointerUp"
            @pointercancel="onCanvasPointerUp"
            @lostpointercapture="onCanvasPointerUp"
            @dblclick="onCanvasDblClick"
          >
            <SceneStage
              v-if="scene && playback.displayFrame.value"
              :scene="scene"
              :frame="playback.displayFrame.value"
              :time-ms="playback.displayTimeMs.value"
              :show-grid="grid"
              :show-snap-grid="snapEnabled && canInteract"
              :grid-divisions="GRID_DIVISIONS"
              :trail-mode="effectiveTrailMode"
              :selected-ids="canInteract ? selectedObjectIds : []"
              :primary-selected-id="canInteract ? selectedObjectId : ''"
              :zoom="viewport.zoom.value"
            />
          </div>
          <TransformOverlay v-if="isOnKeyframe && !routing" />
          <PathOverlay v-if="routing" />
          <div
            v-if="marqueeRect"
            class="marquee"
            :style="{
              left: marqueeRect.leftPct + '%',
              top: marqueeRect.topPct + '%',
              width: marqueeRect.widthPct + '%',
              height: marqueeRect.heightPct + '%',
            }"
          ></div>
          <template v-if="assetDropPreview">
            <svg
              class="asset-drop-preview"
              :viewBox="`0 0 ${assetDropPreview.arenaWidth} ${assetDropPreview.arenaHeight}`"
              aria-hidden="true"
            >
              <line
                :x1="assetDropPreview.x"
                y1="0"
                :x2="assetDropPreview.x"
                :y2="assetDropPreview.arenaHeight"
                stroke="rgba(255, 255, 255, 0.32)"
                stroke-width="1"
                stroke-dasharray="4 4"
              />
              <line
                x1="0"
                :y1="assetDropPreview.y"
                :x2="assetDropPreview.arenaWidth"
                :y2="assetDropPreview.y"
                stroke="rgba(255, 255, 255, 0.32)"
                stroke-width="1"
                stroke-dasharray="4 4"
              />
              <g :transform="`translate(${assetDropPreview.x} ${assetDropPreview.y})`" opacity="0.82">
                <g v-if="assetDropPreview.parts.rotatableSvg" v-html="assetDropPreview.parts.rotatableSvg" />
                <g v-if="assetDropPreview.parts.uprightSvg" v-html="assetDropPreview.parts.uprightSvg" />
              </g>
              <circle
                :cx="assetDropPreview.x"
                :cy="assetDropPreview.y"
                r="5"
                fill="none"
                :stroke="assetDropPreview.snapped ? '#ffd98a' : 'rgba(255, 255, 255, 0.85)'"
                stroke-width="1.5"
              />
            </svg>
            <div
              class="asset-drop-coords"
              :class="{ snapped: assetDropPreview.snapped }"
              :style="{ left: assetDropPreview.leftPct + '%', top: assetDropPreview.topPct + '%' }"
              aria-hidden="true"
            >
              {{ assetDropPreview.x }}, {{ assetDropPreview.y }}
            </div>
          </template>
        </div>
      </div>
      <RemotePresenceLayer
        v-if="!editor.isLite && isOnKeyframe"
        :stage-area-element="stageAreaRef"
        :stage-element="stageRef"
        :show-player="false"
        :same-frame-editors="sameFrameEditors"
        :show-cursor-trails="cursorTrailsEnabled"
        :zoom="viewport.zoom.value"
        :pan-x="viewport.panX.value"
        :pan-y="viewport.panY.value"
      />
    </div>

    <div class="floating-top-slot">
      <CanvasToolbar
        :focused="focused"
        :grid="grid"
        :routing="routing"
        :trail-mode="trailMode"
        :effective-trail-mode="effectiveTrailMode"
        :editable="isOnKeyframe"
        :same-frame-editor-count="sameFrameEditors.length"
        @focus-mode="emit('focusMode')"
        @toggle-grid="toggleGrid"
        @toggle-snap="toggleSnap"
        @cycle-trail="cycleTrailMode"
      />
    </div>

    <div class="floating-bottom-slot">
      <TimelinePanel />
    </div>

    <ObjectPropertiesPopover :stage-element="stageRef" :routing="routing" />
  </section>
</template>

<style scoped>
.canvas-column {
  position: absolute;
  inset: 0;
  min-width: 0;
  min-height: 0;
}
.stage-area {
  position: absolute;
  inset: 0;
  z-index: 1;
  overflow: hidden;
  padding:
    calc(var(--dock-top, 62px) + var(--dock-gap, 12px))
    calc(var(--dock-right, 0px) + var(--dock-gap, 12px) * 2)
    calc(var(--dock-bottom, 220px) + var(--dock-gap, 12px))
    calc(var(--dock-left, 0px) + var(--dock-gap, 12px) * 2);
}
.stage-safe-box {
  width: 100%;
  height: 100%;
  container-type: size;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: visible;
}
.stage-area.space-pan { cursor: grab; }
.stage-area.panning { cursor: grabbing; }
.stage-host { position: relative; width: min(100cqw, calc(100cqh * var(--arena-ratio))); aspect-ratio: var(--arena-ratio); max-width: 100%; max-height: 100%; flex: 0 0 auto; transform-origin: center center; }
.floating-top-slot {
  position: absolute;
  top: var(--dock-gap, 12px);
  left: calc(var(--dock-left, 0px) + var(--dock-gap, 12px) * 2);
  right: calc(var(--dock-right, 0px) + var(--dock-gap, 12px) * 2);
  display: flex;
  justify-content: center;
  pointer-events: none;
}
.floating-bottom-slot {
  position: absolute;
  bottom: var(--dock-gap, 12px);
  left: calc(var(--dock-left, 0px) + var(--dock-gap, 12px) * 2);
  right: calc(var(--dock-right, 0px) + var(--dock-gap, 12px) * 2);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  pointer-events: none;
}
.editor-stage { position: relative; width: 100%; height: 100%; cursor: crosshair; touch-action: none; user-select: none; }
.editor-stage :deep(g[data-id]) { cursor: grab; }
.editor-stage :deep(g.is-locked) { pointer-events: none; cursor: default; }
.editor-stage.playing :deep(g[data-id]) { cursor: pointer; }
.editor-stage :deep(g.is-selected) { filter: drop-shadow(0 0 1.3px white) drop-shadow(0 0 5px #81aaff); }
.editor-stage :deep(g.is-primary) { filter: drop-shadow(0 0 3px #1d4ed8) drop-shadow(0 0 7px rgba(29, 78, 216, 0.85)); }
.editor-stage.dragging, .editor-stage.dragging :deep(g) { cursor: grabbing; }
.editor-stage.no-drag { cursor: default; }
.editor-stage.asset-over { box-shadow: inset 0 0 0 2px rgba(15, 118, 110, 0.65); border-radius: 10px; }
.editor-stage.routing :deep(g[data-id]:not(.is-selected)) { opacity: .55; }
.marquee { position: absolute; border: 1px dashed #2563eb; background: rgba(37, 99, 235, 0.12); pointer-events: none; }
.asset-drop-preview {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 6;
}
.asset-drop-preview :deep(g image) { filter: drop-shadow(0 2px 3px rgba(18, 12, 10, 0.65)); }
.asset-drop-preview :deep([stroke="#b91c1c"]) { fill: #ff5228; fill-opacity: .33; stroke: #ff9560; stroke-width: 2; }
.asset-drop-preview :deep([stroke="#b45309"]) { stroke: #ffcf60; }
.asset-drop-preview :deep([stroke="#1d4ed8"]) { stroke: #7edaff; }
.asset-drop-coords {
  position: absolute;
  z-index: 7;
  transform: translate(12px, -28px);
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(24, 27, 34, 0.84);
  color: #f8fafc;
  border: 1px solid rgba(255, 255, 255, 0.18);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
  white-space: nowrap;
  pointer-events: none;
}
.asset-drop-coords.snapped {
  border-color: rgba(255, 217, 138, 0.72);
  color: #ffe3a8;
}
@media (max-width: 920px) {
  .canvas-column {
    position: relative;
    inset: auto;
    flex: 1;
    display: flex;
    flex-direction: column;
  }
  .floating-top-slot {
    order: -1;
    position: static;
    padding: 8px 8px 0;
  }
  .stage-area {
    position: relative;
    inset: auto;
    flex: 1 1 0;
    min-height: 0;
    padding: 8px 10px;
  }
  .floating-bottom-slot {
    position: static;
    padding: 0 8px;
  }
}
@media (max-height: 540px) {
  .stage-area { padding: 6px; }
}
</style>
