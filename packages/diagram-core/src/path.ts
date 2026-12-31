import type { Point, Transition, TransitionCurve, TransitionEasing } from "./schema.ts";

const EPSILON = 1e-6;
const KNOT_EPSILON = 1e-9;

function clamp01(t: number): number {
  if (!Number.isFinite(t)) return 0;
  return Math.min(1, Math.max(0, t));
}

/** 将归一化进度 t ∈ [0, 1] 映射为缓动后的进度值。 */
export function applyEasing(t: number, easing?: TransitionEasing): number {
  const x = clamp01(t);
  switch (easing) {
    case "ease-in":
      return x * x * x;
    case "ease-out":
      return 1 - (1 - x) ** 3;
    case "ease-in-out":
      return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2;
    case "linear":
    case undefined:
      return x;
  }
}

function collapseAdjacent(points: readonly Point[]): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    const prev = result[result.length - 1];
    if (!prev || Math.hypot(point[0] - prev[0], point[1] - prev[1]) >= EPSILON) {
      result.push([point[0], point[1]]);
    }
  }
  return result;
}

function lerpPoint(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function mixByKnot(a: Point, b: Point, ta: number, tb: number, t: number): Point {
  const span = tb - ta;
  if (Math.abs(span) < KNOT_EPSILON) return a;
  const w1 = (tb - t) / span;
  const w2 = (t - ta) / span;
  return [a[0] * w1 + b[0] * w2, a[1] * w1 + b[1] * w2];
}

/** 单段向心 Catmull-Rom（alpha = 0.5）Barry-Goldman 递推求值。 */
function evalCentripetalSegment(
  p0: Point,
  p1: Point,
  p2: Point,
  p3: Point,
  u: number,
): Point {
  const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
  const d23 = Math.hypot(p3[0] - p2[0], p3[1] - p2[1]);
  if (d12 < KNOT_EPSILON) return [p1[0], p1[1]];

  const t0 = 0;
  const t1 = t0 + Math.sqrt(Math.max(d01, KNOT_EPSILON));
  const t2 = t1 + Math.sqrt(d12);
  const t3 = t2 + Math.sqrt(Math.max(d23, KNOT_EPSILON));
  const t = t1 + (t2 - t1) * u;

  const a1 = mixByKnot(p0, p1, t0, t1, t);
  const a2 = mixByKnot(p1, p2, t1, t2, t);
  const a3 = mixByKnot(p2, p3, t2, t3, t);
  const b1 = mixByKnot(a1, a2, t0, t2, t);
  const b2 = mixByKnot(a2, a3, t1, t3, t);
  return mixByKnot(b1, b2, t1, t2, t);
}

/**
 * 将控制点序列展开为可按弧长采样的折线。
 * - polyline：保留原始控制点（向后兼容）。
 * - smooth：使用向心 Catmull-Rom 样条，曲线严格穿过每个控制点且无尖锐回环。
 */
export function buildRoutePolyline(
  route: readonly Point[],
  curve: TransitionCurve = "polyline",
  subdivisions = 16,
): Point[] {
  if (route.length === 0) return [];
  const collapsed = collapseAdjacent(route);
  if (curve !== "smooth" || collapsed.length < 3) {
    return route.map(([x, y]) => [x, y]);
  }

  const steps = Math.max(2, Math.round(subdivisions));
  const first = collapsed[0]!;
  const second = collapsed[1]!;
  const last = collapsed[collapsed.length - 1]!;
  const beforeLast = collapsed[collapsed.length - 2]!;
  const extended: Point[] = [
    [2 * first[0] - second[0], 2 * first[1] - second[1]],
    ...collapsed,
    [2 * last[0] - beforeLast[0], 2 * last[1] - beforeLast[1]],
  ];

  const samples: Point[] = [[first[0], first[1]]];
  for (let i = 1; i < extended.length - 2; i += 1) {
    const p0 = extended[i - 1]!;
    const p1 = extended[i]!;
    const p2 = extended[i + 1]!;
    const p3 = extended[i + 2]!;
    for (let s = 1; s < steps; s += 1) {
      samples.push(evalCentripetalSegment(p0, p1, p2, p3, s / steps));
    }
    samples.push([p2[0], p2[1]]);
  }
  return samples;
}

/** 沿展开后的折线按累积弧长比例匀速取点（二分查找）。 */
export function travelPolyline(polyline: readonly Point[], progress: number): Point {
  const first = polyline[0] ?? [0, 0];
  const last = polyline[polyline.length - 1] ?? first;
  if (polyline.length <= 1) return [first[0], first[1]];
  if (progress <= 0) return [first[0], first[1]];
  if (progress >= 1) return [last[0], last[1]];

  const cumulative: number[] = [0];
  let total = 0;
  for (let i = 1; i < polyline.length; i += 1) {
    const [x0, y0] = polyline[i - 1]!;
    const [x1, y1] = polyline[i]!;
    total += Math.hypot(x1 - x0, y1 - y0);
    cumulative.push(total);
  }
  if (total === 0) return [last[0], last[1]];

  const target = total * progress;
  let low = 1;
  let high = cumulative.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (cumulative[mid]! < target) low = mid + 1;
    else high = mid;
  }
  const prevDist = cumulative[low - 1]!;
  const segLength = cumulative[low]! - prevDist;
  const ratio = segLength <= KNOT_EPSILON ? 1 : Math.min(1, Math.max(0, (target - prevDist) / segLength));
  return lerpPoint(polyline[low - 1]!, polyline[low]!, ratio);
}

/** 沿控制点路径按弧长比例取点。 */
export function travelRoute(
  route: readonly Point[],
  progress: number,
  curve: TransitionCurve = "polyline",
  subdivisions = 16,
): Point {
  return travelPolyline(buildRoutePolyline(route, curve, subdivisions), progress);
}

/** 展开单个过渡的几何路径，供编辑器引导线与 Canvas 尾迹复用。 */
export function sampleTransitionPolyline(
  start: Point,
  end: Point,
  transition: Transition,
  subdivisions = 16,
): Point[] {
  if (transition.mode === "via" && transition.via && transition.via.length > 0) {
    return buildRoutePolyline([start, ...transition.via, end], transition.curve ?? "polyline", subdivisions);
  }
  if (transition.mode === "linear") {
    return [
      [start[0], start[1]],
      [end[0], end[1]],
    ];
  }
  return [];
}
