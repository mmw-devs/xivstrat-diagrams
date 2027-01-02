import type {
  ActorObject,
  LabelObject,
  Scene,
  SceneObject,
  ShapeObject,
  Tone,
} from "./schema.ts";
import { sampleScene, type Pose, type SampledFrame } from "./sample.ts";
import {
  isRotatableShape,
  renderExtendedShapeLocal,
  resolveShapePaint,
  type ShapePaint,
} from "./shapeSvg.ts";

interface ToneStyle {
  fill: string;
  stroke: string;
  text: string;
  fillOpacity: number;
}

/** 默认调色板。宿主可以通过主题配置扩展，核心只保证语义色与默认值有一份来源。 */
export const TONE_STYLES: Record<Tone, ToneStyle> = {
  "team-a": { fill: "#0d9488", stroke: "#115e59", text: "#ffffff", fillOpacity: 1 },
  "team-b": { fill: "#d97706", stroke: "#92400e", text: "#ffffff", fillOpacity: 1 },
  danger: { fill: "#ef4444", stroke: "#b91c1c", text: "#ffffff", fillOpacity: 0.22 },
  warning: { fill: "#f59e0b", stroke: "#b45309", text: "#ffffff", fillOpacity: 0.25 },
  info: { fill: "#3b82f6", stroke: "#1d4ed8", text: "#ffffff", fillOpacity: 0.2 },
  neutral: { fill: "#64748b", stroke: "#334155", text: "#ffffff", fillOpacity: 1 },
  boss: { fill: "#7c3aed", stroke: "#5b21b6", text: "#ffffff", fillOpacity: 1 },
};

export interface RenderOptions {
  /** 按素材 ID 解析可访问的图片地址；缺省时不渲染背景图。 */
  assetUrl?: (assetId: string) => string | undefined;
  /**
   * 按 actor 的 role 值解析图标地址列表。
   * 由宿主用素材仓库的注册表解析；缺省或没有地址时退回绘制圆形 / 标点。
   */
  roleIconUrls?: (role: string) => readonly string[] | undefined;
  ariaLabel?: string;
  /**
   * 画布背景模式：default 输出默认浅底矩形与背景图；
   * transparent 仅输出前景对象，供前端 Canvas 三层合成与 GIF/PNG 导出复用。
   */
  background?: "default" | "transparent";
  /**
   * 表面配色模式：light（缺省）输出原生高可读样式；
   * dark 注入深色底板适用的反白文字描边、图标轻投影与高亮范围描边。
   */
  surface?: "light" | "dark";
}

export interface RenderResult {
  svg: string;
  frame: SampledFrame;
}

export interface ObjectLocalSvg {
  /** 随 pose.rotation 绕原点 (0,0) 旋转的几何部分（仅 sector / line 有值）。 */
  rotatableSvg: string;
  /** 始终正向显示的部分（圆 / 环 / 角色图标 / 标点 / 文字标签），以 (0,0) 为中心。 */
  uprightSvg: string;
}

const ORIGIN_POSE: Pose = { x: 0, y: 0, rotation: 0, visible: true };

/** 纯字符串渲染：不依赖 DOM，可同时用于浏览器播放器、测试和构建期静态输出。 */
export function renderSceneSvg(scene: Scene, timeMs: number, options: RenderOptions = {}): string {
  return renderFrameSvg(scene, sampleScene(scene, timeMs), options);
}

export function renderFrameSvg(
  scene: Scene,
  frame: SampledFrame,
  options: RenderOptions = {},
): string {
  const { width, height } = scene.arena;
  const ariaLabel = options.ariaLabel ?? scene.title ?? "站位图";
  const background = options.background ?? "default";
  const surface = options.surface ?? "light";
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(width)} ${num(height)}" role="img" aria-label="${esc(ariaLabel)}" style="font-family:'Noto Sans SC','Microsoft YaHei',sans-serif">`,
  );
  if (surface === "dark") {
    parts.push(
      `<style>g image{filter:drop-shadow(0 2px 2px #150a0ab3)}text:not([paint-order]){font-weight:700}text[paint-order]{fill:#fff9eb;stroke:#281f1a;font-size:14px;stroke-width:4px}g>[stroke="#b91c1c"]{fill:#ff5228;fill-opacity:.33;stroke:#ff9560;stroke-width:2}g>[stroke="#b45309"]{stroke:#ffcf60}g>[stroke="#1d4ed8"]{stroke:#7edaff}</style>`,
    );
  }
  if (background === "default") {
    parts.push(`<rect x="0" y="0" width="${num(width)}" height="${num(height)}" fill="#f8fafc"/>`);

    const backgroundAsset = scene.arena.background?.assetId;
    if (backgroundAsset && options.assetUrl) {
      const url = options.assetUrl(backgroundAsset);
      if (url) {
        parts.push(
          `<image href="${esc(url)}" x="0" y="0" width="${num(width)}" height="${num(height)}" preserveAspectRatio="xMidYMid slice"/>`,
        );
      }
    }
  }

  const ordered = scene.objects
    .map((object, index) => ({ object, index }))
    .sort(
      (a, b) =>
        effectiveLayer(a.object) - effectiveLayer(b.object) || a.index - b.index,
    );

  for (const { object } of ordered) {
    const pose = frame.poses[object.id];
    if (!pose || !pose.visible) continue;
    parts.push(`<g data-id="${esc(object.id)}">${renderObject(object, pose, options)}</g>`);
  }

  parts.push("</svg>");
  return parts.join("");
}

export function effectiveLayer(object: SceneObject): number {
  if (object.layer !== undefined) return object.layer;
  if (object.kind === "shape") return 0;
  if (object.kind === "actor") return 20;
  return 30;
}

/**
 * 渲染单个对象在本地原点 (0,0) 处的 SVG 片段，供前端声明式 SVG 按 object.id
 * 稳定挂载并仅更新 transform/显隐，避免播放时整棵重建 DOM。
 */
export function renderObjectLocalSvg(
  object: SceneObject,
  options: RenderOptions = {},
): ObjectLocalSvg {
  if (object.kind === "actor") {
    return { rotatableSvg: "", uprightSvg: renderActor(object, ORIGIN_POSE, options) };
  }
  if (object.kind === "label") {
    return { rotatableSvg: "", uprightSvg: renderLabel(object, ORIGIN_POSE) };
  }
  const style = TONE_STYLES[object.tone ?? "danger"];
  const paint = resolveShapePaint(object, style);
  const body = isLegacyShape(object)
    ? renderShapeBody(object, ORIGIN_POSE, paint)
    : renderExtendedShapeLocal(object, paint);
  const label = object.label
    ? textElement(object.label, 0, 0, {
        size: 12,
        fill: paint.hasCustomStyle ? paint.baseColor : style.stroke,
        weight: 700,
        halo: true,
      })
    : "";
  if (isRotatableShape(object.shape)) {
    return { rotatableSvg: body, uprightSvg: label };
  }
  return { rotatableSvg: "", uprightSvg: `${body}${label}` };
}

function renderObject(object: SceneObject, pose: Pose, options: RenderOptions): string {
  if (object.kind === "actor") return renderActor(object, pose, options);
  if (object.kind === "label") return renderLabel(object, pose);
  return renderShape(object, pose);
}

function renderActor(object: ActorObject, pose: Pose, options: RenderOptions): string {
  const icons = (options.roleIconUrls?.(object.role) ?? []).filter(
    (url) => typeof url === "string" && url.length > 0,
  );
  if (icons.length > 0) return renderActorIcons(object, pose, icons);
  return renderActorShape(object, pose);
}

function renderActorIcons(object: ActorObject, pose: Pose, icons: readonly string[]): string {
  const { x, y } = pose;
  const size = object.size ?? actorDefaultSize(object.role);
  const edge = size * 2;
  const gap = icons.length > 1 ? size * 0.15 : 0;
  const totalWidth = icons.length * edge + (icons.length - 1) * gap;
  const left = x - totalWidth / 2;
  const top = y - edge / 2;
  const images = icons
    .map(
      (url, index) =>
        `<image href="${esc(url)}" x="${num(left + index * (edge + gap))}" y="${num(top)}" width="${num(edge)}" height="${num(edge)}" preserveAspectRatio="xMidYMid meet"/>`,
    )
    .join("");
  const label = object.label
    ? textElement(object.label, x, y + edge / 2 + 10, {
        size: 11,
        fill: "#334155",
        weight: 600,
        halo: true,
      })
    : "";
  return `${images}${label}`;
}

function isWaymarkRole(role: string): boolean {
  return role === "waymark" || role.startsWith("waymark-");
}

function actorDefaultSize(role: string): number {
  if (isWaymarkRole(role)) return 12;
  return role === "boss" || role === "enemy-level1" ? 22 : 13;
}

function defaultActorTone(role: string): Tone {
  if (role === "boss" || role === "enemy-level1") return "boss";
  if (isWaymarkRole(role)) return "warning";
  if (role === "marker") return "neutral";
  return "team-a";
}

function renderActorShape(object: ActorObject, pose: Pose): string {
  const style = TONE_STYLES[object.tone ?? defaultActorTone(object.role)];
  const { x, y } = pose;

  if (isWaymarkRole(object.role)) {
    const half = object.size ?? 12;
    const label = object.label ?? object.id;
    const text = label
      ? textElement(label, x, y, { size: 11, fill: style.text, weight: 700 })
      : "";
    const diamond = `${num(x)},${num(y - half)} ${num(x + half)},${num(y)} ${num(x)},${num(y + half)} ${num(x - half)},${num(y)}`;
    return `<polygon points="${diamond}" fill="${style.fill}" fill-opacity="1" stroke="${style.stroke}" stroke-width="1.5"/>${text}`;
  }

  const radius = object.size ?? (object.role === "marker" ? 4 : actorDefaultSize(object.role));
  const circle = `<circle cx="${num(x)}" cy="${num(y)}" r="${num(radius)}" fill="${style.fill}" fill-opacity="1" stroke="${style.stroke}" stroke-width="${object.role === "marker" ? 0 : 2}"/>`;
  if (!object.label) return circle;
  if (object.role === "marker") {
    return `${circle}${textElement(object.label, x, y - radius - 9, {
      size: 11,
      fill: "#334155",
      weight: 600,
      halo: true,
    })}`;
  }
  return `${circle}${textElement(object.label, x, y, { size: 11, fill: style.text, weight: 700 })}`;
}

function renderLabel(object: LabelObject, pose: Pose): string {
  const fill = object.tone ? TONE_STYLES[object.tone].stroke : "#1e293b";
  const body = textElement(object.text, pose.x, pose.y, {
    size: 13,
    fill,
    weight: 600,
    halo: true,
  });
  return object.label
    ? `${textElement(object.label, pose.x, pose.y - 18, { size: 11, fill: "#475569", halo: true })}${body}`
    : body;
}

function isLegacyShape(
  object: ShapeObject,
): object is Extract<ShapeObject, { shape: "circle" | "ring" | "sector" | "line" }> {
  return (
    object.shape === "circle" ||
    object.shape === "ring" ||
    object.shape === "sector" ||
    object.shape === "line"
  );
}

function renderShape(object: ShapeObject, pose: Pose): string {
  const style = TONE_STYLES[object.tone ?? "danger"];
  const paint = resolveShapePaint(object, style);
  let body: string;
  if (isLegacyShape(object)) {
    body = renderShapeBody(object, pose, paint);
  } else {
    const rot = isRotatableShape(object.shape) && pose.rotation ? ` rotate(${num(pose.rotation)})` : "";
    body = `<g transform="translate(${num(pose.x)} ${num(pose.y)})${rot}">${renderExtendedShapeLocal(object, paint)}</g>`;
  }
  const label = object.label
    ? textElement(object.label, pose.x, pose.y, {
        size: 12,
        fill: paint.hasCustomStyle ? paint.baseColor : style.stroke,
        weight: 700,
        halo: true,
      })
    : "";
  return `${body}${label}`;
}

function renderShapeBody(
  object: Extract<ShapeObject, { shape: "circle" | "ring" | "sector" | "line" }>,
  pose: Pose,
  paintStyle: ShapePaint,
): string {
  const { x, y, rotation } = pose;
  const strokeOp =
    paintStyle.strokeOpacity < 1 ? ` stroke-opacity="${num(paintStyle.strokeOpacity)}"` : "";
  const paint = `fill="${paintStyle.fill}" fill-opacity="${num(paintStyle.fillOpacity)}" stroke="${paintStyle.stroke}" stroke-width="${num(paintStyle.strokeWidth)}"${strokeOp}`;
  switch (object.shape) {
    case "circle":
      return `<circle cx="${num(x)}" cy="${num(y)}" r="${num(object.radius)}" ${paint}/>`;
    case "ring": {
      const outer = object.outerRadius;
      const inner = object.innerRadius;
      return `<path d="M ${num(x - outer)} ${num(y)} a ${num(outer)} ${num(outer)} 0 1 0 ${num(outer * 2)} 0 a ${num(outer)} ${num(outer)} 0 1 0 ${num(-outer * 2)} 0 Z M ${num(x - inner)} ${num(y)} a ${num(inner)} ${num(inner)} 0 1 1 ${num(inner * 2)} 0 a ${num(inner)} ${num(inner)} 0 1 1 ${num(-inner * 2)} 0 Z" fill-rule="evenodd" ${paint}/>`;
    }
    case "sector": {
      if (object.angle >= 360) {
        return `<circle cx="${num(x)}" cy="${num(y)}" r="${num(object.radius)}" ${paint}/>`;
      }
      const start = rotation - object.angle / 2;
      const end = rotation + object.angle / 2;
      const [x1, y1] = polar(x, y, object.radius, start);
      const [x2, y2] = polar(x, y, object.radius, end);
      const largeArc = object.angle > 180 ? 1 : 0;
      return `<path d="M ${num(x)} ${num(y)} L ${num(x1)} ${num(y1)} A ${num(object.radius)} ${num(object.radius)} 0 ${largeArc} 1 ${num(x2)} ${num(y2)} Z" ${paint}/>`;
    }
    case "line": {
      const angle = (rotation * Math.PI) / 180;
      const dirX = Math.sin(angle);
      const dirY = -Math.cos(angle);
      const perpX = -dirY;
      const perpY = dirX;
      const halfLength = object.length / 2;
      const halfWidth = object.width / 2;
      const corners: Array<[number, number]> = [
        [x - dirX * halfLength - perpX * halfWidth, y - dirY * halfLength - perpY * halfWidth],
        [x + dirX * halfLength - perpX * halfWidth, y + dirY * halfLength - perpY * halfWidth],
        [x + dirX * halfLength + perpX * halfWidth, y + dirY * halfLength + perpY * halfWidth],
        [x - dirX * halfLength + perpX * halfWidth, y - dirY * halfLength + perpY * halfWidth],
      ];
      let body = `<polygon points="${corners.map(([px, py]) => `${num(px)},${num(py)}`).join(" ")}" ${paint}/>`;
      if (object.arrow) {
        const tipX = x + dirX * (halfLength + 7);
        const tipY = y + dirY * (halfLength + 7);
        const baseX = x + dirX * (halfLength - 4);
        const baseY = y + dirY * (halfLength - 4);
        const width = 6;
        body += `<polygon points="${num(tipX)},${num(tipY)} ${num(baseX + perpX * width)},${num(baseY + perpY * width)} ${num(baseX - perpX * width)},${num(baseY - perpY * width)}" fill="${paintStyle.stroke}"/>`;
      }
      return body;
    }
  }
}

/** rotation: 0 度朝正上方，顺时针为正。 */
function polar(cx: number, cy: number, radius: number, rotationDeg: number): [number, number] {
  const angle = (rotationDeg * Math.PI) / 180;
  return [cx + radius * Math.sin(angle), cy - radius * Math.cos(angle)];
}

function textElement(
  content: string,
  x: number,
  y: number,
  options: { size: number; fill: string; weight?: number; halo?: boolean },
): string {
  const halo = options.halo
    ? ` stroke="#ffffff" stroke-width="3" paint-order="stroke" stroke-linejoin="round"`
    : "";
  return `<text x="${num(x)}" y="${num(y)}" text-anchor="middle" dominant-baseline="central" font-size="${options.size}" font-weight="${options.weight ?? 500}" fill="${options.fill}"${halo}>${esc(content)}</text>`;
}

function num(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return String(rounded === 0 ? 0 : rounded);
}

function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
