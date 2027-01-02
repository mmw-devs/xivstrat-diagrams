<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Scene } from "@xivstrat/diagram-core";
import { drawMotionTrails } from "../canvas/trails";
import type { StageSurface } from "../canvas/theme";
import { buildSceneTrails, type TrailMode } from "../trails";

const props = withDefaults(
  defineProps<{
    scene: Scene;
    timeMs: number;
    mode: TrailMode;
    surface?: StageSurface;
    selectedIds?: readonly string[];
    activeWindowMs?: number;
    zoom?: number;
  }>(),
  {
    surface: "light",
    selectedIds: () => [],
    activeWindowMs: 2000,
    zoom: 1,
  },
);

const canvasRef = ref<HTMLCanvasElement | null>(null);
const canvasSize = ref({ width: 0, height: 0, dpr: 1 });
let observer: ResizeObserver | null = null;

// 仅在场景变化、表面配色变化或尾迹从关闭变为开启时采样轨迹，60fps 播放期间只裁剪缓存点。
const cachedTrails = computed(() =>
  props.mode === "off" ? [] : buildSceneTrails(props.scene, 40, props.surface),
);

function draw(): void {
  const canvas = canvasRef.value;
  const { width, height, dpr } = canvasSize.value;
  if (!canvas || !(width > 0 && height > 0)) return;

  const pixelW = Math.max(1, Math.round(width * dpr));
  const pixelH = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  drawMotionTrails(ctx, {
    width,
    height,
    arenaWidth: props.scene.arena.width,
    arenaHeight: props.scene.arena.height,
    trails: cachedTrails.value,
    timeMs: props.timeMs,
    mode: props.mode,
    selectedIds: props.selectedIds,
    activeWindowMs: props.activeWindowMs,
    surface: props.surface,
  });
}

function measure(): void {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const baseWidth = canvas.clientWidth || rect.width;
  const baseHeight = canvas.clientHeight || rect.height;
  const dpr = Math.min((window.devicePixelRatio || 1) * Math.max(1, props.zoom), 4);
  canvasSize.value = { width: baseWidth, height: baseHeight, dpr };
}

onMounted(() => {
  measure();
  if (typeof ResizeObserver !== "undefined" && canvasRef.value) {
    observer = new ResizeObserver(measure);
    observer.observe(canvasRef.value);
  }
  draw();
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
});

watch(
  () => props.zoom,
  () => {
    measure();
  },
);

watch(
  [
    cachedTrails,
    () => props.timeMs,
    () => props.mode,
    () => props.surface,
    () => props.selectedIds,
    () => props.activeWindowMs,
    canvasSize,
  ],
  draw,
  { flush: "post" },
);
</script>

<template>
  <canvas ref="canvasRef" class="motion-trail-canvas" aria-hidden="true"></canvas>
</template>

<style scoped>
.motion-trail-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  pointer-events: none;
}
</style>
