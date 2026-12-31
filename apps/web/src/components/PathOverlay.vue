<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { buildRoutePolyline, type Point } from "@xivstrat/diagram-core";
import { useEditorContext } from "../composables/editorContext";
import { buildPathContextMenu } from "../composables/editorContextMenus";
import { clamp, round1 } from "../composables/utils";
import { MAX_WAYPOINTS, simplifyStroke } from "../pathGeometry";
import { snapPoint, snapStroke } from "../gridSnap";

const editor = useEditorContext();
const { path, scene, uiError, shouldSnap, contextMenu } = editor;
const arena = computed(() => scene.value!.arena);
const layer = ref<HTMLElement>();
const preview = shallowRef<{ via: Point[]; end: Point }>();
const via = computed(() => preview.value?.via ?? path.segment?.via ?? []);
const end = computed(() => preview.value?.end ?? path.segment?.end);
const points = computed(() => path.segment && end.value ? [path.segment.start, ...via.value, end.value] : []);
const sameEnds = computed(() => path.segment && end.value &&
  path.segment.start[0] === end.value[0] && path.segment.start[1] === end.value[1]);
const line = computed(() =>
  buildRoutePolyline(points.value, path.curve).map((point) => point.join(",")).join(" "),
);

interface Gesture {
  pointer: number;
  signature: string;
  mode: "add" | "draw" | "move" | "end";
  index: number;
  rect: DOMRect;
  down: Point;
  offset: Point;
  moved: boolean;
  stroke: Point[];
}

let gesture: Gesture | undefined;
const pixelDistance = (a: Point, b: Point, rect: DOMRect) => Math.hypot(
  (a[0] - b[0]) * rect.width / arena.value.width,
  (a[1] - b[1]) * rect.height / arena.value.height,
);

function locate(event: PointerEvent, rect: DOMRect, [dx, dy]: Point = [0, 0]): Point {
  const { width, height } = arena.value;
  return [
    clamp(round1((event.clientX - rect.left) * width / rect.width + dx), 0, width),
    clamp(round1((event.clientY - rect.top) * height / rect.height + dy), 0, height),
  ];
}

function position([x, y]: Point) {
  return { left: x / arena.value.width * 100 + "%", top: y / arena.value.height * 100 + "%" };
}

function begin(event: PointerEvent) {
  const route = path.segment;
  if (!route || gesture || event.button !== 0 || !event.isPrimary || path.unavailable) return;
  const host = layer.value!;
  const rect = host.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const target = event.target as Element;
  if (path.tool !== "draw" && target.closest(".start")) return;
  const hit = target.closest<HTMLElement>("[data-point],[data-edge],[data-end]");
  const mode = path.tool === "draw" ? "draw"
    : hit?.hasAttribute("data-point") ? "move" : hit?.hasAttribute("data-end") ? "end" : "add";
  const index = Number(hit?.dataset.point ?? hit?.dataset.edge ?? route.via.length);
  if (mode === "add" && route.via.length >= MAX_WAYPOINTS) return;
  const down = locate(event, rect);
  // 从手柄边缘按下时，保留指针到点中心的偏移，最后再限制场地边界。
  const origin = mode === "move" ? route.via[index] : mode === "end" ? route.end : null;
  const offset: Point = origin ? [origin[0] - down[0], origin[1] - down[1]] : [0, 0];
  const stroke = [route.start];
  if (mode === "draw" && pixelDistance(down, route.start, rect) > 12) stroke.push(down);
  gesture = { mode, index, rect, offset, down: [event.clientX, event.clientY], stroke, pointer: event.pointerId, signature: path.signature, moved: false };
  host.focus({ preventScroll: true });
  host.setPointerCapture(event.pointerId);
  path.selected = mode === "move" ? index : -1;
  event.preventDefault();
}

function pointAt(event: PointerEvent, drag: Gesture): Point {
  const point = locate(event, drag.rect, drag.offset);
  return shouldSnap(event) ? snapPoint(point, arena.value) : point;
}

function move(event: PointerEvent) {
  const drag = gesture;
  const route = path.segment;
  if (!drag || drag.pointer !== event.pointerId || !route) return;
  if (!drag.moved && Math.hypot(event.clientX - drag.down[0], event.clientY - drag.down[1]) < 3) return;
  drag.moved = true;
  if (drag.mode === "draw") {
    const point = locate(event, drag.rect);
    const stroke = drag.stroke;
    if (pixelDistance(stroke[stroke.length - 1], point, drag.rect) >= 2) stroke.push(point);
    const snap = shouldSnap(event);
    if (!snap && event.type !== "pointerup") {
      preview.value = { via: stroke.slice(1), end: point };
      return;
    }
    // 保留原始采样，切换 Alt 时仍能恢复自由笔迹。开启网格时预览和提交沿用同一条折线。
    const target = !snap && pixelDistance(point, route.end, drag.rect) <= 14 ? route.end : point;
    const tolerance = arena.value.width / drag.rect.width * 4;
    let count = stroke.length;
    while (count > 1 && pixelDistance(stroke[count - 1], target, drag.rect) < 12) count--;
    const bends = simplifyStroke([...stroke.slice(0, count), target], tolerance);
    preview.value = snap
      ? snapStroke([route.start, ...bends, target], arena.value)
      : { via: bends, end: target };
    return;
  }
  const point = pointAt(event, drag);
  const next = route.via.slice();
  if (drag.mode === "move") next[drag.index] = point;
  if (drag.mode === "add") next.splice(drag.index, 0, point);
  preview.value = { via: next, end: drag.mode === "end" ? point : route.end };
}

function cancel(event?: PointerEvent) {
  const active = gesture;
  if (!active || (event && active.pointer !== event.pointerId)) return;
  gesture = undefined;
  preview.value = undefined;
  if (layer.value?.hasPointerCapture(active.pointer)) layer.value.releasePointerCapture(active.pointer);
}

function finish(event: PointerEvent) {
  const drag = gesture;
  const route = path.segment;
  if (!drag || drag.pointer !== event.pointerId || !route) return;
  move(event);
  const final = preview.value;
  cancel();
  if (drag.mode === "draw") {
    if (!final) return;
    path.commit(final.via, final.end, drag.signature);
    path.tool = "points";
    return;
  }
  if (!drag.moved && drag.mode !== "add") return;
  const bends = final?.via ?? route.via.slice();
  if (!final) bends.splice(drag.index, 0, pointAt(event, drag));
  if (drag.mode === "add" && shouldSnap(event)) {
    const [x, y] = bends[drag.index];
    const before = bends[drag.index - 1] ?? route.start;
    const after = bends[drag.index + 1] ?? route.end;
    if ([before, after].some(([a, b]) => x === a && y === b)) return;
  }
  if (path.commit(bends, final?.end, drag.signature) && drag.mode !== "end") path.selected = drag.index;
}

function onPathContextMenu(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target : null;
  const hit = target?.closest<HTMLElement>("[data-point]");
  const idx = hit ? Number(hit.dataset.point) : -1;
  if (idx >= 0) path.selected = idx;
  contextMenu.openMenu(event.clientX, event.clientY, buildPathContextMenu(editor, idx));
}

watch(() => path.tool, () => cancel());
watch(() => path.signature, () => {
  if (!gesture) return;
  cancel();
  if (path.editing) uiError.value = "路径已更新，本次拖动已取消。";
}, { flush: "sync" });
</script>

<template>
  <div v-if="path.segment && end" ref="layer" tabindex="-1" class="path-overlay" :class="{ drawing: path.tool === 'draw' }"
    @pointerdown="begin" @pointermove="move" @pointerup="finish" @pointercancel="cancel" @lostpointercapture="cancel"
    @contextmenu.prevent.stop="onPathContextMenu">
    <svg preserveAspectRatio="none" :viewBox="`0 0 ${arena.width} ${arena.height}`" aria-hidden="true" class="guides">
      <polyline :points="line" stroke="#261d19" stroke-width="6" stroke-opacity=".8" />
      <polyline :points="line" stroke="#ffe085" stroke-width="3" />
      <line v-for="(point, i) in path.tool === 'points' ? points.slice(1) : []" :key="i" :data-edge="i"
        :x1="points[i][0]" :y1="points[i][1]" :x2="point[0]" :y2="point[1]"
        stroke="transparent" stroke-width="16" />
    </svg>
    <span v-if="!sameEnds" class="endpoint start" title="起点由上一帧决定" :style="position(path.segment.start)">起</span>
    <span class="endpoint end" :class="{ combined: sameEnds }" :style="position(end)" data-end title="拖动终点，调整目标关键帧位置">{{ sameEnds ? '起终' : '终' }}</span>
    <template v-if="path.tool === 'points'">
      <button v-for="(point, i) in via" :key="i" type="button" class="waypoint"
        :data-point="i" :style="position(point)" :aria-pressed="path.selected === i"
        :aria-label="`途经点 ${i + 1}`" :title="`途经点 ${i + 1}（${point.join('，')}）`"
        @focus="path.selected = i" @click="path.selected = i">
        <span>{{ i + 1 }}</span>
      </button>
    </template>
  </div>
</template>

<style scoped>
.path-overlay { outline: none; position: absolute; inset: 0; cursor: crosshair; touch-action: none; user-select: none; }
.guides { position: absolute; inset: 0; width: 100%; height: 100%; fill: none; overflow: visible; }
.guides > * { vector-effect: non-scaling-stroke; stroke-linecap: round; stroke-linejoin: round; }
.guides line { pointer-events: stroke; cursor: copy; }
.waypoint, .endpoint { position: absolute; transform: translate(-50%, -50%); display: grid; place-items: center; border-radius: 50%; }
.endpoint { width: 28px; height: 28px; font-size: 12px; font-weight: 700; border: 2px solid white; box-shadow: 0 1px 5px #241a1acc; }
.start { background: #096a60; color: white; cursor: default; }
.end.combined { width: 38px; border-radius: 14px; }
.end { z-index: 1; cursor: grab; background: #ffdf88; color: #382811; }
.waypoint { border: none; padding: 0; background: transparent; width: 36px; height: 36px; cursor: grab; }
.waypoint span { display: grid; place-items: center; width: 23px; height: 23px; font-size: 12px; font-weight: 700; border: 2px solid white; color: #302458; border-radius: 50%; background: #ffe085; box-shadow: 0 1px 5px #2b1e1c; }
.waypoint[aria-pressed=true] { z-index: 2; }
.waypoint:hover span, .waypoint[aria-pressed=true] span { color: white; background: var(--accent); box-shadow: 0 0 0 4px #e4dcff70; }
.drawing .endpoint, .drawing .guides line { pointer-events: none; }
.drawing { cursor: crosshair; }
</style>
