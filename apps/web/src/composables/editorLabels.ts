import type { SceneObject, Tone } from "@xivstrat/diagram-core";
import { actorRoleLabel } from "../assets";

export function objectKindLabel(object: SceneObject): string {
  if (object.kind === "actor") return actorRoleLabel(object.role);
  if (object.kind === "label") return "文字";
  if (object.shape === "triangle") return object.right ? "直角三角" : "三角形";
  if (object.shape === "rotate") return object.direction === "ccw" ? "逆时针" : "顺时针";
  return {
    circle: "圆形",
    ring: "环形",
    sector: "扇形",
    line: "线段",
    rect: "矩形",
    arc: "扇环",
    polygon: "多边形",
    stack: "分摊",
    "line-stack": "直线分摊",
    knockback: "击退",
    "line-knockback": "直线击退",
    "line-knock-away": "双侧击退",
    proximity: "距离衰减",
    tower: "踩塔",
    eye: "视线",
    exaflare: "地火",
    starburst: "星芒",
  }[object.shape];
}

export function objectDisplay(object: SceneObject): string {
  if (object.kind === "label") return object.text;
  if (object.label) return object.label;
  if (/^(o|act|shp|lbl)_[a-z0-9]+$/.test(object.id)) {
    return objectKindLabel(object) + " · " + object.id.slice(-4);
  }
  return object.id;
}

/** 颜色语义的中文名，界面统一用它，不再直接显示 tone 原始英文值。 */
export const TONE_LABELS: Record<Tone, string> = {
  "team-a": "队伍 A",
  "team-b": "队伍 B",
  danger: "危险",
  warning: "警告",
  info: "信息",
  neutral: "中性",
  boss: "首领",
};

/** 色板里每个颜色语义对应的色点。 */
export const TONE_SWATCHES: Record<Tone, string> = {
  "team-a": "#2563eb",
  "team-b": "#16a34a",
  danger: "#dc2626",
  warning: "#d97706",
  info: "#0891b2",
  neutral: "#64748b",
  boss: "#7c3aed",
};
