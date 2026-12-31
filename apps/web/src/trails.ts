import {
  TONE_STYLES,
  sampleObjectTrajectory,
  type Scene,
  type SceneObject,
  type Tone,
  type TrajectoryPoint,
  type TrajectorySegment,
} from "@xivstrat/diagram-core";

export type TrailMode = "off" | "selected" | "active" | "all";

export interface ObjectTrailCache {
  objectId: string;
  color: string;
  segments: TrajectorySegment[];
}

export interface DrawableTrail {
  objectId: string;
  color: string;
  fromMs: number;
  toMs: number;
  /** active 拖尾模式下由尾到头渐增透明度并画箭头。 */
  fadeTail: boolean;
  /** selected 模式下当前时刻正在进行或紧邻的片段高亮强调。 */
  emphasized: boolean;
  /** 已走过的部分（实线/较亮）。 */
  completedPoints: TrajectoryPoint[];
  /** 尚未走过的部分（虚线/淡显）。 */
  remainingPoints: TrajectoryPoint[];
}

function defaultToneForObject(object: SceneObject): Tone {
  if (object.kind === "actor") {
    if (object.role === "boss" || object.role === "enemy-level1") return "boss";
    if (object.role === "waymark" || object.role.startsWith("waymark-")) return "warning";
    if (object.role === "marker") return "neutral";
    return "team-a";
  }
  if (object.kind === "shape") return "danger";
  return "neutral";
}

const TRAIL_BRIGHT_COLORS: Record<Tone, string> = {
  "team-a": "#2dd4bf",
  "team-b": "#fbbf24",
  danger: "#fb7185",
  warning: "#fcd34d",
  info: "#60a5fa",
  neutral: "#cbd5e1",
  boss: "#c084fc",
};

export function trailColorForObject(object: SceneObject): string {
  const tone = object.tone ?? defaultToneForObject(object);
  return TRAIL_BRIGHT_COLORS[tone] ?? TONE_STYLES[tone].fill;
}

/**
 * 为场景中所有存在运动段的对象预先采样轨迹，供 Canvas 尾迹层复用。
 * 播放 60fps 期间只需裁剪缓存点，避免每帧重新执行样条与弧长采样。
 */
export function buildSceneTrails(scene: Scene, stepMs = 40): ObjectTrailCache[] {
  const caches: ObjectTrailCache[] = [];
  for (const object of scene.objects) {
    const segments = sampleObjectTrajectory(scene, object.id, { stepMs });
    if (segments.length === 0) continue;
    caches.push({
      objectId: object.id,
      color: trailColorForObject(object),
      segments,
    });
  }
  return caches;
}

function interpolatePoint(a: TrajectoryPoint, b: TrajectoryPoint, timeMs: number): TrajectoryPoint {
  const span = b.timeMs - a.timeMs;
  const ratio = span <= 0 ? 1 : Math.min(1, Math.max(0, (timeMs - a.timeMs) / span));
  return {
    timeMs,
    x: a.x + (b.x - a.x) * ratio,
    y: a.y + (b.y - a.y) * ratio,
    rotation: a.rotation + (b.rotation - a.rotation) * ratio,
    visible: a.visible,
  };
}

function sampleSegmentAt(points: readonly TrajectoryPoint[], timeMs: number): TrajectoryPoint | null {
  if (points.length === 0) return null;
  if (timeMs <= points[0]!.timeMs) return points[0]!;
  const last = points[points.length - 1]!;
  if (timeMs >= last.timeMs) return last;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const next = points[i]!;
    if (timeMs <= next.timeMs) {
      if (timeMs === next.timeMs) return next;
      return interpolatePoint(prev, next, timeMs);
    }
  }
  return last;
}

/** 在 [fromMs, toMs] 区间内精确裁剪轨迹点，并对落在采样点间的边界时刻线性插值。 */
export function clipTrailPoints(
  segment: TrajectorySegment,
  fromMs: number,
  toMs: number,
): TrajectoryPoint[] {
  if (toMs <= fromMs || segment.points.length < 2) return [];
  const start = Math.max(fromMs, segment.fromMs);
  const end = Math.min(toMs, segment.toMs);
  if (end <= start) return [];

  const result: TrajectoryPoint[] = [];
  const startPoint = sampleSegmentAt(segment.points, start);
  if (startPoint) result.push(startPoint);

  for (const point of segment.points) {
    if (point.timeMs > start && point.timeMs < end) {
      result.push(point);
    }
  }

  const endPoint = sampleSegmentAt(segment.points, end);
  if (endPoint) {
    const tail = result[result.length - 1];
    if (!tail || endPoint.timeMs > tail.timeMs) result.push(endPoint);
  }
  return result.length >= 2 ? result : [];
}

export function selectVisibleTrails(
  trails: readonly ObjectTrailCache[],
  options: {
    mode: TrailMode;
    timeMs: number;
    selectedIds?: readonly string[];
    activeWindowMs?: number;
  },
): DrawableTrail[] {
  const { mode, timeMs } = options;
  if (mode === "off" || trails.length === 0) return [];

  const activeWindowMs = Math.max(100, options.activeWindowMs ?? 2000);
  const selectedSet = new Set(options.selectedIds ?? []);
  const output: DrawableTrail[] = [];

  for (const cache of trails) {
    if (mode === "selected" && !selectedSet.has(cache.objectId)) continue;

    for (const seg of cache.segments) {
      if (mode === "active") {
        const winStart = Math.max(seg.fromMs, timeMs - activeWindowMs);
        const winEnd = Math.min(seg.toMs, timeMs);
        if (winEnd <= winStart) continue;
        const points = clipTrailPoints(seg, winStart, winEnd);
        if (points.length < 2) continue;
        output.push({
          objectId: cache.objectId,
          color: cache.color,
          fromMs: winStart,
          toMs: winEnd,
          fadeTail: true,
          emphasized: true,
          completedPoints: points,
          remainingPoints: [],
        });
        continue;
      }

      const completedPoints = timeMs > seg.fromMs ? clipTrailPoints(seg, seg.fromMs, timeMs) : [];
      const remainingPoints = timeMs < seg.toMs ? clipTrailPoints(seg, timeMs, seg.toMs) : [];
      const isCurrent = timeMs >= seg.fromMs && timeMs <= seg.toMs;

      output.push({
        objectId: cache.objectId,
        color: cache.color,
        fromMs: seg.fromMs,
        toMs: seg.toMs,
        fadeTail: false,
        emphasized: mode === "selected" ? isCurrent : isCurrent || selectedSet.has(cache.objectId),
        completedPoints,
        remainingPoints,
      });
    }
  }

  return output;
}
