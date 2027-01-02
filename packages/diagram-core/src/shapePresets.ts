/** 范围对象默认配色与调色板（参考 mogworks/xivplan，MIT）。 */
export const DEFAULT_AOE_COLOR = "#fc972b";
export const DEFAULT_AOE_OPACITY = 35;

export interface ShapeColorPreset {
  value: string;
  label: string;
}

export const SHAPE_COLOR_PRESETS: readonly ShapeColorPreset[] = [
  { value: "#fc972b", label: "常规橙" },
  { value: "#ff0000", label: "危险红" },
  { value: "#ffc800", label: "分摊黄" },
  { value: "#00e622", label: "安全绿" },
  { value: "#00d5e8", label: "冰青" },
  { value: "#0066ff", label: "水蓝" },
  { value: "#8b57fa", label: "雷紫" },
  { value: "#f269ff", label: "粉紫" },
  { value: "#bf00ff", label: "洋红" },
  { value: "#bae3ff", label: "苍蓝" },
  { value: "#ffffff", label: "亮白" },
  { value: "#20052e", label: "暗紫" },
];

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface Hsv {
  h: number;
  s: number;
  v: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseHex(hex: string): Rgb {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { r: 252, g: 151, b: 43 };
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function toHex({ r, g, b }: Rgb): string {
  const byte = (n: number) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, "0");
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

function rgbToHsv({ r, g, b }: Rgb): Hsv {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
    else if (max === gf) h = ((bf - rf) / d + 2) * 60;
    else h = ((rf - gf) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return { h, s, v };
}

function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const hf = ((h % 360) + 360) % 360;
  const sf = clamp(s, 0, 100) / 100;
  const vf = clamp(v, 0, 100) / 100;
  const c = vf * sf;
  const x = c * (1 - Math.abs(((hf / 60) % 2) - 1));
  const m = vf - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hf < 60) [r, g, b] = [c, x, 0];
  else if (hf < 120) [r, g, b] = [x, c, 0];
  else if (hf < 180) [r, g, b] = [0, c, x];
  else if (hf < 240) [r, g, b] = [0, x, c];
  else if (hf < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return {
    r: (r + m) * 255,
    g: (g + m) * 255,
    b: (b + m) * 255,
  };
}

/** 按比例提亮十六进制颜色（混合白色）。 */
export function lightenColor(hex: string, amount = 0.25): string {
  const { r, g, b } = parseHex(hex);
  const t = clamp(amount, 0, 1);
  return toHex({
    r: r + (255 - r) * t,
    g: g + (255 - g) * t,
    b: b + (255 - b) * t,
  });
}

/** 按比例压暗十六进制颜色（混合黑色）。 */
export function darkenColor(hex: string, amount = 0.15): string {
  const { r, g, b } = parseHex(hex);
  const t = 1 - clamp(amount, 0, 1);
  return toHex({
    r: r * t,
    g: g * t,
    b: b * t,
  });
}

/** 仿 xivplan getArrowStyle：略降饱和度并提亮，用于范围内部尖角箭头。 */
export function arrowTintColor(hex: string): string {
  const hsv = rgbToHsv(parseHex(hex));
  return toHex(hsvToRgb({ h: hsv.h, s: clamp(hsv.s - 10, 0, 100), v: clamp(hsv.v + 20, 0, 100) }));
}

/** 仿 xivplan getShadowColor：略降饱和度并压低明度，用于箭头轮廓/阴影。 */
export function shadowTintColor(hex: string): string {
  const hsv = rgbToHsv(parseHex(hex));
  return toHex(hsvToRgb({ h: hsv.h, s: clamp(hsv.s - 10, 0, 100), v: 30 }));
}

/** 仿 xivplan getStrokeWidth：线宽随尺寸自适应在 2..4px。 */
export function shapeStrokeWidth(sizeHint: number): number {
  const raw = Math.max(2, Math.min(4, sizeHint / 100));
  return Math.round(raw * 100) / 100;
}
