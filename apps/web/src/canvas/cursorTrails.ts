import {
  arenaPointToOverlayPx,
  CURSOR_TRAIL_LIFETIME_MS,
  type RemoteCursorTrail,
} from "../cursorTrails.ts";

export interface DrawCursorTrailsOptions {
  width: number;
  height: number;
  arenaWidth: number;
  arenaHeight: number;
  trails: readonly RemoteCursorTrail[];
  nowMs: number;
  lifetimeMs?: number;
  offsetX?: number;
  offsetY?: number;
  stageWidth?: number;
  stageHeight?: number;
}

interface PixelPoint {
  x: number;
  y: number;
  atMs: number;
}

function midpoint(a: PixelPoint, b: PixelPoint): PixelPoint {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    atMs: (a.atMs + b.atMs) / 2,
  };
}

function strokeSegment(
  ctx: CanvasRenderingContext2D,
  color: string,
  life: number,
  trace: () => void,
): void {
  const alpha = Math.pow(life, 1.35);
  const lineWidth = 1.2 + 3.4 * life;

  ctx.save();
  ctx.beginPath();
  trace();
  ctx.strokeStyle = "#ffffff";
  ctx.globalAlpha = 0.42 * alpha;
  ctx.lineWidth = lineWidth + 2;
  ctx.stroke();

  ctx.beginPath();
  trace();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.72 * alpha;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.restore();
}

/** 在 Canvas2D 上绘制远端协作者光标的平滑衰减尾迹。 */
export function drawCursorTrails(
  ctx: CanvasRenderingContext2D,
  options: DrawCursorTrailsOptions,
): void {
  const {
    width,
    height,
    arenaWidth,
    arenaHeight,
    trails,
    nowMs,
    lifetimeMs = CURSOR_TRAIL_LIFETIME_MS,
    offsetX = 0,
    offsetY = 0,
    stageWidth = width,
    stageHeight = height,
  } = options;
  if (
    trails.length === 0 ||
    !(width > 0 && height > 0 && stageWidth > 0 && stageHeight > 0 && arenaWidth > 0 && arenaHeight > 0 && lifetimeMs > 0)
  ) {
    return;
  }

  const transform = { offsetX, offsetY, stageWidth, stageHeight, arenaWidth, arenaHeight };

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const trail of trails) {
    if (trail.points.length < 2) continue;
    const pts: PixelPoint[] = [];
    for (const point of trail.points) {
      const mapped = arenaPointToOverlayPx(point, transform);
      if (!mapped) continue;
      pts.push({ x: mapped.x, y: mapped.y, atMs: point.atMs });
    }
    if (pts.length < 2) continue;

    if (pts.length === 2) {
      const a = pts[0]!;
      const b = pts[1]!;
      const age = Math.max(0, nowMs - b.atMs);
      const life = Math.max(0, Math.min(1, 1 - age / lifetimeMs));
      if (life > 0.01) {
        strokeSegment(ctx, trail.color, life, () => {
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        });
      }
      continue;
    }

    for (let i = 1; i < pts.length - 1; i += 1) {
      const start = i === 1 ? pts[0]! : midpoint(pts[i - 1]!, pts[i]!);
      const ctrl = pts[i]!;
      const end = i === pts.length - 2 ? pts[pts.length - 1]! : midpoint(pts[i]!, pts[i + 1]!);
      const segAtMs = (ctrl.atMs + end.atMs) / 2;
      const age = Math.max(0, nowMs - segAtMs);
      const life = Math.max(0, Math.min(1, 1 - age / lifetimeMs));
      if (life <= 0.01) continue;

      strokeSegment(ctx, trail.color, life, () => {
        ctx.moveTo(start.x, start.y);
        ctx.quadraticCurveTo(ctrl.x, ctrl.y, end.x, end.y);
      });
    }
  }

  ctx.restore();
}
