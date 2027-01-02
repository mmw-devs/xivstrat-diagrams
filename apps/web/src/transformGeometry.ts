import type { Point, ShapeObject } from "@xivstrat/diagram-core";
import { clamp, round1 } from "./composables/utils";

export type ResizeHandleKind = "radius" | "innerRadius" | "outerRadius" | "length" | "width" | "height";

/** 0° 朝正上方、顺时针为正，与核心 Pose.rotation 语义一致。 */
export function rotationFromPoint(center: Point, pointer: Point, snap15 = false): number {
  const dx = pointer[0] - center[0];
  const dy = pointer[1] - center[1];
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return 0;
  let deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  if (snap15) deg = Math.round(deg / 15) * 15;
  // 归一化到 (-180, 180] 便于读数显示。
  while (deg > 180) deg -= 360;
  while (deg <= -180) deg += 360;
  const rounded = round1(deg);
  return rounded === -0 ? 0 : rounded;
}

/** 计算手柄在场地逻辑坐标系中的位置。 */
export function polarOffset(center: Point, radius: number, rotationDeg: number): Point {
  const rad = (rotationDeg * Math.PI) / 180;
  return [center[0] + radius * Math.sin(rad), center[1] - radius * Math.cos(rad)];
}

/**
 * 根据拖动的手柄类型和指针坐标计算形状对象的新几何参数。
 * 保证输出始终满足核心 Schema 与 ring-radius 语义校验。
 */
export function computeShapeResize(
  object: ShapeObject,
  handle: ResizeHandleKind,
  center: Point,
  pointer: Point,
  rotationDeg = 0,
): Record<string, number> | null {
  const dist = Math.hypot(pointer[0] - center[0], pointer[1] - center[1]);
  if (!Number.isFinite(dist)) return null;

  const rad = (rotationDeg * Math.PI) / 180;
  const dx = pointer[0] - center[0];
  const dy = pointer[1] - center[1];
  const localX = dx * Math.cos(rad) + dy * Math.sin(rad);
  const localY = -dx * Math.sin(rad) + dy * Math.cos(rad);

  switch (object.shape) {
    case "circle":
    case "sector":
    case "polygon":
    case "stack":
    case "knockback":
    case "proximity":
    case "tower":
    case "eye":
    case "exaflare":
    case "starburst":
    case "rotate":
      if (handle !== "radius") return null;
      return { radius: Math.max(5, round1(dist)) };
    case "ring":
    case "arc":
      if (handle === "outerRadius") {
        return { outerRadius: Math.max(round1(object.innerRadius + 2), round1(dist)) };
      }
      if (handle === "innerRadius") {
        const upper = Math.max(2, round1(object.outerRadius - 2));
        return { innerRadius: round1(clamp(dist, 2, upper)) };
      }
      return null;
    case "line":
      if (handle !== "length") return null;
      return { length: Math.max(10, round1(dist * 2)) };
    case "rect":
    case "triangle":
    case "line-stack":
    case "line-knockback":
    case "line-knock-away":
      if (handle === "width") {
        return { width: Math.max(10, round1(Math.abs(localX) * 2)) };
      }
      if (handle === "height") {
        return { height: Math.max(10, round1(Math.abs(localY) * 2)) };
      }
      return null;
  }
}
