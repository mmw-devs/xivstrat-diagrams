import type { Point, Transition } from "@xivstrat/diagram-core";

// 与场景格式 transitionSchema.via 的上限一致。
export const MAX_WAYPOINTS = 16;

/** 手绘、清空与属性栏切换共用同一套移动时间与曲线规则。 */
export function movementTransition(points: readonly Point[], previous: Transition | null): Transition {
  const transition: Transition = points.length
    ? { mode: "via", via: points.map(([x, y]) => [x, y]) }
    : { mode: "linear" };
  if (points.length && previous?.curve === "smooth") transition.curve = "smooth";
  if (previous?.easing && previous.easing !== "linear") transition.easing = previous.easing;
  if (previous?.startAtMs !== undefined) transition.startAtMs = previous.startAtMs;
  if (previous?.endAtMs !== undefined) transition.endAtMs = previous.endAtMs;
  return transition;
}

function segmentDistanceSquared([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const projection = (x - ax) * dx + (y - ay) * dy;
  // 投影落在线段外时按最近端点计算，也涵盖首尾重合的回环。
  if (projection <= 0) return (x - ax) ** 2 + (y - ay) ** 2;
  if (projection >= lengthSquared) return (x - bx) ** 2 + (y - by) ** 2;
  const cross = (x - ax) * dy - (y - ay) * dx;
  return (cross * cross) / lengthSquared;
}

/** 每轮在整条折线上补入偏差最大的采样点，返回按落笔顺序排列的中间点。 */
export function simplifyStroke(points: readonly Point[], tolerance: number): Point[] {
  if (points.length < 3) return [];
  const kept = [0, points.length - 1];
  while (kept.length < MAX_WAYPOINTS + 2) {
    let maxError = tolerance * tolerance;
    let split = -1;
    let insertAt = 0;
    for (let segment = 1; segment < kept.length; segment++) {
      const start = kept[segment - 1];
      const end = kept[segment];
      for (let i = start + 1; i < end; i++) {
        const error = segmentDistanceSquared(points[i], points[start], points[end]);
        if (error > maxError) {
          maxError = error;
          split = i;
          insertAt = segment;
        }
      }
    }
    if (split === -1) break;
    kept.splice(insertAt, 0, split);
  }
  return kept.slice(1, -1).map((index) => [...points[index]]);
}
