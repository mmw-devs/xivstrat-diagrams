<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Arena } from "@xivstrat/diagram-core";
import arenaSvgUrl from "../arena.svg";
import { markAssetUnavailable, resolveBackgroundUrl } from "../assets";
import { GRID_DIVISIONS } from "../gridSnap";

const props = withDefaults(
  defineProps<{
    arena: Arena;
    showGrid?: boolean;
    showSnapGrid?: boolean;
    gridDivisions?: number;
    zoom?: number;
  }>(),
  {
    showGrid: true,
    showSnapGrid: false,
    gridDivisions: GRID_DIVISIONS,
    zoom: 1,
  },
);

const canvasRef = ref<HTMLCanvasElement | null>(null);
const canvasSize = ref({ width: 0, height: 0, dpr: 1 });
const imageTick = ref(0);

interface CachedImage {
  status: "loading" | "loaded" | "error";
  image: HTMLImageElement;
}

const imageCache = new Map<string, CachedImage>();
let observer: ResizeObserver | null = null;

function ensureImage(url: string, isExternal: boolean): HTMLImageElement | null {
  const cached = imageCache.get(url);
  if (cached) {
    return cached.status === "loaded" ? cached.image : null;
  }
  const image = new Image();
  image.decoding = "async";
  const entry: CachedImage = { status: "loading", image };
  imageCache.set(url, entry);
  image.onload = () => {
    entry.status = "loaded";
    imageTick.value += 1;
  };
  image.onerror = () => {
    entry.status = "error";
    imageCache.delete(url);
    if (isExternal) markAssetUnavailable(url);
    imageTick.value += 1;
  };
  image.src = url;
  return null;
}

const backgroundUrl = computed(() => resolveBackgroundUrl(props.arena.background?.assetId));

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  width: number,
  height: number,
): void {
  const natW = image.naturalWidth || width;
  const natH = image.naturalHeight || height;
  if (!(natW > 0 && natH > 0)) return;
  const scale = Math.max(width / natW, height / natH);
  const drawW = natW * scale;
  const drawH = natH * scale;
  ctx.drawImage(image, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
}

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

  // 1. 默认暖暗径向渐变底色，与旧版舞台外观保持一致。
  const rx = width * 0.5;
  const ry = height * 0.5;
  const radius = Math.max(width, height) * 0.72;
  const gradient = ctx.createRadialGradient(rx, ry, 0, rx, ry, radius);
  gradient.addColorStop(0, "#594535");
  gradient.addColorStop(1, "#382e29");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  // 2. 高分辨率副本背景图（若已配置且加载成功）。
  const extUrl = backgroundUrl.value;
  const extImage = extUrl ? ensureImage(extUrl, true) : null;
  if (extImage) {
    drawCoverImage(ctx, extImage, width, height);
  }

  // 3. 静态辅助网格：无外部背景图时绘制默认 arena.svg，有背景图时叠轻量半透明线。
  const divisions = Math.max(2, Math.round(props.gridDivisions));
  if (props.showGrid) {
    if (!extImage) {
      const fallback = ensureImage(arenaSvgUrl, false);
      if (fallback) ctx.drawImage(fallback, 0, 0, width, height);
    } else {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 244, 224, 0.22)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < divisions; i += 1) {
        const x = (width * i) / divisions;
        const y = (height * i) / divisions;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  // 4. 网格吸附交点提示。
  if (props.showSnapGrid) {
    ctx.save();
    ctx.fillStyle = "rgba(255, 224, 168, 0.78)";
    for (let ix = 0; ix <= divisions; ix += 1) {
      const x = (width * ix) / divisions;
      for (let iy = 0; iy <= divisions; iy += 1) {
        const y = (height * iy) / divisions;
        ctx.beginPath();
        ctx.arc(x, y, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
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
    () => props.arena.width,
    () => props.arena.height,
    backgroundUrl,
    () => props.showGrid,
    () => props.showSnapGrid,
    () => props.gridDivisions,
    canvasSize,
    imageTick,
  ],
  draw,
  { flush: "post" },
);
</script>

<template>
  <canvas ref="canvasRef" class="arena-backdrop-canvas" aria-hidden="true"></canvas>
</template>

<style scoped>
.arena-backdrop-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  pointer-events: none;
}
</style>
