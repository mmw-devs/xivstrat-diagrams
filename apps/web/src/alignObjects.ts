export type AlignKind = "left" | "center-x" | "right" | "top" | "center-y" | "bottom";
export type DistributeKind = "horizontal" | "vertical";

export interface PositionedItem {
  id: string;
  x: number;
  y: number;
}

function round1(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

/**
 * 计算多选对象对齐后的坐标补丁（纯函数，不依赖 DOM）。
 * 少于 2 个对象时不产生任何修改，且仅包含实际变化的坐标字段。
 */
export function computeAlignPatches(
  items: readonly PositionedItem[],
  kind: AlignKind,
): Record<string, { x?: number; y?: number }> {
  if (items.length < 2) return {};
  const xs = items.map((item) => item.x);
  const ys = items.map((item) => item.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const patches: Record<string, { x?: number; y?: number }> = {};
  for (const item of items) {
    if (kind === "left" || kind === "center-x" || kind === "right") {
      const target =
        kind === "left" ? minX : kind === "right" ? maxX : (minX + maxX) / 2;
      const x = round1(target);
      if (x !== round1(item.x)) patches[item.id] = { x };
    } else {
      const target =
        kind === "top" ? minY : kind === "bottom" ? maxY : (minY + maxY) / 2;
      const y = round1(target);
      if (y !== round1(item.y)) patches[item.id] = { y };
    }
  }
  return patches;
}

/**
 * 计算多选对象等距分布后的坐标补丁（纯函数，不依赖 DOM）。
 * 少于 3 个对象时不产生任何修改；两端对象保持原位，中间对象按主轴等距分配。
 */
export function computeDistributePatches(
  items: readonly PositionedItem[],
  kind: DistributeKind,
): Record<string, { x?: number; y?: number }> {
  if (items.length < 3) return {};
  const axis: "x" | "y" = kind === "horizontal" ? "x" : "y";
  const sorted = [...items].sort((a, b) => a[axis] - b[axis] || a.id.localeCompare(b.id));
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const span = last[axis] - first[axis];
  if (span === 0) return {};

  const step = span / (sorted.length - 1);
  const patches: Record<string, { x?: number; y?: number }> = {};
  for (let i = 1; i < sorted.length - 1; i++) {
    const item = sorted[i]!;
    const nextValue = round1(first[axis] + step * i);
    if (nextValue !== round1(item[axis])) {
      patches[item.id] = axis === "x" ? { x: nextValue } : { y: nextValue };
    }
  }
  return patches;
}
