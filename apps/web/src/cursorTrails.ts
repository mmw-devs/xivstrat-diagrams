export const CURSOR_TRAIL_LIFETIME_MS = 650;
export const CURSOR_TRAIL_GAP_RESET_MS = 450;
export const CURSOR_TRAIL_MIN_DISTANCE = 1.5;
export const CURSOR_TRAIL_MAX_POINTS = 32;

export interface CursorTrailPoint {
  x: number;
  y: number;
  atMs: number;
}

export interface RemoteCursorTrail {
  clientId: number;
  color: string;
  points: readonly CursorTrailPoint[];
}

export interface CursorTrailOptions {
  lifetimeMs?: number;
  gapResetMs?: number;
  minDistance?: number;
  maxPoints?: number;
}

export interface OverlayArenaTransform {
  offsetX: number;
  offsetY: number;
  stageWidth: number;
  stageHeight: number;
  arenaWidth: number;
  arenaHeight: number;
}

/** 将场地坐标换算为覆盖层像素坐标，不截断以支持场地外光标与尾迹。 */
export function arenaPointToOverlayPx(
  point: { x: number; y: number },
  transform: OverlayArenaTransform,
): { x: number; y: number } | null {
  const { offsetX, offsetY, stageWidth, stageHeight, arenaWidth, arenaHeight } = transform;
  if (!(stageWidth > 0 && stageHeight > 0 && arenaWidth > 0 && arenaHeight > 0)) {
    return null;
  }
  return {
    x: offsetX + (point.x / arenaWidth) * stageWidth,
    y: offsetY + (point.y / arenaHeight) * stageHeight,
  };
}

interface TrailEntry {
  color: string;
  points: CursorTrailPoint[];
  ended: boolean;
}

/** 追踪远端协作者光标的短时历史点列，用于绘制平滑衰减尾迹。 */
export class CursorTrailTracker {
  private readonly entries = new Map<number, TrailEntry>();
  private readonly lifetimeMs: number;
  private readonly gapResetMs: number;
  private readonly minDistance: number;
  private readonly maxPoints: number;

  constructor(options: CursorTrailOptions = {}) {
    this.lifetimeMs = options.lifetimeMs ?? CURSOR_TRAIL_LIFETIME_MS;
    this.gapResetMs = options.gapResetMs ?? CURSOR_TRAIL_GAP_RESET_MS;
    this.minDistance = options.minDistance ?? CURSOR_TRAIL_MIN_DISTANCE;
    this.maxPoints = options.maxPoints ?? CURSOR_TRAIL_MAX_POINTS;
  }

  push(
    clientId: number,
    color: string,
    point: { x: number; y: number } | null,
    nowMs: number,
  ): void {
    const existing = this.entries.get(clientId);
    if (point === null) {
      if (existing) existing.ended = true;
      return;
    }

    if (!existing) {
      this.entries.set(clientId, {
        color,
        points: [{ x: point.x, y: point.y, atMs: nowMs }],
        ended: false,
      });
      return;
    }

    existing.points = existing.points.filter((item) => nowMs - item.atMs <= this.lifetimeMs);
    existing.color = color;

    const last = existing.points[existing.points.length - 1];
    if (!last || existing.ended || nowMs - last.atMs > this.gapResetMs) {
      existing.points = [{ x: point.x, y: point.y, atMs: nowMs }];
      existing.ended = false;
      return;
    }

    const distance = Math.hypot(point.x - last.x, point.y - last.y);
    if (distance < this.minDistance) return;

    existing.points.push({ x: point.x, y: point.y, atMs: nowMs });
    if (existing.points.length > this.maxPoints) {
      existing.points = existing.points.slice(existing.points.length - this.maxPoints);
    }
  }

  retainClients(activeClientIds: ReadonlySet<number>): void {
    for (const clientId of this.entries.keys()) {
      if (!activeClientIds.has(clientId)) this.entries.delete(clientId);
    }
  }

  prune(nowMs: number): boolean {
    for (const [clientId, entry] of this.entries.entries()) {
      entry.points = entry.points.filter((item) => nowMs - item.atMs <= this.lifetimeMs);
      if (entry.points.length === 0) this.entries.delete(clientId);
    }
    return this.hasPoints();
  }

  clear(): void {
    this.entries.clear();
  }

  hasPoints(): boolean {
    for (const entry of this.entries.values()) {
      if (entry.points.length > 0) return true;
    }
    return false;
  }

  getActiveTrails(nowMs: number): RemoteCursorTrail[] {
    this.prune(nowMs);
    const result: RemoteCursorTrail[] = [];
    for (const [clientId, entry] of this.entries.entries()) {
      if (entry.points.length < 2) continue;
      result.push({
        clientId,
        color: entry.color,
        points: entry.points,
      });
    }
    return result;
  }
}
