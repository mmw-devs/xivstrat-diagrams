<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { drawCursorTrails } from "../canvas/cursorTrails";
import { useEditorContext } from "../composables/editorContext";
import { arenaPointToOverlayPx, CURSOR_TRAIL_LIFETIME_MS, CursorTrailTracker } from "../cursorTrails";
import type { MemberInfo } from "../realtime";

const props = withDefaults(
  defineProps<{
    stageAreaElement: HTMLElement | null;
    stageElement: HTMLElement | null;
    showPlayer: boolean;
    sameFrameEditors: MemberInfo[];
    showCursorTrails?: boolean;
    zoom?: number;
    panX?: number;
    panY?: number;
  }>(),
  {
    showCursorTrails: true,
    zoom: 1,
    panX: 0,
    panY: 0,
  },
);

const { scene, frame, selectedKeyframeId } = useEditorContext();

interface OverlayGeometry {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  stageWidth: number;
  stageHeight: number;
  dpr: number;
}

const trailCanvasRef = ref<HTMLCanvasElement | null>(null);
const tracker = new CursorTrailTracker();
const overlayGeo = ref<OverlayGeometry>({
  width: 0,
  height: 0,
  offsetX: 0,
  offsetY: 0,
  stageWidth: 0,
  stageHeight: 0,
  dpr: 1,
});
let rafId = 0;
let observer: ResizeObserver | null = null;

function stopAnimation(): void {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

function clearCanvas(): void {
  const canvas = trailCanvasRef.value;
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function measureOverlay(): void {
  const area = props.stageAreaElement;
  const stage = props.stageElement;
  if (!area || !stage) {
    overlayGeo.value = { width: 0, height: 0, offsetX: 0, offsetY: 0, stageWidth: 0, stageHeight: 0, dpr: 1 };
    return;
  }
  const areaRect = area.getBoundingClientRect();
  const stageRect = (stage.querySelector("svg") ?? stage).getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  overlayGeo.value = {
    width: areaRect.width,
    height: areaRect.height,
    offsetX: stageRect.left - areaRect.left,
    offsetY: stageRect.top - areaRect.top,
    stageWidth: stageRect.width,
    stageHeight: stageRect.height,
    dpr,
  };
}

function renderTrails(nowMs: number): boolean {
  const canvas = trailCanvasRef.value;
  const current = scene.value;
  const { width, height, offsetX, offsetY, stageWidth, stageHeight, dpr } = overlayGeo.value;
  if (!canvas || !current || !(width > 0 && height > 0 && stageWidth > 0 && stageHeight > 0)) return false;

  const pixelW = Math.max(1, Math.round(width * dpr));
  const pixelH = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return false;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  if (!props.showCursorTrails || props.showPlayer) return false;

  const trails = tracker.getActiveTrails(nowMs);
  if (trails.length > 0) {
    drawCursorTrails(ctx, {
      width,
      height,
      arenaWidth: current.arena.width,
      arenaHeight: current.arena.height,
      offsetX,
      offsetY,
      stageWidth,
      stageHeight,
      trails,
      nowMs,
      lifetimeMs: CURSOR_TRAIL_LIFETIME_MS,
    });
  }
  return tracker.hasPoints();
}

function ensureAnimation(): void {
  if (rafId || !props.showCursorTrails || props.showPlayer || !tracker.hasPoints()) return;
  const tick = (nowMs: number): void => {
    rafId = 0;
    const stillActive = renderTrails(nowMs);
    if (stillActive && props.showCursorTrails && !props.showPlayer) {
      rafId = requestAnimationFrame(tick);
    }
  };
  rafId = requestAnimationFrame(tick);
}

function resetTrails(): void {
  stopAnimation();
  tracker.clear();
  clearCanvas();
}

const remoteCursors = computed(() => {
  const current = scene.value;
  const geo = overlayGeo.value;
  if (!current || !(geo.stageWidth > 0 && geo.stageHeight > 0)) return [];
  const transform = {
    offsetX: geo.offsetX,
    offsetY: geo.offsetY,
    stageWidth: geo.stageWidth,
    stageHeight: geo.stageHeight,
    arenaWidth: current.arena.width,
    arenaHeight: current.arena.height,
  };
  return props.sameFrameEditors
    .filter((member) => member.cursor)
    .flatMap((member) => {
      const px = arenaPointToOverlayPx(member.cursor!, transform);
      if (!px) return [];
      return [
        {
          clientId: member.clientId,
          name: member.name,
          color: member.color,
          left: `${px.x}px`,
          top: `${px.y}px`,
        },
      ];
    });
});

interface RemoteBox {
  key: string;
  name: string;
  color: string;
  left: string;
  top: string;
  width: string;
  height: string;
}

const remoteBoxes = ref<RemoteBox[]>([]);
const remoteSelectionSignature = computed(() =>
  props.sameFrameEditors
    .map((member) => `${member.clientId}:${member.selectedObjectIds.join(",")}`)
    .join("|"),
);

/** 选中框由 SVG 图元的实际包围盒换算成工作区像素坐标，与缩放平移严格对齐。 */
function refreshRemoteBoxes(): void {
  const stage = props.stageElement;
  const current = scene.value;
  const svg = stage?.querySelector("svg");
  const geo = overlayGeo.value;
  if (!stage || !current || !svg || props.showPlayer || !(geo.stageWidth > 0 && geo.stageHeight > 0)) {
    remoteBoxes.value = [];
    return;
  }
  const transform = {
    offsetX: geo.offsetX,
    offsetY: geo.offsetY,
    stageWidth: geo.stageWidth,
    stageHeight: geo.stageHeight,
    arenaWidth: current.arena.width,
    arenaHeight: current.arena.height,
  };
  const boxes: RemoteBox[] = [];
  for (const member of props.sameFrameEditors) {
    for (const id of member.selectedObjectIds) {
      const group = svg.querySelector<SVGGElement>(`g[data-id="${CSS.escape(id)}"]`);
      if (!group) continue;
      let bbox: DOMRect;
      try {
        bbox = group.getBBox();
      } catch {
        continue;
      }
      const topLeft = arenaPointToOverlayPx({ x: bbox.x, y: bbox.y }, transform);
      const bottomRight = arenaPointToOverlayPx(
        { x: bbox.x + bbox.width, y: bbox.y + bbox.height },
        transform,
      );
      if (!topLeft || !bottomRight || bottomRight.x <= topLeft.x || bottomRight.y <= topLeft.y) continue;
      boxes.push({
        key: `${member.clientId}:${id}`,
        name: member.name,
        color: member.color,
        left: `${topLeft.x}px`,
        top: `${topLeft.y}px`,
        width: `${bottomRight.x - topLeft.x}px`,
        height: `${bottomRight.y - topLeft.y}px`,
      });
    }
  }
  remoteBoxes.value = boxes;
}

function bindObservers(): void {
  observer?.disconnect();
  if (typeof ResizeObserver === "undefined") {
    observer = null;
    return;
  }
  observer = new ResizeObserver(() => {
    measureOverlay();
    refreshRemoteBoxes();
    if (props.showCursorTrails && !props.showPlayer && tracker.hasPoints()) {
      renderTrails(performance.now());
    }
  });
  if (props.stageAreaElement) observer.observe(props.stageAreaElement);
  if (props.stageElement) observer.observe(props.stageElement);
}

watch(
  [
    () => props.stageAreaElement,
    () => props.stageElement,
    () => props.zoom,
    () => props.panX,
    () => props.panY,
    () => scene.value?.arena.width,
    () => scene.value?.arena.height,
  ],
  async () => {
    await nextTick();
    measureOverlay();
    refreshRemoteBoxes();
    if (props.showCursorTrails && !props.showPlayer && tracker.hasPoints()) {
      renderTrails(performance.now());
    }
  },
  { immediate: true, flush: "post" },
);

watch(
  [() => props.stageAreaElement, () => props.stageElement],
  () => {
    bindObservers();
  },
  { flush: "post" },
);

watch(
  [frame, selectedKeyframeId, remoteSelectionSignature, () => props.showPlayer, () => props.stageElement],
  async () => {
    await nextTick();
    refreshRemoteBoxes();
  },
  { immediate: true, flush: "post" },
);

watch(
  () => props.sameFrameEditors,
  (editors) => {
    if (!props.showCursorTrails || props.showPlayer) {
      resetTrails();
      return;
    }
    const activeIds = new Set(editors.map((member) => member.clientId));
    tracker.retainClients(activeIds);
    const now = performance.now();
    for (const member of editors) {
      tracker.push(member.clientId, member.color, member.cursor, now);
    }
    if (renderTrails(now)) ensureAnimation();
    else stopAnimation();
  },
);

watch(
  [selectedKeyframeId, () => props.showCursorTrails, () => props.showPlayer],
  () => {
    resetTrails();
  },
);

onMounted(() => {
  measureOverlay();
  bindObservers();
});

onBeforeUnmount(() => {
  stopAnimation();
  observer?.disconnect();
  observer = null;
  tracker.clear();
});
</script>

<template>
  <div class="remote-layer" aria-hidden="true">
    <canvas ref="trailCanvasRef" class="remote-cursor-trail-canvas" aria-hidden="true"></canvas>
    <div
      v-for="box in remoteBoxes"
      :key="box.key"
      class="remote-selection"
      :style="{
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        borderColor: box.color,
      }"
    >
      <span class="remote-selection-name" :style="{ backgroundColor: box.color }">{{ box.name }}</span>
    </div>
    <div
      v-for="cursor in remoteCursors"
      :key="cursor.clientId"
      class="remote-cursor"
      :style="{ left: cursor.left, top: cursor.top }"
    >
      <svg class="remote-cursor-arrow" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path
          d="M1 1l5.2 12.6 1.9-5.1 5.1-1.9z"
          :fill="cursor.color"
          stroke="#ffffff"
          stroke-width="1"
        ></path>
      </svg>
      <span class="remote-cursor-name" :style="{ backgroundColor: cursor.color }">{{ cursor.name }}</span>
    </div>
  </div>
</template>

<style scoped>
.remote-layer { position: absolute; inset: 0; pointer-events: none; overflow: hidden; z-index: 5; }
.remote-cursor-trail-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; }
.remote-selection { position: absolute; border: 2px dashed; border-radius: 4px; box-sizing: border-box; }
.remote-selection-name { position: absolute; left: -2px; top: -20px; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 6px; border-radius: 4px 4px 4px 0; color: #fff; font-size: 11px; line-height: 16px; }
.remote-cursor { position: absolute; width: 0; height: 0; }
.remote-cursor-arrow { position: absolute; left: -1px; top: -1px; filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.25)); }
.remote-cursor-name { position: absolute; left: 13px; top: 14px; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 6px; border-radius: 4px 4px 4px 0; color: #fff; font-size: 11px; line-height: 16px; }
</style>
