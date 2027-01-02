import { getSceneDuration, type Scene } from "@xivstrat/diagram-core";
import { computeExportLayout } from "../canvas/hud.ts";
import { DEFAULT_STAGE_THEME, resolveStageSurface, type StageTheme } from "../canvas/theme.ts";
import { buildSceneTrails, type TrailMode } from "../trails.ts";
import { preloadExportAssets } from "./assets.ts";
import { renderExportFrameToCanvas } from "./frameRenderer.ts";
import type { GifWorkerInMessage, GifWorkerOutMessage } from "./gifEncoder.worker.ts";
import { planGifFrames } from "./timeline.ts";

export interface ExportProgress {
  stage: "assets" | "rendering" | "encoding";
  completed: number;
  total: number;
}

export interface ExportMediaResult {
  blob: Blob;
  width: number;
  height: number;
  frameCount: number;
  warnings: string[];
}

export interface ExportPngOptions {
  timeMs: number;
  outputWidth?: number;
  theme?: StageTheme;
  showGrid?: boolean;
  showHud?: boolean;
  trailMode?: TrailMode;
  activeWindowMs?: number;
  loadBackgroundBlob?: (assetId: string, signal?: AbortSignal) => Promise<Blob | null>;
  signal?: AbortSignal;
}

export interface ExportGifOptions {
  startMs?: number;
  endMs?: number;
  outputWidth?: number;
  fps?: number;
  speed?: number;
  endHoldMs?: number;
  theme?: StageTheme;
  showGrid?: boolean;
  showHud?: boolean;
  trailMode?: TrailMode;
  activeWindowMs?: number;
  loadBackgroundBlob?: (assetId: string, signal?: AbortSignal) => Promise<Blob | null>;
  signal?: AbortSignal;
  onProgress?: (progress: ExportProgress) => void;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("已取消导出", "AbortError");
  }
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("无法生成 PNG 图片"));
    }, "image/png");
  });
}

function createExportCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("浏览器不支持 2D Canvas 导出");
  return { canvas, ctx };
}

export async function exportScenePng(
  scene: Scene,
  options: ExportPngOptions,
): Promise<ExportMediaResult> {
  const {
    timeMs,
    outputWidth = 800,
    theme = DEFAULT_STAGE_THEME,
    showGrid = true,
    showHud = true,
    trailMode = "off",
    activeWindowMs = 2000,
    loadBackgroundBlob,
    signal,
  } = options;

  throwIfAborted(signal);
  const assets = await preloadExportAssets(scene, { signal, loadBackgroundBlob });
  try {
    throwIfAborted(signal);
    const layout = computeExportLayout(
      scene.arena.width,
      scene.arena.height,
      outputWidth,
      showHud,
    );
    const { canvas, ctx } = createExportCanvas(layout.totalWidth, layout.totalHeight);
    const surface = resolveStageSurface(theme, Boolean(assets.backgroundImage));
    const trails = trailMode === "off" ? [] : buildSceneTrails(scene, 40, surface);
    const duration = getSceneDuration(scene);
    const clampedTime = Math.min(duration, Math.max(0, timeMs));
    const progress = duration > 0 ? clampedTime / duration : 1;

    await renderExportFrameToCanvas(ctx, scene, assets, {
      layout,
      timeMs: clampedTime,
      rangeStartMs: 0,
      rangeEndMs: duration,
      progress,
      theme,
      showGrid,
      showHud,
      trailMode,
      trails,
      activeWindowMs,
    });
    throwIfAborted(signal);
    const blob = await canvasToPngBlob(canvas);
    return {
      blob,
      width: layout.totalWidth,
      height: layout.totalHeight,
      frameCount: 1,
      warnings: assets.warnings,
    };
  } finally {
    assets.dispose();
  }
}

export async function exportSceneGif(
  scene: Scene,
  options: ExportGifOptions = {},
): Promise<ExportMediaResult> {
  const {
    outputWidth = 600,
    fps = 15,
    speed = 1,
    endHoldMs = 1000,
    theme = DEFAULT_STAGE_THEME,
    showGrid = true,
    showHud = true,
    trailMode = "active",
    activeWindowMs = 2000,
    loadBackgroundBlob,
    signal,
    onProgress,
  } = options;

  const duration = getSceneDuration(scene);
  const rangeStartMs = Math.min(duration, Math.max(0, Math.round(options.startMs ?? 0)));
  const rangeEndMs = Math.min(duration, Math.max(rangeStartMs, Math.round(options.endMs ?? duration)));

  onProgress?.({ stage: "assets", completed: 0, total: 1 });
  throwIfAborted(signal);
  const assets = await preloadExportAssets(scene, { signal, loadBackgroundBlob });
  let worker: Worker | null = null;
  let onAbort: (() => void) | null = null;

  try {
    throwIfAborted(signal);
    const layout = computeExportLayout(
      scene.arena.width,
      scene.arena.height,
      outputWidth,
      showHud,
    );
    const surface = resolveStageSurface(theme, Boolean(assets.backgroundImage));
    const trails = trailMode === "off" ? [] : buildSceneTrails(scene, 40, surface);
    const plannedFrames = planGifFrames(scene, {
      startMs: rangeStartMs,
      endMs: rangeEndMs,
      fps,
      speed,
      endHoldMs,
      showHud,
      trailMode,
      activeWindowMs,
      dedupeStaticFrames: true,
    });

    const { canvas, ctx } = createExportCanvas(layout.totalWidth, layout.totalHeight);
    worker = new Worker(new URL("./gifEncoder.worker.ts", import.meta.url), { type: "module" });

    const workerDone = new Promise<Uint8Array>((resolve, reject) => {
      if (!worker) return reject(new Error("Worker 启动失败"));
      worker.onmessage = (event: MessageEvent<GifWorkerOutMessage>) => {
        if (event.data.type === "done") resolve(new Uint8Array(event.data.buffer));
        else reject(new Error(event.data.message));
      };
      worker.onerror = (event) => {
        reject(new Error(event.message || "GIF 编码线程异常"));
      };
      onAbort = () => {
        worker?.terminate();
        worker = null;
        reject(new DOMException("已取消导出", "AbortError"));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
    });

    const initMsg: GifWorkerInMessage = {
      type: "init",
      width: layout.totalWidth,
      height: layout.totalHeight,
      repeat: 0,
    };
    worker.postMessage(initMsg);

    const total = plannedFrames.length;
    for (let i = 0; i < total; i += 1) {
      throwIfAborted(signal);
      const frame = plannedFrames[i]!;
      await renderExportFrameToCanvas(ctx, scene, assets, {
        layout,
        timeMs: frame.timeMs,
        rangeStartMs,
        rangeEndMs,
        progress: frame.progress,
        theme,
        showGrid,
        showHud,
        trailMode,
        trails,
        activeWindowMs,
      });
      throwIfAborted(signal);
      const imageData = ctx.getImageData(0, 0, layout.totalWidth, layout.totalHeight);
      const buffer = imageData.data.buffer;
      const frameMsg: GifWorkerInMessage = {
        type: "frame",
        buffer,
        delayMs: frame.delayMs,
      };
      worker.postMessage(frameMsg, [buffer]);
      onProgress?.({ stage: "rendering", completed: i + 1, total });
    }

    onProgress?.({ stage: "encoding", completed: total, total });
    const finishMsg: GifWorkerInMessage = { type: "finish" };
    worker.postMessage(finishMsg);

    const bytes = await workerDone;
    const ownedBytes = new Uint8Array(bytes.byteLength);
    ownedBytes.set(bytes);
    const blob = new Blob([ownedBytes], { type: "image/gif" });
    return {
      blob,
      width: layout.totalWidth,
      height: layout.totalHeight,
      frameCount: total,
      warnings: assets.warnings,
    };
  } finally {
    if (onAbort && signal) signal.removeEventListener("abort", onAbort);
    worker?.terminate();
    assets.dispose();
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
}
