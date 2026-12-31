import type { Keyframe, Point, Scene, Transition } from "./schema.ts";
import { applyEasing, travelRoute } from "./path.ts";

/** 采样后的对象姿态。rotation 以正上方为 0、顺时针为正，单位是度。 */
export interface Pose {
  x: number;
  y: number;
  rotation: number;
  visible: boolean;
}

export interface SampledFrame {
  /** 调用方请求的时间。 */
  requestedTimeMs: number;
  /** 实际采样时间，已限制在 [0, 场景总时长] 内。 */
  timeMs: number;
  keyframeIndex: number;
  /** 当前步骤下标；场景没有步骤时为 -1。 */
  stepIndex: number;
  poses: Record<string, Pose>;
}

interface ResolvedKeyframes {
  keyframes: Keyframe[];
  poses: Array<Record<string, Pose>>;
}

const DEFAULT_POSE: Pose = { x: 0, y: 0, rotation: 0, visible: true };

export function getSceneDuration(scene: Scene): number {
  return scene.keyframes[scene.keyframes.length - 1]!.atMs;
}

/** 当前步骤取「时间不晚于当前时刻的最后一步」；早于第一步时停在第一步。 */
export function findActiveStepIndex(scene: Scene, timeMs: number): number {
  const steps = scene.steps;
  if (!steps || steps.length === 0) return -1;
  let active = 0;
  for (let index = 0; index < steps.length; index += 1) {
    if (steps[index]!.atMs <= timeMs) active = index;
    else break;
  }
  return active;
}

/**
 * 把场景采样到给定时刻。这是播放器、时间轴跳转、编辑器预览和测试共同调用的
 * 唯一时间入口：任何界面都通过它取某一时刻的画面，不各自实现插值。
 */
export function sampleScene(scene: Scene, requestedTimeMs: number): SampledFrame {
  const duration = getSceneDuration(scene);
  const safe = Number.isFinite(requestedTimeMs) ? requestedTimeMs : 0;
  const timeMs = Math.min(duration, Math.max(0, safe));
  const { keyframes, poses: resolved } = resolveKeyframes(scene);
  const keyframeIndex = findKeyframeIndex(keyframes, timeMs);
  const next = keyframes[keyframeIndex + 1];
  const poses: Record<string, Pose> = {};

  for (const object of scene.objects) {
    const id = object.id;
    const previous = resolved[keyframeIndex]![id] ?? DEFAULT_POSE;
    if (!next || !(id in next.states)) {
      poses[id] = previous;
      continue;
    }
    const target = resolved[keyframeIndex + 1]![id] ?? previous;
    const transition: Transition = next.transitions?.[id] ?? { mode: "hold" };
    poses[id] = sampleTransition(
      previous,
      target,
      transition,
      keyframes[keyframeIndex]!.atMs,
      next.atMs,
      timeMs,
    );
  }

  return {
    requestedTimeMs,
    timeMs,
    keyframeIndex,
    stepIndex: findActiveStepIndex(scene, timeMs),
    poses,
  };
}

/**
 * 每个关键帧的完整姿态：本帧没写的对象沿用上一帧已经解析出的姿态。
 * 关键帧只存「变化」，解析后的结果保证任意时刻每个对象都有完整姿态。
 */
export function resolveKeyframePoses(scene: Scene): Array<Record<string, Pose>> {
  const resolved: Array<Record<string, Pose>> = [];
  for (const [index, keyframe] of scene.keyframes.entries()) {
    const previous = resolved[index - 1] ?? {};
    const current: Record<string, Pose> = { ...previous };
    for (const [id, state] of Object.entries(keyframe.states)) {
      const prior = previous[id];
      current[id] = {
        x: state.x,
        y: state.y,
        rotation: state.rotation ?? prior?.rotation ?? 0,
        visible: state.visible ?? prior?.visible ?? true,
      };
    }
    resolved.push(current);
  }
  return resolved;
}

function resolveKeyframes(scene: Scene): ResolvedKeyframes {
  return { keyframes: scene.keyframes, poses: resolveKeyframePoses(scene) };
}

function findKeyframeIndex(keyframes: Keyframe[], timeMs: number): number {
  let index = 0;
  for (let cursor = 0; cursor < keyframes.length; cursor += 1) {
    if (keyframes[cursor]!.atMs <= timeMs) index = cursor;
    else break;
  }
  return index;
}

/**
 * 过渡语义（目标关键帧在 targetAt 生效）：
 * - hold：整段保持上一姿态，到 targetAt 直接变为目标姿态。
 * - cut：整段直接显示目标姿态（在上一关键帧时刻切换）。
 * - linear / via：在 [startAtMs, endAtMs] 内匀速走直线或途经点折线，
 *   同时线性插值 rotation（按数值插值，不做最短角度归一化）。
 *   未显式给出起止时间时，默认占用「上一关键帧 → 本关键帧」整段。
 *   运动期间 visible 等其余字段沿用上一姿态，到 endAtMs 起整体变为目标姿态。
 */
function sampleTransition(
  previous: Pose,
  target: Pose,
  transition: Transition,
  segmentStartMs: number,
  segmentEndMs: number,
  timeMs: number,
): Pose {
  if (transition.mode === "hold") return previous;
  if (transition.mode === "cut") return target;

  const startAt = transition.startAtMs ?? segmentStartMs;
  const endAt = transition.endAtMs ?? segmentEndMs;
  if (endAt <= startAt) return target;
  if (timeMs < startAt) return previous;
  if (timeMs >= endAt) return target;

  const rawProgress = (timeMs - startAt) / (endAt - startAt);
  const eased = applyEasing(rawProgress, transition.easing);
  const route: Point[] =
    transition.mode === "via" && transition.via
      ? [[previous.x, previous.y], ...transition.via, [target.x, target.y]]
      : [[previous.x, previous.y], [target.x, target.y]];
  const curve = transition.mode === "via" ? (transition.curve ?? "polyline") : "polyline";
  const [x, y] = travelRoute(route, eased, curve);
  const rotation = previous.rotation + (target.rotation - previous.rotation) * eased;
  return { x, y, rotation, visible: previous.visible };
}

export interface TrajectoryPoint {
  timeMs: number;
  x: number;
  y: number;
  rotation: number;
  visible: boolean;
}

export interface TrajectorySegment {
  fromMs: number;
  toMs: number;
  points: TrajectoryPoint[];
}

/**
 * 按时间窗采样单个对象的运动轨迹分段，供 Canvas 尾迹与预览层复用核心采样语义。
 * 仅输出 linear / via 且运动期间可见的片段；hold / cut 不产生连线。
 */
export function sampleObjectTrajectory(
  scene: Scene,
  objectId: string,
  options: { fromMs?: number; toMs?: number; stepMs?: number } = {},
): TrajectorySegment[] {
  if (!scene.objects.some((object) => object.id === objectId)) return [];
  const duration = getSceneDuration(scene);
  const fromMs = Math.min(duration, Math.max(0, Number.isFinite(options.fromMs) ? options.fromMs! : 0));
  const toMs = Math.min(duration, Math.max(0, Number.isFinite(options.toMs) ? options.toMs! : duration));
  if (toMs <= fromMs) return [];
  const stepMs = Math.max(10, Math.round(Number.isFinite(options.stepMs) ? options.stepMs! : 50));

  const { keyframes, poses: resolved } = resolveKeyframes(scene);
  const segments: TrajectorySegment[] = [];

  for (let i = 0; i < keyframes.length - 1; i += 1) {
    const prevFrame = keyframes[i]!;
    const nextFrame = keyframes[i + 1]!;
    if (!(objectId in nextFrame.states)) continue;
    const transition: Transition = nextFrame.transitions?.[objectId] ?? { mode: "hold" };
    if (transition.mode !== "linear" && transition.mode !== "via") continue;

    const previous = resolved[i]![objectId] ?? DEFAULT_POSE;
    if (!previous.visible) continue;
    const target = resolved[i + 1]![objectId] ?? previous;

    const startAt = transition.startAtMs ?? prevFrame.atMs;
    const endAt = transition.endAtMs ?? nextFrame.atMs;
    const winStart = Math.max(fromMs, startAt);
    const winEnd = Math.min(toMs, endAt);
    if (winEnd <= winStart) continue;

    const points: TrajectoryPoint[] = [];
    for (let t = winStart; t < winEnd; t += stepMs) {
      const pose = sampleTransition(previous, target, transition, prevFrame.atMs, nextFrame.atMs, t);
      points.push({ timeMs: t, x: pose.x, y: pose.y, rotation: pose.rotation, visible: pose.visible });
    }
    const endPose = sampleTransition(previous, target, transition, prevFrame.atMs, nextFrame.atMs, winEnd);
    points.push({
      timeMs: winEnd,
      x: endPose.x,
      y: endPose.y,
      rotation: endPose.rotation,
      visible: previous.visible,
    });
    segments.push({ fromMs: winStart, toMs: winEnd, points });
  }

  return segments;
}
