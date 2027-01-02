import {
  DEFAULT_STAGE_THEME,
  getStagePalette,
  resolveStageSurface,
  type StageTheme,
} from "./theme.ts";

export interface DrawableImage {
  readonly width: number;
  readonly height: number;
  readonly naturalWidth?: number;
  readonly naturalHeight?: number;
}

export interface DrawArenaBackdropOptions {
  width: number;
  height: number;
  backgroundImage?: (CanvasImageSource & DrawableImage) | null;
  theme?: StageTheme;
  /** 导出 GIF/PNG 时填充实心底板；实时舞台保持透明以透出 .stage-wrap 磨砂底板。 */
  fillSolidBackdrop?: boolean;
  showGrid?: boolean;
  showSnapGrid?: boolean;
  gridDivisions?: number;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource & DrawableImage,
  width: number,
  height: number,
): void {
  const natW = image.naturalWidth || image.width || width;
  const natH = image.naturalHeight || image.height || height;
  if (!(natW > 0 && natH > 0)) return;
  const scale = Math.max(width / natW, height / natH);
  const drawW = natW * scale;
  const drawH = natH * scale;
  ctx.drawImage(image, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
}

/**
 * 纯 Canvas2D 场地底图与战术网格绘制，供实时画布 ArenaBackdropCanvas
 * 与离屏 GIF/PNG 导出共用同一份实现。
 */
export function drawArenaBackdrop(
  ctx: CanvasRenderingContext2D,
  options: DrawArenaBackdropOptions,
): void {
  const {
    width,
    height,
    backgroundImage = null,
    theme = DEFAULT_STAGE_THEME,
    fillSolidBackdrop = false,
    showGrid = true,
    showSnapGrid = false,
    gridDivisions = 12,
  } = options;
  if (!(width > 0 && height > 0)) return;

  const hasBg = Boolean(backgroundImage);
  const surface = resolveStageSurface(theme, hasBg);
  const palette = getStagePalette(surface, hasBg);

  if (fillSolidBackdrop) {
    ctx.fillStyle = palette.solidBackdrop;
    ctx.fillRect(0, 0, width, height);
  }

  if (backgroundImage) {
    drawCoverImage(ctx, backgroundImage, width, height);
  }

  const divisions = Math.max(2, Math.round(gridDivisions));
  if (showGrid) {
    const half = divisions * 0.5;
    const q1 = divisions * 0.25;
    const q3 = divisions * 0.75;

    ctx.save();
    ctx.lineWidth = 1;

    // 次网格线（12 等分）
    ctx.strokeStyle = palette.subGrid;
    ctx.beginPath();
    for (let i = 1; i < divisions; i += 1) {
      if (i === half || i === q1 || i === q3) continue;
      const x = Math.round((width * i) / divisions) + 0.5;
      const y = Math.round((height * i) / divisions) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // 四等分主线（25% / 75%）
    ctx.strokeStyle = palette.majorGrid;
    ctx.beginPath();
    for (const i of [q1, q3]) {
      if (!Number.isInteger(i)) continue;
      const x = Math.round((width * i) / divisions) + 0.5;
      const y = Math.round((height * i) / divisions) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // 中轴线（50% X/Y）
    const cx = Math.round(width * 0.5) + 0.5;
    const cy = Math.round(height * 0.5) + 0.5;
    ctx.strokeStyle = palette.axisGrid;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, height);
    ctx.moveTo(0, cy);
    ctx.lineTo(width, cy);
    ctx.stroke();

    // 中心轻十字准星
    const arm = 8;
    ctx.strokeStyle = palette.crosshair;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(width * 0.5 - arm, height * 0.5);
    ctx.lineTo(width * 0.5 + arm, height * 0.5);
    ctx.moveTo(width * 0.5, height * 0.5 - arm);
    ctx.lineTo(width * 0.5, height * 0.5 + arm);
    ctx.stroke();

    // 极简半透明外框
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

    // 极简 N / S / W / E 无衬线方位标记
    ctx.fillStyle = palette.compassText;
    ctx.font = '600 12px "Segoe UI", "PingFang SC", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const inset = 14;
    ctx.fillText("N", width * 0.5, inset);
    ctx.fillText("S", width * 0.5, height - inset);
    ctx.fillText("W", inset, height * 0.5);
    ctx.fillText("E", width - inset, height * 0.5);
    ctx.restore();
  }

  if (showSnapGrid) {
    ctx.save();
    ctx.fillStyle = palette.snapDot;
    for (let ix = 0; ix <= divisions; ix += 1) {
      const x = (width * ix) / divisions;
      for (let iy = 0; iy <= divisions; iy += 1) {
        const y = (height * iy) / divisions;
        ctx.beginPath();
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
