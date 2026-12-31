import { computed, onBeforeUnmount, ref, watch, type Ref } from "vue";
import {
  findActiveStepIndex,
  getSceneDuration,
  sampleScene,
  type Scene,
} from "@xivstrat/diagram-core";
import type { CanvasModeState } from "./useCanvasMode";
import type { EditorSelection } from "./useEditorSelection";

export const PLAYBACK_SPEEDS = [0.5, 1, 1.5, 2] as const;
/** 拖动时间轴或暂停时的轻微磁吸阈值（ms）。 */
export const SCRUB_SNAP_MS = 15;
/** 自动插帧时的关键帧强制吸附阈值（ms）：在此范围内修改将吸附已有关键帧。 */
export const AUTO_KEYFRAME_SNAP_MS = 100;

export type LoopMode = "off" | "all" | "segment";

export interface SegmentRange {
  fromMs: number;
  toMs: number;
  fromId: string;
  toId: string;
}

/**
 * 同窗播放与时间轴游标控制：与编辑器共用同一画布和时间轴，避免切屏跳变。
 * 播放进度与循环模式仅保存在本机内存，不写入 Yjs 文档或协作在线状态。
 */
export function useTimelinePlayback(
  scene: Ref<Scene | null>,
  selection: EditorSelection,
  canvasMode: CanvasModeState,
) {
  const playing = ref(false);
  const playheadMs = ref(0);
  const speed = ref<number>(1);
  const loopMode = ref<LoopMode>("off");
  const lockedSegment = ref<SegmentRange | null>(null);

  let raf = 0;
  let lastTick = 0;

  const duration = computed(() => (scene.value ? getSceneDuration(scene.value) : 0));

  const isBetweenKeyframes = computed(() => {
    if (playing.value || !scene.value) return false;
    return !scene.value.keyframes.some((keyframe) => Math.abs(keyframe.atMs - playheadMs.value) < 0.5);
  });

  const displayTimeMs = computed(() => {
    if (playing.value || isBetweenKeyframes.value) return playheadMs.value;
    return selection.selectedKeyframe.value?.atMs ?? 0;
  });

  const displayFrame = computed(() => {
    if (!scene.value) return null;
    return sampleScene(scene.value, displayTimeMs.value);
  });

  const activeStepIndex = computed(() => {
    if (!scene.value) return -1;
    return findActiveStepIndex(scene.value, displayTimeMs.value);
  });

  const activeStep = computed(() => {
    const index = activeStepIndex.value;
    if (index < 0) return null;
    return scene.value?.steps?.[index] ?? null;
  });

  function cancelLoop(): void {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function findNearbyKeyframe(ms: number, tolerance = SCRUB_SNAP_MS) {
    const current = scene.value;
    if (!current) return null;
    let best: Scene["keyframes"][number] | null = null;
    let bestDist = Infinity;
    for (const keyframe of current.keyframes) {
      const dist = Math.abs(keyframe.atMs - ms);
      if (dist <= tolerance && dist < bestDist) {
        best = keyframe;
        bestDist = dist;
      }
    }
    return best;
  }

  /** 停在两帧之间时，检查是否落在自动插帧吸附阈值内。 */
  const nearbyAutoSnapKeyframe = computed(() => {
    if (!isBetweenKeyframes.value) return null;
    return findNearbyKeyframe(playheadMs.value, AUTO_KEYFRAME_SNAP_MS);
  });

  function computeSegmentForTime(ms: number): SegmentRange | null {
    const sorted = selection.sortedKeyframes.value;
    if (sorted.length < 2) return null;
    for (let i = 0; i < sorted.length - 1; i++) {
      const from = sorted[i]!;
      const to = sorted[i + 1]!;
      if (ms >= from.atMs && ms < to.atMs) {
        return { fromMs: from.atMs, toMs: to.atMs, fromId: from.id, toId: to.id };
      }
    }
    const from = sorted[sorted.length - 2]!;
    const to = sorted[sorted.length - 1]!;
    return { fromMs: from.atMs, toMs: to.atMs, fromId: from.id, toId: to.id };
  }

  function computeCurrentSegment(): SegmentRange | null {
    const sorted = selection.sortedKeyframes.value;
    if (sorted.length < 2) return null;
    if (playing.value || isBetweenKeyframes.value) {
      return computeSegmentForTime(playheadMs.value);
    }
    const index = sorted.findIndex((item) => item.id === selection.selectedKeyframeId.value);
    if (index > 0) {
      const from = sorted[index - 1]!;
      const to = sorted[index]!;
      return { fromMs: from.atMs, toMs: to.atMs, fromId: from.id, toId: to.id };
    }
    const from = sorted[0]!;
    const to = sorted[1]!;
    return { fromMs: from.atMs, toMs: to.atMs, fromId: from.id, toId: to.id };
  }

  const segmentRange = computed<SegmentRange | null>(() => {
    if (lockedSegment.value) return lockedSegment.value;
    return computeCurrentSegment();
  });

  function cycleLoopMode(): LoopMode {
    if (loopMode.value === "off") loopMode.value = "all";
    else if (loopMode.value === "all") loopMode.value = "segment";
    else loopMode.value = "off";
    return loopMode.value;
  }

  function pause(): void {
    cancelLoop();
    const wasPlaying = playing.value;
    playing.value = false;
    lockedSegment.value = null;
    if (wasPlaying) canvasMode.exitPreview();
    const nearby = findNearbyKeyframe(playheadMs.value);
    if (nearby) {
      playheadMs.value = nearby.atMs;
      if (selection.selectedKeyframeId.value !== nearby.id) {
        selection.selectKeyframe(nearby.id);
      }
    }
  }

  function tick(now: number): void {
    if (!playing.value) return;
    const total = duration.value;
    if (total <= 0) {
      pause();
      return;
    }
    const next = playheadMs.value + Math.min(100, Math.max(0, now - lastTick)) * speed.value;
    lastTick = now;
    if (loopMode.value === "segment") {
      const seg = segmentRange.value;
      if (seg && seg.toMs > seg.fromMs) {
        const span = seg.toMs - seg.fromMs;
        playheadMs.value = next >= seg.toMs ? seg.fromMs + ((next - seg.fromMs) % span) : next;
        raf = requestAnimationFrame(tick);
        return;
      }
    }
    if (next >= total && loopMode.value !== "all") {
      playheadMs.value = total;
      const lastKf = selection.sortedKeyframes.value.at(-1);
      if (lastKf) selection.selectKeyframe(lastKf.id);
      pause();
      return;
    }
    playheadMs.value = next >= total ? next % total : next;
    raf = requestAnimationFrame(tick);
  }

  function play(startFromMs?: number): void {
    const total = duration.value;
    if (total <= 0) return;
    if (loopMode.value === "segment") {
      const seg = computeCurrentSegment();
      lockedSegment.value = seg;
      if (startFromMs !== undefined) {
        playheadMs.value = Math.min(total, Math.max(0, startFromMs));
      } else if (seg && (playheadMs.value < seg.fromMs || playheadMs.value >= seg.toMs)) {
        playheadMs.value = seg.fromMs;
      }
    } else {
      lockedSegment.value = null;
      if (startFromMs !== undefined) {
        playheadMs.value = Math.min(total, Math.max(0, startFromMs));
      } else if (playheadMs.value >= total) {
        playheadMs.value = 0;
      }
    }
    playing.value = true;
    canvasMode.enterPreview();
    lastTick = performance.now();
    cancelLoop();
    raf = requestAnimationFrame(tick);
  }

  function playSegment(): void {
    const total = duration.value;
    if (total <= 0) return;
    const seg = computeCurrentSegment();
    if (seg) {
      loopMode.value = "segment";
      play(seg.fromMs);
    } else {
      play();
    }
  }

  function togglePlay(startFromMs?: number): void {
    if (playing.value) pause();
    else play(startFromMs);
  }

  function scrubTo(ms: number): void {
    if (playing.value) pause();
    const total = duration.value;
    const clamped = Math.min(total, Math.max(0, Number.isFinite(ms) ? ms : 0));
    const nearby = findNearbyKeyframe(clamped);
    if (nearby) {
      playheadMs.value = nearby.atMs;
      if (selection.selectedKeyframeId.value !== nearby.id) {
        selection.selectKeyframe(nearby.id);
      }
    } else {
      playheadMs.value = Math.round(clamped);
    }
  }

  function restart(): void {
    if (playing.value) pause();
    playheadMs.value = 0;
    const first = selection.sortedKeyframes.value[0];
    if (first) selection.selectKeyframe(first.id);
  }

  function jumpToEnd(): void {
    if (playing.value) pause();
    playheadMs.value = duration.value;
    const last = selection.sortedKeyframes.value.at(-1);
    if (last) selection.selectKeyframe(last.id);
  }

  function stepKeyframe(delta: -1 | 1): void {
    if (playing.value) pause();
    const sorted = selection.sortedKeyframes.value;
    if (sorted.length === 0) return;
    const cur = displayTimeMs.value;
    let target: Scene["keyframes"][number] | undefined;
    if (delta < 0) {
      for (let i = sorted.length - 1; i >= 0; i--) {
        if (sorted[i]!.atMs < cur - 0.5) {
          target = sorted[i];
          break;
        }
      }
      target ??= sorted[0];
    } else {
      target = sorted.find((item) => item.atMs > cur + 0.5) ?? sorted[sorted.length - 1];
    }
    if (!target) return;
    playheadMs.value = target.atMs;
    if (selection.selectedKeyframeId.value !== target.id) {
      selection.selectKeyframe(target.id);
    }
  }

  function snapToNearestKeyframe(): void {
    const sorted = selection.sortedKeyframes.value;
    if (sorted.length === 0) return;
    const closest = sorted.reduce((best, item) =>
      Math.abs(item.atMs - playheadMs.value) < Math.abs(best.atMs - playheadMs.value) ? item : best,
    );
    playheadMs.value = closest.atMs;
    if (selection.selectedKeyframeId.value !== closest.id) {
      selection.selectKeyframe(closest.id);
    }
  }

  watch(
    () => selection.selectedKeyframe.value,
    (keyframe) => {
      if (!playing.value && keyframe) {
        playheadMs.value = keyframe.atMs;
      }
    },
    { immediate: true },
  );

  watch(loopMode, (next) => {
    if (!playing.value) {
      lockedSegment.value = null;
      return;
    }
    lockedSegment.value = next === "segment" ? computeSegmentForTime(playheadMs.value) : null;
  });

  watch(duration, (next) => {
    if (next <= 0 && playing.value) pause();
    if (playheadMs.value > next) playheadMs.value = next;
  });

  watch(
    () => canvasMode.isPreviewing.value,
    (previewing) => {
      if (!previewing && playing.value) {
        cancelLoop();
        playing.value = false;
        lockedSegment.value = null;
      }
    },
  );

  onBeforeUnmount(cancelLoop);

  return {
    playing,
    playheadMs,
    speed,
    loopMode,
    cycleLoopMode,
    segmentRange,
    nearbyAutoSnapKeyframe,
    duration,
    isBetweenKeyframes,
    displayTimeMs,
    displayFrame,
    activeStepIndex,
    activeStep,
    findNearbyKeyframe,
    play,
    playSegment,
    pause,
    togglePlay,
    scrubTo,
    restart,
    jumpToEnd,
    stepKeyframe,
    snapToNearestKeyframe,
  };
}

export type TimelinePlaybackState = ReturnType<typeof useTimelinePlayback>;
