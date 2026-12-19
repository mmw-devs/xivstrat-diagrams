import type { Keyframe, Point, Scene, Transition } from "./schema.ts";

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

  const progress = (timeMs - startAt) / (endAt - startAt);
  const route: Point[] =
    transition.mode === "via" && transition.via
      ? [[previous.x, previous.y], ...transition.via, [target.x, target.y]]
      : [[previous.x, previous.y], [target.x, target.y]];
  const [x, y] = travel(route, progress);
  const rotation = previous.rotation + (target.rotation - previous.rotation) * progress;
  return { x, y, rotation, visible: previous.visible };
}

/** 沿折线按总长度比例匀速取点。总长度为 0 时停在终点。 */
function travel(route: Point[], progress: number): Point {
  const first = route[0] ?? [0, 0];
  const last = route[route.length - 1] ?? first;
  if (progress <= 0) return first;
  if (progress >= 1) return last;

  const segmentLengths: number[] = [];
  let total = 0;
  for (let index = 1; index < route.length; index += 1) {
    const [x0, y0] = route[index - 1]!;
    const [x1, y1] = route[index]!;
    const length = Math.hypot(x1 - x0, y1 - y0);
    segmentLengths.push(length);
    total += length;
  }
  if (total === 0) return last;

  let remaining = total * progress;
  for (let index = 0; index < segmentLengths.length; index += 1) {
    const length = segmentLengths[index]!;
    if (remaining <= length || index === segmentLengths.length - 1) {
      const ratio = length === 0 ? 1 : Math.min(1, remaining / length);
      const [x0, y0] = route[index]!;
      const [x1, y1] = route[index + 1]!;
      return [x0 + (x1 - x0) * ratio, y0 + (y1 - y0) * ratio];
    }
    remaining -= length;
  }
  return last;
}
