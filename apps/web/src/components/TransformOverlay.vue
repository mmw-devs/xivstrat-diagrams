<script setup lang="ts">
import { computed, ref } from "vue";
import type { Point } from "@xivstrat/diagram-core";
import { setObjectState, updateObject } from "@xivstrat/diagram-editor";
import { useEditorContext } from "../composables/editorContext";
import { clamp } from "../composables/utils";
import { computeShapeResize, polarOffset, rotationFromPoint, type ResizeHandleKind } from "../transformGeometry";

const editor = useEditorContext();
const {
  scene,
  room,
  origin,
  shapeObject,
  selectedObjectIds,
  selectedKeyframe,
  activePose,
  canvasMode,
  canDrag,
  stopCapturing,
  uiError,
} = editor;

const layerRef = ref<HTMLElement | null>(null);
const readout = ref<{ text: string; xPct: number; yPct: number } | null>(null);

const visibleShape = computed(() => {
  if (!canDrag.value) return null;
  if (!canvasMode.isIdle.value && !canvasMode.isTransforming.value) return null;
  if (selectedObjectIds.value.length !== 1) return null;
  const shape = shapeObject.value;
  const pose = activePose.value;
  const current = scene.value;
  if (!shape || shape.locked || !pose || !pose.visible || !current || !selectedKeyframe.value) return null;
  return { shape, pose, arena: current.arena, keyframeId: selectedKeyframe.value.id };
});

type HandleDef = {
  id: string;
  kind: "rotate" | ResizeHandleKind;
  x: number;
  y: number;
  label: string;
};

function toPct([x, y]: Point, arena: { width: number; height: number }) {
  return {
    left: `${clamp((x / arena.width) * 100, 0, 100)}%`,
    top: `${clamp((y / arena.height) * 100, 0, 100)}%`,
  };
}

const handles = computed<HandleDef[]>(() => {
  const ctx = visibleShape.value;
  if (!ctx) return [];
  const { shape, pose } = ctx;
  const center: Point = [pose.x, pose.y];
  const list: HandleDef[] = [];

  if (
    shape.shape === "circle" ||
    shape.shape === "stack" ||
    shape.shape === "knockback" ||
    shape.shape === "proximity" ||
    shape.shape === "tower" ||
    shape.shape === "eye" ||
    shape.shape === "rotate"
  ) {
    const [hx, hy] = [pose.x + shape.radius, pose.y];
    list.push({ id: "radius", kind: "radius", x: hx, y: hy, label: "拖动调整半径" });
  } else if (shape.shape === "ring") {
    list.push({ id: "outer", kind: "outerRadius", x: pose.x + shape.outerRadius, y: pose.y, label: "拖动调整外半径" });
    list.push({ id: "inner", kind: "innerRadius", x: pose.x - shape.innerRadius, y: pose.y, label: "拖动调整内半径" });
  } else if (shape.shape === "arc") {
    const [ox, oy] = polarOffset(center, shape.outerRadius, pose.rotation);
    const [ix, iy] = polarOffset(center, shape.innerRadius, pose.rotation);
    const [rx, ry] = polarOffset(center, shape.outerRadius + 26, pose.rotation);
    list.push({ id: "outer", kind: "outerRadius", x: ox, y: oy, label: "拖动调整外半径" });
    list.push({ id: "inner", kind: "innerRadius", x: ix, y: iy, label: "拖动调整内半径" });
    list.push({ id: "rotate", kind: "rotate", x: rx, y: ry, label: "拖动旋转（Shift 吸附 15°）" });
  } else if (
    shape.shape === "sector" ||
    shape.shape === "polygon" ||
    shape.shape === "exaflare" ||
    shape.shape === "starburst"
  ) {
    const [sx, sy] = polarOffset(center, shape.radius, pose.rotation);
    const [rx, ry] = polarOffset(center, shape.radius + 26, pose.rotation);
    list.push({ id: "radius", kind: "radius", x: sx, y: sy, label: "拖动调整半径" });
    list.push({ id: "rotate", kind: "rotate", x: rx, y: ry, label: "拖动旋转（Shift 吸附 15°）" });
  } else if (shape.shape === "line") {
    const halfLen = shape.length / 2;
    const [lx, ly] = polarOffset(center, halfLen, pose.rotation);
    const [rx, ry] = polarOffset(center, halfLen + 26, pose.rotation);
    list.push({ id: "length", kind: "length", x: lx, y: ly, label: "拖动调整长度" });
    list.push({ id: "rotate", kind: "rotate", x: rx, y: ry, label: "拖动旋转（Shift 吸附 15°）" });
  } else if (
    shape.shape === "rect" ||
    shape.shape === "triangle" ||
    shape.shape === "line-stack" ||
    shape.shape === "line-knockback" ||
    shape.shape === "line-knock-away"
  ) {
    const [wx, wy] = polarOffset(center, shape.width / 2, pose.rotation + 90);
    const [hx, hy] = polarOffset(center, shape.height / 2, pose.rotation + 180);
    const [rx, ry] = polarOffset(center, shape.height / 2 + 26, pose.rotation);
    list.push({ id: "width", kind: "width", x: wx, y: wy, label: "拖动调整宽度" });
    list.push({ id: "height", kind: "height", x: hx, y: hy, label: "拖动调整高度" });
    list.push({ id: "rotate", kind: "rotate", x: rx, y: ry, label: "拖动旋转（Shift 吸附 15°）" });
  }
  return list;
});

const rotateGuide = computed(() => {
  const ctx = visibleShape.value;
  if (!ctx) return null;
  const rotate = handles.value.find((h) => h.kind === "rotate");
  if (!rotate) return null;
  return {
    x1: ctx.pose.x,
    y1: ctx.pose.y,
    x2: rotate.x,
    y2: rotate.y,
  };
});

interface ActiveTransform {
  pointerId: number;
  kind: "rotate" | ResizeHandleKind;
  objectId: string;
  keyframeId: string;
  center: Point;
  rect: DOMRect;
  changed: boolean;
}

let active: ActiveTransform | null = null;

function pointerToArena(event: PointerEvent, rect: DOMRect, arena: { width: number; height: number }): Point {
  return [
    ((event.clientX - rect.left) / rect.width) * arena.width,
    ((event.clientY - rect.top) / rect.height) * arena.height,
  ];
}

function beginHandle(event: PointerEvent, handle: HandleDef): void {
  const ctx = visibleShape.value;
  const host = layerRef.value;
  if (!ctx || !host || active || event.button !== 0 || !event.isPrimary) return;
  const rect = host.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return;
  if (!canvasMode.startTransform(event.pointerId, ctx.shape.id)) return;

  stopCapturing();
  active = {
    pointerId: event.pointerId,
    kind: handle.kind,
    objectId: ctx.shape.id,
    keyframeId: ctx.keyframeId,
    center: [ctx.pose.x, ctx.pose.y],
    rect,
    changed: false,
  };
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  event.stopPropagation();
  event.preventDefault();
}

function moveHandle(event: PointerEvent): void {
  const state = active;
  const ctx = visibleShape.value;
  const connection = room.value;
  if (!state || !ctx || !connection || state.pointerId !== event.pointerId) return;

  const point = pointerToArena(event, state.rect, ctx.arena);
  if (state.kind === "rotate") {
    const rotation = rotationFromPoint(state.center, point, event.shiftKey);
    setObjectState(connection.doc, state.keyframeId, state.objectId, { rotation }, { origin: origin.value });
    readout.value = {
      text: `${rotation}°`,
      xPct: clamp((point[0] / ctx.arena.width) * 100, 6, 94),
      yPct: clamp((point[1] / ctx.arena.height) * 100 - 5, 6, 94),
    };
    state.changed = true;
    uiError.value = "";
    return;
  }

  const patch = computeShapeResize(ctx.shape, state.kind, state.center, point, ctx.pose.rotation);
  if (!patch) return;
  updateObject(connection.doc, state.objectId, patch, { origin: origin.value });
  const [label, value] =
    state.kind === "length"
      ? ["长度", patch.length]
      : state.kind === "width"
        ? ["宽度", patch.width]
        : state.kind === "height"
          ? ["高度", patch.height]
          : state.kind === "innerRadius"
            ? ["内半径", patch.innerRadius]
            : state.kind === "outerRadius"
              ? ["外半径", patch.outerRadius]
              : ["半径", patch.radius];
  readout.value = {
    text: `${label} ${value}`,
    xPct: clamp((point[0] / ctx.arena.width) * 100, 6, 94),
    yPct: clamp((point[1] / ctx.arena.height) * 100 - 5, 6, 94),
  };
  state.changed = true;
  uiError.value = "";
}

function endHandle(event: PointerEvent): void {
  const state = active;
  if (!state || state.pointerId !== event.pointerId) return;
  const target = event.currentTarget as HTMLElement;
  if (target.hasPointerCapture(state.pointerId)) target.releasePointerCapture(state.pointerId);
  active = null;
  readout.value = null;
  canvasMode.finishGesture();
  if (state.changed) stopCapturing();
  event.stopPropagation();
}
</script>

<template>
  <div v-if="visibleShape" ref="layerRef" class="transform-overlay" aria-hidden="false">
    <svg
      v-if="rotateGuide"
      class="guide-svg"
      :viewBox="`0 0 ${visibleShape.arena.width} ${visibleShape.arena.height}`"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <line
        :x1="rotateGuide.x1"
        :y1="rotateGuide.y1"
        :x2="rotateGuide.x2"
        :y2="rotateGuide.y2"
        stroke="#ffe085"
        stroke-width="2"
        stroke-dasharray="4 4"
      />
    </svg>
    <button
      v-for="handle in handles"
      :key="handle.id"
      type="button"
      class="transform-handle"
      :class="{ 'is-rotate': handle.kind === 'rotate' }"
      :style="toPct([handle.x, handle.y], visibleShape.arena)"
      :title="handle.label"
      :aria-label="handle.label"
      @pointerdown="beginHandle($event, handle)"
      @pointermove="moveHandle"
      @pointerup="endHandle"
      @pointercancel="endHandle"
      @lostpointercapture="endHandle"
    ></button>
    <div
      v-if="readout"
      class="transform-readout mono"
      :style="{ left: `${readout.xPct}%`, top: `${readout.yPct}%` }"
    >{{ readout.text }}</div>
  </div>
</template>

<style scoped>
.transform-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.guide-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.guide-svg line {
  vector-effect: non-scaling-stroke;
}
.transform-handle {
  position: absolute;
  width: 14px;
  height: 14px;
  padding: 0;
  border-radius: 50%;
  border: 2px solid #fff;
  background: var(--accent);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
  transform: translate(-50%, -50%);
  cursor: nwse-resize;
  pointer-events: auto;
  touch-action: none;
}
.transform-handle.is-rotate {
  background: #ffe085;
  border-color: #2b1e1c;
  cursor: grab;
}
.transform-handle.is-rotate:active {
  cursor: grabbing;
}
.transform-readout {
  position: absolute;
  transform: translate(-50%, -100%);
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(34, 26, 22, 0.9);
  color: #fff6e5;
  font-size: 11px;
  white-space: nowrap;
  pointer-events: none;
}
</style>
