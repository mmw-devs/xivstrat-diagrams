import type { Arena, Point } from "@xivstrat/diagram-core";
import { clamp, round1 } from "./composables/utils";
import { simplifyStroke } from "./pathGeometry";

// arena.svg 的网格随场地宽高分别拉伸。运算始终使用场地坐标。
export const GRID_DIVISIONS = 12;

function nearestLine(value: number, size: number, min = 0, max = size): number {
  // 逐条比较取整后的网格线。整组对象占满场地时，可能没有可用交点。
  let best = clamp(value, min, max);
  let distance = Infinity;
  for (let i = 0; i <= GRID_DIVISIONS; i++) {
    const line = i === GRID_DIVISIONS ? size : round1(size * i / GRID_DIVISIONS);
    if (line < min || line > max) continue;
    const gap = Math.abs(value - line);
    if (gap <= distance) {
      best = line;
      distance = gap;
    }
  }
  return best;
}

export function snapPoint([x, y]: Point, arena: Arena): Point {
  return [nearestLine(x, arena.width), nearestLine(y, arena.height)];
}

export interface DragItem {
  id: string;
  startX: number;
  startY: number;
}

/** 吸附被按下的对象中心，整组选区只应用一次平移。 */
export function moveOffset(
  items: readonly DragItem[], hitId: string, [dx, dy]: Point, arena: Arena, snap: boolean,
): Point {
  const anchor = items.find((item) => item.id === hitId);
  if (!anchor) return [0, 0];
  function offset(axis: "startX" | "startY", delta: number, size: number, start: number) {
    const positions = items.map((item) => item[axis]);
    const min = -Math.min(...positions);
    const max = size - Math.max(...positions);
    if (!snap) return clamp(delta, min, max);
    return nearestLine(start + delta, size, start + min, start + max) - start;
  }
  return [
    offset("startX", dx, arena.width, anchor.startX),
    offset("startY", dy, arena.height, anchor.startY),
  ];
}

/** 只吸附简化后的笔迹，避免斜线因逐个采样点取整而出现阶梯。 */
export function snapStroke([start, ...rest]: readonly Point[], arena: Arena) {
  const aligned = [start, ...rest.map((point) => snapPoint(point, arena))];
  return { via: simplifyStroke(aligned, 0), end: aligned[aligned.length - 1] };
}
