import { findActiveStepIndex, renderFrameSvg, sampleScene, type Scene } from "@xivstrat/diagram-core";
import { drawArenaBackdrop } from "../canvas/backdrop.ts";
import { drawExportHud, type ExportLayout } from "../canvas/hud.ts";
import { DEFAULT_STAGE_THEME, resolveStageSurface, type StageTheme } from "../canvas/theme.ts";
import { drawMotionTrails } from "../canvas/trails.ts";
import { GRID_DIVISIONS } from "../gridSnap.ts";
import type { ObjectTrailCache, TrailMode } from "../trails.ts";
import { makeInlineRoleIconResolver, type PreloadedExportAssets } from "./assets.ts";
import { formatTimeShort } from "./timeline.ts";

export interface RenderExportFrameOptions {
  layout: ExportLayout;
  timeMs: number;
  rangeStartMs: number;
  rangeEndMs: number;
  progress: number;
  theme?: StageTheme;
  showGrid?: boolean;
  showHud?: boolean;
  trailMode?: TrailMode;
  trails: readonly ObjectTrailCache[];
  activeWindowMs?: number;
}

function withExplicitSvgDimensions(svg: string, width: number, height: number): string {
  return svg.replace(
    /^<svg\s/,
    `<svg width="${Math.round(width)}" height="${Math.round(height)}" `,
  );
}

async function rasterizeSvg(svg: string, width: number, height: number): Promise<HTMLImageElement> {
  const sized = withExplicitSvgDimensions(svg, width, height);
  const blob = new Blob([sized], { type: "image/svg+xml;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = objectUrl;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * 在离屏 Canvas 上按「底板与网格 → 运动尾迹 → 前景 SVG → 可选底部 HUD」顺序合成单帧。
 * 供 GIF 与 PNG 导出共同复用。
 */
export async function renderExportFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  assets: PreloadedExportAssets,
  options: RenderExportFrameOptions,
): Promise<void> {
  const {
    layout,
    timeMs,
    rangeStartMs,
    rangeEndMs,
    progress,
    theme = DEFAULT_STAGE_THEME,
    showGrid = true,
    showHud = true,
    trailMode = "active",
    trails,
    activeWindowMs = 2000,
  } = options;

  const hasBg = Boolean(assets.backgroundImage);
  const surface = resolveStageSurface(theme, hasBg);
  const frame = sampleScene(scene, timeMs);

  ctx.clearRect(0, 0, layout.totalWidth, layout.totalHeight);

  // Layer 1: 底板 + 背景图 + 战术网格
  drawArenaBackdrop(ctx, {
    width: layout.arenaWidthPx,
    height: layout.arenaHeightPx,
    backgroundImage: assets.backgroundImage,
    theme,
    fillSolidBackdrop: true,
    showGrid,
    showSnapGrid: false,
    gridDivisions: GRID_DIVISIONS,
  });

  // Layer 2: 运动尾迹
  if (trailMode !== "off") {
    drawMotionTrails(ctx, {
      width: layout.arenaWidthPx,
      height: layout.arenaHeightPx,
      arenaWidth: scene.arena.width,
      arenaHeight: scene.arena.height,
      trails,
      timeMs,
      mode: trailMode,
      activeWindowMs,
      surface,
    });
  }

  // Layer 3: 核心 SVG 前景（透明背景 + 内联图标）
  const svg = renderFrameSvg(scene, frame, {
    background: "transparent",
    surface,
    roleIconUrls: makeInlineRoleIconResolver(assets),
  });
  const foregroundImg = await rasterizeSvg(svg, layout.arenaWidthPx, layout.arenaHeightPx);
  ctx.drawImage(foregroundImg, 0, 0, layout.arenaWidthPx, layout.arenaHeightPx);

  // Layer 4: 底部外扩 HUD（步骤标题 + 进度条）
  if (showHud && layout.hudHeightPx > 0) {
    const steps = scene.steps ?? [];
    const activeStepIndex = findActiveStepIndex(scene, timeMs);
    const activeStep = activeStepIndex >= 0 ? steps[activeStepIndex] : undefined;
    const stepBadge = activeStep ? `步骤 ${activeStepIndex + 1}/${steps.length}` : undefined;
    const title = activeStep?.title || scene.title || "站位图";
    const span = rangeEndMs - rangeStartMs;
    const timeText = span > 0
      ? `${formatTimeShort(timeMs - rangeStartMs)} / ${formatTimeShort(span)}`
      : formatTimeShort(timeMs);

    drawExportHud(ctx, {
      x: 0,
      y: layout.arenaHeightPx,
      width: layout.totalWidth,
      height: layout.hudHeightPx,
      surface,
      progress,
      stepBadge,
      title,
      timeText,
    });
  }
}
