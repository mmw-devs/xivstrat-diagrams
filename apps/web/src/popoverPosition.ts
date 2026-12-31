export interface PopoverAnchor {
  x: number;
  y: number;
}

export interface PopoverSize {
  width: number;
  height: number;
}

export interface PopoverBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PopoverPositionOptions {
  gap?: number;
  margin?: number;
  topSafe?: number;
  bottomSafe?: number;
  offsetY?: number;
}

export interface PopoverPosition {
  left: number;
  top: number;
  placement: "right" | "left";
  maxHeight: number;
}

function clamp(value: number, min: number, max: number): number {
  if (min > max) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * 计算对象旁属性浮窗的安全位置（纯函数，不依赖 DOM）。
 * 默认放在对象右侧；若右侧空间不足且左侧空间更充裕，则自动翻转至左侧，并裁剪在工作区安全边界内。
 * 返回的 maxHeight 为当前上下安全区内可容纳的最大高度，避免与顶部工具栏或底部时间轴重叠。
 */
export function computePopoverPosition(
  anchor: PopoverAnchor,
  popoverSize: PopoverSize,
  bounds: PopoverBounds,
  options: PopoverPositionOptions = {},
): PopoverPosition {
  const gap = options.gap ?? 28;
  const margin = options.margin ?? 10;
  const topSafe = options.topSafe ?? 64;
  const bottomSafe = options.bottomSafe ?? 16;
  const offsetY = options.offsetY ?? -48;

  const rightSpace = bounds.right - margin - (anchor.x + gap);
  const leftSpace = anchor.x - gap - (bounds.left + margin);

  let placement: "right" | "left" = "right";
  let rawLeft = anchor.x + gap;
  if (rightSpace < popoverSize.width && leftSpace > rightSpace) {
    placement = "left";
    rawLeft = anchor.x - gap - popoverSize.width;
  }

  const availableHeight = Math.max(120, bounds.bottom - bottomSafe - (bounds.top + topSafe));
  const effectiveHeight = Math.min(popoverSize.height, availableHeight);

  const left = Math.round(
    clamp(rawLeft, bounds.left + margin, bounds.right - popoverSize.width - margin),
  );
  const top = Math.round(
    clamp(
      anchor.y + offsetY,
      bounds.top + topSafe,
      bounds.bottom - effectiveHeight - bottomSafe,
    ),
  );
  const maxHeight = Math.max(120, Math.round(bounds.bottom - bottomSafe - top));

  return { left, top, placement, maxHeight };
}
