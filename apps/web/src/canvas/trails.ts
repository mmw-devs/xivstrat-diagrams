import type { TrajectoryPoint } from "@xivstrat/diagram-core";
import { selectVisibleTrails, type ObjectTrailCache, type TrailMode } from "../trails.ts";
import { getStagePalette, type StageSurface } from "./theme.ts";

export interface DrawMotionTrailsOptions {
  width: number;
  height: number;
  arenaWidth: number;
  arenaHeight: number;
  trails: readonly ObjectTrailCache[];
  timeMs: number;
  mode: TrailMode;
  selectedIds?: readonly string[];
  activeWindowMs?: number;
  surface?: StageSurface;
}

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

/**
 * 纯 Canvas2D 运动尾迹绘制，供实时画布 MotionTrailCanvas 与 GIF/PNG 导出共用。
 */
export function drawMotionTrails(
  ctx: CanvasRenderingContext2D,
  options: DrawMotionTrailsOptions,
): void {
  const {
    width,
    height,
    arenaWidth,
    arenaHeight,
    trails: trailCaches,
    timeMs,
    mode,
    selectedIds = [],
    activeWindowMs = 2000,
    surface = "light",
  } = options;
  if (mode === "off" || !(width > 0 && height > 0) || !(arenaWidth > 0 && arenaHeight > 0)) {
    return;
  }

  const palette = getStagePalette(surface);
  const trails = selectVisibleTrails(trailCaches, {
    mode,
    timeMs,
    selectedIds,
    activeWindowMs,
  });
  if (trails.length === 0) return;

  const scaleX = width / arenaWidth;
  const scaleY = height / arenaHeight;
  const baseWidth = Math.max(1.8, Math.min(3.5, Math.min(scaleX, scaleY) * 2.8));

  ctx.save();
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
        ctx.globalAlpha = 0.1 + ratio * 0.72;
        ctx.strokeStyle = trail.color;
        ctx.lineWidth = baseWidth * (0.45 + ratio * 0.75);
        ctx.beginPath();
        ctx.moveTo(a.x * scaleX, a.y * scaleY);
        ctx.lineTo(b.x * scaleX, b.y * scaleY);
        ctx.stroke();
        ctx.restore();
      }
      if (pts.length >= 2) {
        drawArrow(
          ctx,
          pts[pts.length - 2]!,
          pts[pts.length - 1]!,
          scaleX,
          scaleY,
          trail.color,
          0.88,
          baseWidth * 2.4,
        );
      }
      continue;
    }

    const baseAlpha = trail.emphasized ? 0.88 : 0.44;

    if (trail.remainingPoints.length >= 2) {
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.globalAlpha = trail.emphasized ? 0.5 : 0.3;
      ctx.strokeStyle = palette.trailCasing;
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
        trail.emphasized ? 0.68 : 0.4,
        baseWidth * 2.4,
      );
    }

    if (trail.completedPoints.length >= 2) {
      ctx.save();
      ctx.globalAlpha = baseAlpha * palette.trailCasingAlpha;
      ctx.strokeStyle = palette.trailCasing;
      ctx.lineWidth = baseWidth + 2;
      strokePolyline(ctx, trail.completedPoints, scaleX, scaleY);
      ctx.globalAlpha = baseAlpha;
      ctx.strokeStyle = trail.color;
      ctx.lineWidth = baseWidth;
      strokePolyline(ctx, trail.completedPoints, scaleX, scaleY);
      ctx.restore();

      const start = trail.completedPoints[0]!;
      ctx.save();
      ctx.globalAlpha = baseAlpha * 0.85;
      ctx.fillStyle = trail.color;
      ctx.beginPath();
      ctx.arc(start.x * scaleX, start.y * scaleY, Math.max(2.2, baseWidth * 1.1), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.restore();
}
