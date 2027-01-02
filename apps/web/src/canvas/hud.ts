import { getStagePalette, type StageSurface } from "./theme.ts";

export interface ExportLayout {
  arenaWidthPx: number;
  arenaHeightPx: number;
  hudHeightPx: number;
  totalWidth: number;
  totalHeight: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 计算导出画布的场地与底部外扩 HUD 尺寸。 */
export function computeExportLayout(
  arenaWidth: number,
  arenaHeight: number,
  outputWidth: number,
  showHud: boolean,
): ExportLayout {
  const safeArenaW = arenaWidth > 0 ? arenaWidth : 600;
  const safeArenaH = arenaHeight > 0 ? arenaHeight : 600;
  const arenaWidthPx = Math.max(160, Math.round(outputWidth));
  const arenaHeightPx = Math.max(120, Math.round((arenaWidthPx * safeArenaH) / safeArenaW));
  const hudHeightPx = showHud ? Math.round(clamp(arenaWidthPx * 0.075, 38, 60)) : 0;
  return {
    arenaWidthPx,
    arenaHeightPx,
    hudHeightPx,
    totalWidth: arenaWidthPx,
    totalHeight: arenaHeightPx + hudHeightPx,
  };
}

export interface DrawExportHudOptions {
  x: number;
  y: number;
  width: number;
  height: number;
  surface: StageSurface;
  /** 导出区间内进度 0..1 */
  progress: number;
  /** 当前步骤标签，例如「步骤 2/5」；无步骤时可留空 */
  stepBadge?: string;
  /** 主标题：当前步骤标题，或场景标题/默认「站位图」 */
  title: string;
  /** 右侧时间文本，例如「1.2s / 8.0s」 */
  timeText: string;
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = "…";
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(text.slice(0, mid) + ellipsis).width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return low > 0 ? text.slice(0, low) + ellipsis : ellipsis;
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  ctx.fill();
}

/** 在场地正下方绘制外扩的「步骤标题 + 进度条」信息栏，避免遮挡场地边缘内容与 S 方位标。 */
export function drawExportHud(ctx: CanvasRenderingContext2D, options: DrawExportHudOptions): void {
  const { x, y, width, height, surface, stepBadge, title, timeText } = options;
  if (!(width > 0 && height > 0)) return;
  const progress = clamp(options.progress, 0, 1);
  const { hud } = getStagePalette(surface);

  ctx.save();
  // 背景
  ctx.fillStyle = hud.background;
  ctx.fillRect(x, y, width, height);

  // 顶部分隔线
  ctx.fillStyle = hud.borderTop;
  ctx.fillRect(x, y, width, 1);

  // 3px 细进度条
  const barHeight = Math.max(3, Math.round(height * 0.075));
  ctx.fillStyle = hud.trackBg;
  ctx.fillRect(x, y, width, barHeight);
  if (progress > 0) {
    ctx.fillStyle = hud.trackFill;
    ctx.fillRect(x, y, Math.max(1, width * progress), barHeight);
  }

  const contentTop = y + barHeight;
  const contentHeight = height - barHeight;
  const centerY = contentTop + contentHeight / 2;
  const padX = Math.round(clamp(width * 0.025, 10, 18));
  const fontSize = Math.round(clamp(height * 0.3, 11, 15));
  const timeFontSize = Math.max(10, fontSize - 1);

  // 右侧时间文本
  ctx.font = `500 ${timeFontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillStyle = hud.timeText;
  const timeWidth = ctx.measureText(timeText).width;
  ctx.fillText(timeText, x + width - padX, centerY);

  // 左侧步骤徽章
  let cursorX = x + padX;
  const gap = Math.round(clamp(fontSize * 0.6, 6, 10));
  if (stepBadge) {
    const badgeFontSize = Math.max(10, fontSize - 1);
    ctx.font = `600 ${badgeFontSize}px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
    const badgePadX = Math.round(badgeFontSize * 0.6);
    const badgeH = Math.round(clamp(contentHeight * 0.56, 18, 26));
    const badgeW = Math.ceil(ctx.measureText(stepBadge).width + badgePadX * 2);
    ctx.fillStyle = hud.badgeBg;
    fillRoundedRect(ctx, cursorX, centerY - badgeH / 2, badgeW, badgeH, badgeH / 2);
    ctx.fillStyle = hud.badgeText;
    ctx.textAlign = "center";
    ctx.fillText(stepBadge, cursorX + badgeW / 2, centerY);
    cursorX += badgeW + gap;
  }

  // 主标题（超出时自动省略号截断）
  const maxTitleWidth = x + width - padX - timeWidth - gap - cursorX;
  if (maxTitleWidth > 16) {
    ctx.font = `600 ${fontSize}px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.fillStyle = hud.titleText;
    ctx.textAlign = "left";
    ctx.fillText(truncateText(ctx, title, maxTitleWidth), cursorX, centerY);
  }

  ctx.restore();
}
