import {
  findActiveStepIndex,
  getSceneDuration,
  sampleScene,
  type Scene,
} from "@xivstrat/diagram-core";
import { computeExportLayout } from "../canvas/hud.ts";
import { buildSceneTrails, selectVisibleTrails, type TrailMode } from "../trails.ts";

export interface RangeMarker {
  id: string;
  atMs: number;
  label: string;
  kind: "step" | "keyframe";
}

export interface GifPlanOptions {
  startMs?: number;
  endMs?: number;
  fps?: number;
  speed?: number;
  endHoldMs?: number;
  showHud?: boolean;
  trailMode?: TrailMode;
  activeWindowMs?: number;
  dedupeStaticFrames?: boolean;
}

export interface PlannedGifFrame {
  /** 场景逻辑时间（毫秒） */
  timeMs: number;
  /** 本帧停留时间（毫秒，10 的整数倍且 >= 20） */
  delayMs: number;
  /** 导出区间内的归一化进度 0..1 */
  progress: number;
  /** 该时刻对应的步骤下标，无步骤时为 -1 */
  activeStepIndex: number;
}

export interface GifEstimate {
  width: number;
  height: number;
  rangeStartMs: number;
  rangeEndMs: number;
  frameCount: number;
  outputDurationMs: number;
  warning: string;
}

const MIN_FRAME_DELAY_MS = 20;
const HUD_MAX_MERGED_DELAY_MS = 200;

function formatShortSeconds(ms: number): string {
  const sec = ms / 1000;
  return Number.isInteger(sec) ? `${sec}s` : `${sec.toFixed(1)}s`;
}

/** 合并步骤与关键帧时刻作为区间选段锚点列表，按时刻升序排列。 */
export function buildRangeMarkers(scene: Scene): RangeMarker[] {
  const byTime = new Map<number, RangeMarker>();
  const steps = scene.steps ?? [];
  steps.forEach((step, index) => {
    const time = Math.round(step.atMs);
    if (!byTime.has(time)) {
      byTime.set(time, {
        id: `step-${step.id}`,
        atMs: time,
        label: `步骤 ${index + 1}：${step.title}（${formatShortSeconds(time)}）`,
        kind: "step",
      });
    }
  });
  scene.keyframes.forEach((kf, index) => {
    const time = Math.round(kf.atMs);
    if (!byTime.has(time)) {
      byTime.set(time, {
        id: `kf-${kf.id}`,
        atMs: time,
        label: `关键帧 ${index + 1}（${formatShortSeconds(time)}）`,
        kind: "keyframe",
      });
    }
  });
  return [...byTime.values()].sort((a, b) => a.atMs - b.atMs);
}

/** 将场景标题清理为适合下载的文件名（不含扩展名）。 */
export function buildExportFilename(scene: Scene, ext: "gif" | "png" | "json", suffix?: string): string {
  const raw = (scene.title ?? "")
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  const base = raw || "stratboard";
  const tail = suffix ? `-${suffix}` : "";
  return `${base}${tail}.${ext}`;
}

export function formatTimeShort(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

function quantizeStepDelay(
  elapsedOutputMs: number,
  accumulatedUnits: number,
): { delayMs: number; nextAccumulatedUnits: number } {
  const targetUnits = Math.round(elapsedOutputMs / 10);
  const deltaUnits = Math.max(MIN_FRAME_DELAY_MS / 10, targetUnits - accumulatedUnits);
  return {
    delayMs: deltaUnits * 10,
    nextAccumulatedUnits: accumulatedUnits + deltaUnits,
  };
}

function frameVisualSignature(
  scene: Scene,
  timeMs: number,
  trailCaches: ReturnType<typeof buildSceneTrails>,
  trailMode: TrailMode,
  activeWindowMs: number,
): { signature: string; activeStepIndex: number } {
  const frame = sampleScene(scene, timeMs);
  const activeStepIndex = findActiveStepIndex(scene, timeMs);
  const poseParts: string[] = [];
  for (const obj of scene.objects) {
    const pose = frame.poses[obj.id];
    if (!pose) continue;
    if (!pose.visible) {
      poseParts.push(`${obj.id}:0`);
      continue;
    }
    poseParts.push(
      `${obj.id}:1:${Math.round(pose.x * 10)}:${Math.round(pose.y * 10)}:${Math.round(pose.rotation * 10)}`,
    );
  }
  let trailSig = "";
  if (trailMode !== "off" && trailCaches.length > 0) {
    const visible = selectVisibleTrails(trailCaches, {
      mode: trailMode,
      timeMs,
      activeWindowMs,
    });
    trailSig = visible
      .map((t) => {
        const lastDone = t.completedPoints.at(-1);
        const firstDone = t.completedPoints[0];
        return `${t.objectId}:${t.completedPoints.length}:${t.remainingPoints.length}:${firstDone ? Math.round(firstDone.x * 10) : -1},${firstDone ? Math.round(firstDone.y * 10) : -1}:${lastDone ? Math.round(lastDone.x * 10) : -1},${lastDone ? Math.round(lastDone.y * 10) : -1}`;
      })
      .join(";");
  }
  return {
    activeStepIndex,
    signature: `${activeStepIndex}|${poseParts.join(",")}|${trailSig}`,
  };
}

/**
 * 规划 GIF 导出帧序列：支持自定义选段、倍速、10ms 误差扩散、静止帧合并与末尾停顿。
 */
export function planGifFrames(scene: Scene, options: GifPlanOptions = {}): PlannedGifFrame[] {
  const duration = getSceneDuration(scene);
  const startMs = Math.min(duration, Math.max(0, Math.round(options.startMs ?? 0)));
  const endMs = Math.min(duration, Math.max(startMs, Math.round(options.endMs ?? duration)));
  const fps = Math.min(30, Math.max(1, Math.round(options.fps ?? 15)));
  const speed = Math.min(4, Math.max(0.25, options.speed ?? 1));
  const endHoldMs = Math.max(0, Math.round((options.endHoldMs ?? 1000) / 10) * 10);
  const showHud = options.showHud ?? true;
  const trailMode = options.trailMode ?? "active";
  const activeWindowMs = options.activeWindowMs ?? 2000;
  const dedupe = options.dedupeStaticFrames ?? true;

  const spanMs = endMs - startMs;
  if (spanMs <= 0) {
    return [
      {
        timeMs: startMs,
        delayMs: Math.max(MIN_FRAME_DELAY_MS, endHoldMs || 1000),
        progress: 1,
        activeStepIndex: findActiveStepIndex(scene, startMs),
      },
    ];
  }

  const outputSpanMs = spanMs / speed;
  const rawFrameCount = Math.max(2, Math.ceil((outputSpanMs * fps) / 1000) + 1);
  const sampleTimes: number[] = [];
  for (let i = 0; i < rawFrameCount; i += 1) {
    const ratio = i / (rawFrameCount - 1);
    const t = i === rawFrameCount - 1 ? endMs : startMs + Math.round(spanMs * ratio);
    sampleTimes.push(t);
  }

  const trailCaches = trailMode === "off" ? [] : buildSceneTrails(scene, 40, "light");
  const rawFrames: Array<{
    timeMs: number;
    delayMs: number;
    progress: number;
    activeStepIndex: number;
    signature: string;
  }> = [];

  let accumulatedUnits = 0;
  for (let i = 0; i < sampleTimes.length; i += 1) {
    const timeMs = sampleTimes[i]!;
    const progress = spanMs > 0 ? (timeMs - startMs) / spanMs : 1;
    let delayMs: number;
    if (i === sampleTimes.length - 1) {
      delayMs = endHoldMs > 0 ? endHoldMs : MIN_FRAME_DELAY_MS;
    } else {
      const nextOutputElapsed = ((sampleTimes[i + 1]! - startMs) / speed);
      const q = quantizeStepDelay(nextOutputElapsed, accumulatedUnits);
      delayMs = q.delayMs;
      accumulatedUnits = q.nextAccumulatedUnits;
    }
    const { signature, activeStepIndex } = frameVisualSignature(
      scene,
      timeMs,
      trailCaches,
      trailMode,
      activeWindowMs,
    );
    rawFrames.push({ timeMs, delayMs, progress, activeStepIndex, signature });
  }

  if (!dedupe) {
    return rawFrames.map(({ timeMs, delayMs, progress, activeStepIndex }) => ({
      timeMs,
      delayMs,
      progress,
      activeStepIndex,
    }));
  }

  const merged: Array<{
    timeMs: number;
    delayMs: number;
    progress: number;
    activeStepIndex: number;
    signature: string;
  }> = [];

  for (let i = 0; i < rawFrames.length; i += 1) {
    const current = rawFrames[i]!;
    const isLast = i === rawFrames.length - 1;
    const prev = merged.at(-1);
    if (prev && !isLast && prev.signature === current.signature) {
      const nextDelay = prev.delayMs + current.delayMs;
      if (!showHud || nextDelay <= HUD_MAX_MERGED_DELAY_MS) {
        prev.delayMs = nextDelay;
        continue;
      }
    }
    merged.push({ ...current });
  }

  // 若倒数第二帧与最后一帧画面完全一致且没有开启 HUD，保持结尾进度条满格并叠加停顿时间
  if (merged.length >= 2) {
    const last = merged[merged.length - 1]!;
    const prev = merged[merged.length - 2]!;
    const lastSig = rawFrames[rawFrames.length - 1]!.signature;
    if (!showHud && prev.signature === lastSig) {
      prev.delayMs += last.delayMs;
      prev.timeMs = last.timeMs;
      prev.progress = 1;
      merged.pop();
    }
  }

  return merged.map(({ timeMs, delayMs, progress, activeStepIndex }) => ({
    timeMs,
    delayMs,
    progress,
    activeStepIndex,
  }));
}

export function estimateGifStats(
  scene: Scene,
  options: GifPlanOptions & { outputWidth?: number; showHud?: boolean },
): GifEstimate {
  const layout = computeExportLayout(
    scene.arena.width,
    scene.arena.height,
    options.outputWidth ?? 600,
    options.showHud ?? true,
  );
  const duration = getSceneDuration(scene);
  const rangeStartMs = Math.min(duration, Math.max(0, Math.round(options.startMs ?? 0)));
  const rangeEndMs = Math.min(duration, Math.max(rangeStartMs, Math.round(options.endMs ?? duration)));
  const frames = planGifFrames(scene, options);
  const outputDurationMs = frames.reduce((sum, f) => sum + f.delayMs, 0);

  let warning = "";
  if (frames.length > 260) {
    warning = `帧数较多（约 ${frames.length} 帧），导出可能耗时较久且文件偏大，建议适当降低帧率或缩小选段。`;
  } else if (layout.totalWidth >= 800 && frames.length > 140) {
    warning = `高清宽屏且帧数较多（约 ${frames.length} 帧），文件体积可能较大，适合先预览或改用 600px。`;
  }

  return {
    width: layout.totalWidth,
    height: layout.totalHeight,
    rangeStartMs,
    rangeEndMs,
    frameCount: frames.length,
    outputDurationMs,
    warning,
  };
}
