<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Scene, TrajectoryPoint } from "@xivstrat/diagram-core";
import { buildSceneTrails, selectVisibleTrails, type TrailMode } from "../trails";

const props = withDefaults(
  defineProps<{
    scene: Scene;
    timeMs: number;
    mode: TrailMode;
    selectedIds?: readonly string[];
    activeWindowMs?: number;
    zoom?: number;
  }>(),
  {
    selectedIds: () => [],
    activeWindowMs: 2000,
    zoom: 1,
  },
);

const canvasRef = ref<HTMLCanvasElement | null>(null);
const canvasSize = ref({ width: 0, height: 0, dpr: 1 });
let observer: ResizeObserver | null = null;

// 仅在场景变化或尾迹从关闭变为开启时采样轨迹，60fps 播放期间只裁剪缓存点。
const cachedTrails = computed(() => (props.mode === "off" ? [] : buildSceneTrails(props.scene)));

function strokePolyline(
  ctx: CanvasRenderingContext2D,
  points: readonly TrajectoryPoint[],
  scaleX: number,
  scaleY: number,
): void {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0]!.x * scaleX, points[0]!.y * scaleY);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i]!.x * scaleX, points[i]!.y * scaleY);
  }
  ctx.stroke();
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  from: TrajectoryPoint,
  to: TrajectoryPoint,
  scaleX: number,
  scaleY: number,
  color: string,
  alpha: number,
  size: number,
): void {
  const dx = (to.x - from.x) * scaleX;
  const dy = (to.y - from.y) * scaleY;
  const length = Math.hypot(dx, dy);
  if (length < 1.5) return;
  const angle = Math.atan2(dy, dx);
  const tipX = to.x * scaleX;
  const tipY = to.y * scaleY;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(tipX, tipY);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-size * 1.4, -size * 0.72);
  ctx.lineTo(-size * 1.05, 0);
  ctx.lineTo(-size * 1.4, size * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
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

  if (props.mode === "off") return;
  const arena = props.scene.arena;
  if (!(arena.width > 0 && arena.height > 0)) return;

  const trails = selectVisibleTrails(cachedTrails.value, {
    mode: props.mode,
    timeMs: props.timeMs,
    selectedIds: props.selectedIds,
    activeWindowMs: props.activeWindowMs,
  });
  if (trails.length === 0) return;

  const scaleX = width / arena.width;
  const scaleY = height / arena.height;
  const baseWidth = Math.max(1.8, Math.min(3.5, Math.min(scaleX, scaleY) * 2.8));

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const trail of trails) {
    if (trail.fadeTail) {
      const pts = trail.completedPoints;
      const count = pts.length - 1;
      for (let i = 0; i < count; i += 1) {
        const ratio = (i + 1) / count;
        const a = pts[i]!;
        const b = pts[i + 1]!;
        ctx.save();
        ctx.globalAlpha = 0.08 + ratio * 0.72;
        ctx.strokeStyle = trail.color;
        ctx.lineWidth = baseWidth * (0.45 + ratio * 0.75);
        ctx.beginPath();
        ctx.moveTo(a.x * scaleX, a.y * scaleY);
        ctx.lineTo(b.x * scaleX, b.y * scaleY);
        ctx.stroke();
        ctx.restore();
      }
      if (pts.length >= 2) {
        drawArrow(ctx, pts[pts.length - 2]!, pts[pts.length - 1]!, scaleX, scaleY, trail.color, 0.85, baseWidth * 2.4);
      }
      continue;
    }

    // 非当前段淡显虚线，避免全时段模式糊成一团。
    const baseAlpha = trail.emphasized ? 0.86 : 0.42;

    if (trail.remainingPoints.length >= 2) {
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.globalAlpha = trail.emphasized ? 0.48 : 0.28;
      ctx.strokeStyle = "rgba(26, 20, 16, 0.7)";
      ctx.lineWidth = baseWidth + 1.8;
      strokePolyline(ctx, trail.remainingPoints, scaleX, scaleY);
      ctx.strokeStyle = trail.color;
      ctx.lineWidth = baseWidth * 0.85;
      strokePolyline(ctx, trail.remainingPoints, scaleX, scaleY);
      ctx.restore();

      const last = trail.remainingPoints.length - 1;
      drawArrow(
        ctx,
        trail.remainingPoints[last - 1]!,
        trail.remainingPoints[last]!,
        scaleX,
        scaleY,
        trail.color,
        trail.emphasized ? 0.65 : 0.38,
        baseWidth * 2.4,
      );
    }

    if (trail.completedPoints.length >= 2) {
      ctx.save();
      ctx.globalAlpha = baseAlpha * 0.65;
      ctx.strokeStyle = "rgba(26, 20, 16, 0.75)";
      ctx.lineWidth = baseWidth + 2;
      strokePolyline(ctx, trail.completedPoints, scaleX, scaleY);
      ctx.globalAlpha = baseAlpha;
      ctx.strokeStyle = trail.color;
      ctx.lineWidth = baseWidth;
      strokePolyline(ctx, trail.completedPoints, scaleX, scaleY);
      ctx.restore();

      const start = trail.completedPoints[0]!;
      ctx.save();
      ctx.globalAlpha = baseAlpha * 0.8;
      ctx.fillStyle = trail.color;
      ctx.beginPath();
      ctx.arc(start.x * scaleX, start.y * scaleY, Math.max(2.2, baseWidth * 1.1), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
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
  [cachedTrails, () => props.timeMs, () => props.mode, () => props.selectedIds, () => props.activeWindowMs, canvasSize],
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
