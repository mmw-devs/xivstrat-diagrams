import type { ShapeObject } from "./schema.ts";
import {
  DEFAULT_AOE_OPACITY,
  arrowTintColor,
  darkenColor,
  shadowTintColor,
  shapeStrokeWidth,
} from "./shapePresets.ts";

export interface ShapePaint {
  baseColor: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  fillOpacity: number;
  strokeOpacity: number;
  opacityPct: number;
  hollow: boolean;
  hasCustomStyle: boolean;
}

const ROTATABLE_SHAPES: ReadonlySet<ShapeObject["shape"]> = new Set([
  "sector",
  "line",
  "rect",
  "arc",
  "polygon",
  "triangle",
  "line-stack",
  "line-knockback",
  "line-knock-away",
  "exaflare",
  "starburst",
]);

export function isRotatableShape(shape: ShapeObject["shape"]): boolean {
  return ROTATABLE_SHAPES.has(shape);
}

/** 估算范围对象特征尺寸（用于自适应描边线宽）。 */
export function shapeSizeHint(object: ShapeObject): number {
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
    case "rotate":
      return object.radius * 2;
    case "ring":
    case "arc":
      return object.outerRadius * 2;
    case "line":
      return Math.min(object.length, object.width * 4);
    case "rect":
    case "triangle":
    case "line-stack":
    case "line-knockback":
    case "line-knock-away":
      return Math.min(object.width, object.height);
    case "starburst":
      return object.spokeWidth * 2;
  }
}

export function resolveShapePaint(
  object: ShapeObject,
  fallback: { fill: string; stroke: string; fillOpacity: number },
): ShapePaint {
  const hasCustomStyle =
    object.color !== undefined || object.opacity !== undefined || object.hollow !== undefined;
  if (!hasCustomStyle) {
    return {
      baseColor: fallback.fill,
      fill: fallback.fill,
      stroke: fallback.stroke,
      strokeWidth: 1.5,
      fillOpacity: fallback.fillOpacity,
      strokeOpacity: 1,
      opacityPct: Math.round(fallback.fillOpacity * 100),
      hollow: false,
      hasCustomStyle: false,
    };
  }
  const baseColor = object.color ?? fallback.fill;
  const opacityPct = clamp(object.opacity ?? DEFAULT_AOE_OPACITY, 0, 100);
  const fillOpacity = object.hollow ? 0 : round3(opacityPct / 100);
  const strokeOpacity = round3(Math.min(1, Math.max(object.hollow ? 0.65 : 0.4, opacityPct / 50)));
  return {
    baseColor,
    fill: baseColor,
    stroke: baseColor,
    strokeWidth: shapeStrokeWidth(shapeSizeHint(object)),
    fillOpacity,
    strokeOpacity,
    opacityPct,
    hollow: !!object.hollow,
    hasCustomStyle: true,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function num(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return String(rounded === 0 ? 0 : rounded);
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function polar(radius: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [radius * Math.sin(rad), -radius * Math.cos(rad)];
}

function safeGradId(objectId: string, prefix: string): string {
  const clean = objectId.replace(/[^A-Za-z0-9_-]/g, "_");
  return `xg-${prefix}-${clean || "obj"}`;
}

function paintAttrs(paint: ShapePaint): string {
  const strokeOp = paint.strokeOpacity < 1 ? ` stroke-opacity="${num(paint.strokeOpacity)}"` : "";
  return `fill="${paint.fill}" fill-opacity="${num(paint.fillOpacity)}" stroke="${paint.stroke}" stroke-width="${num(paint.strokeWidth)}"${strokeOp}`;
}

function strokeOnlyAttrs(paint: ShapePaint): string {
  const strokeOp = paint.strokeOpacity < 1 ? ` stroke-opacity="${num(paint.strokeOpacity)}"` : "";
  return `fill="none" stroke="${paint.stroke}" stroke-width="${num(paint.strokeWidth)}"${strokeOp}`;
}

/** 仿 xivplan Chevron 尖角几何：顶点在 (0,0)，向 +y 展开。 */
function chevronPoints(width: number, height: number, angleDeg = 40): string {
  const x = width / 2;
  const y = Math.sin((angleDeg * Math.PI) / 180) * x;
  const points: Array<[number, number]> = [
    [0, 0],
    [x, y],
    [x, height],
    [0, height - y],
    [-x, height],
    [-x, y],
  ];
  return points.map(([px, py]) => `${num(px)},${num(py)}`).join(" ");
}

function chevronTail(
  width: number,
  height: number,
  color: string,
  opacity: number,
  angleDeg = 40,
): string {
  const main = chevronPoints(width, height, angleDeg);
  const tail = chevronPoints(width, height * 1.25, angleDeg);
  const op = num(clamp(opacity, 0, 1));
  const tailOp = num(clamp(opacity * 0.3, 0, 1));
  return `<polygon points="${main}" fill="${color}" fill-opacity="${op}"/><polygon points="${tail}" transform="translate(0 ${num(height * 0.5)})" fill="${color}" fill-opacity="${tailOp}"/>`;
}

function stackMemberPositions(radius: number, count: number, inset = 0.5): Array<{ x: number; y: number; r: number }> {
  if (count <= 1) return [{ x: 0, y: 0, r: radius }];
  const r = count === 2 ? radius * (0.45 - inset * 0.08) : count === 3 ? radius * (0.42 - inset * 0.08) : radius * (0.37 - inset * 0.08);
  const dist = radius * (count === 2 ? 0.5 - inset * 0.1 : count === 3 ? 0.48 - inset * 0.08 : 0.46 - inset * 0.08);
  const startDeg = count === 2 ? -90 : 0;
  return Array.from({ length: count }, (_, i) => {
    const [x, y] = polar(dist, startDeg + (i * 360) / count);
    return { x, y, r: Math.max(4, r) };
  });
}

function arcPath(innerR: number, outerR: number, angleDeg: number): string {
  if (angleDeg >= 360) {
    return `M ${num(-outerR)} 0 a ${num(outerR)} ${num(outerR)} 0 1 0 ${num(outerR * 2)} 0 a ${num(outerR)} ${num(outerR)} 0 1 0 ${num(-outerR * 2)} 0 Z M ${num(-innerR)} 0 a ${num(innerR)} ${num(innerR)} 0 1 1 ${num(innerR * 2)} 0 a ${num(innerR)} ${num(innerR)} 0 1 1 ${num(-innerR * 2)} 0 Z`;
  }
  const start = -angleDeg / 2;
  const end = angleDeg / 2;
  const [ox1, oy1] = polar(outerR, start);
  const [ox2, oy2] = polar(outerR, end);
  const [ix2, iy2] = polar(innerR, end);
  const [ix1, iy1] = polar(innerR, start);
  const largeArc = angleDeg > 180 ? 1 : 0;
  return `M ${num(ox1)} ${num(oy1)} A ${num(outerR)} ${num(outerR)} 0 ${largeArc} 1 ${num(ox2)} ${num(oy2)} L ${num(ix2)} ${num(iy2)} A ${num(innerR)} ${num(innerR)} 0 ${largeArc} 0 ${num(ix1)} ${num(iy1)} Z`;
}

/** 在本地原点 (0,0) 渲染新增的 15 种扩展范围预设 SVG 片段。 */
export function renderExtendedShapeLocal(object: ShapeObject, paint: ShapePaint): string {
  const arrowColor = arrowTintColor(paint.baseColor);
  const arrowOp = clamp((paint.opacityPct * 2) / 100, 0.35, 1);

  switch (object.shape) {
    case "rect": {
      const w = object.width;
      const h = object.height;
      return `<rect x="${num(-w / 2)}" y="${num(-h / 2)}" width="${num(w)}" height="${num(h)}" ${paintAttrs(paint)}/>`;
    }

    case "arc": {
      return `<path d="${arcPath(object.innerRadius, object.outerRadius, object.angle)}" fill-rule="evenodd" ${paintAttrs(paint)}/>`;
    }

    case "polygon": {
      const pts = Array.from({ length: object.sides }, (_, i) => {
        const [px, py] = polar(object.radius, (i * 360) / object.sides);
        return `${num(px)},${num(py)}`;
      }).join(" ");
      return `<polygon points="${pts}" ${paintAttrs(paint)}/>`;
    }

    case "triangle": {
      const hw = object.width / 2;
      const hh = object.height / 2;
      const pts = object.right
        ? `${num(-hw)},${num(-hh)} ${num(hw)},${num(hh)} ${num(-hw)},${num(hh)}`
        : `0,${num(-hh)} ${num(hw)},${num(hh)} ${num(-hw)},${num(hh)}`;
      return `<polygon points="${pts}" ${paintAttrs(paint)}/>`;
    }

    case "stack": {
      const r = object.radius;
      const count = object.count ?? 1;
      const cx = r * 0.6;
      const cw = r * 0.5;
      const ch = r * 0.325;
      const chevrons = [45, 135, 225, 315]
        .map(
          (deg) =>
            `<g transform="rotate(${deg}) translate(0 ${num(cx)})">${chevronTail(cw, ch, arrowColor, arrowOp, 40)}</g>`,
        )
        .join("");
      let center = "";
      if (count <= 1) {
        center = `<g transform="rotate(180)">${chevronTail(cw * 0.6, ch * 0.6, arrowColor, arrowOp, 40)}</g>`;
      } else {
        const orbR = Math.min(r * 0.25, 40);
        const orbs = stackMemberPositions(orbR, count, 0)
          .map(
            (p) =>
              `<circle cx="${num(p.x)}" cy="${num(p.y)}" r="${num(Math.max(3, p.r * 0.62))}" fill="${paint.baseColor}" fill-opacity="0.92" stroke="#ffffff" stroke-opacity="0.7" stroke-width="1"/>`,
          )
          .join("");
        center = `<circle cx="0" cy="0" r="${num(orbR)}" fill="none" stroke="${paint.stroke}" stroke-opacity="0.45" stroke-width="${num(Math.max(1, paint.strokeWidth / 2))}"/>${orbs}`;
      }
      return `<circle cx="0" cy="0" r="${num(r)}" ${strokeOnlyAttrs(paint)} opacity="0.78"/>${center}${chevrons}`;
    }

    case "line-stack": {
      const w = object.width;
      const h = object.height;
      const step = Math.max(24, w * 0.5);
      const count = Math.max(1, Math.floor(h / step));
      const startY = -((count - 1) * step) / 2;
      const aw = Math.max(8, w * 0.28);
      const ah = aw * 0.6;
      const offsetX = w * 0.28;
      const rows = Array.from({ length: count }, (_, i) => {
        const ry = startY + i * step;
        return `<g transform="translate(${num(-offsetX)} ${num(ry)}) rotate(90)">${chevronTail(aw, ah, arrowColor, arrowOp, 40)}</g><g transform="translate(${num(offsetX)} ${num(ry)}) rotate(-90)">${chevronTail(aw, ah, arrowColor, arrowOp, 40)}</g>`;
      }).join("");
      const centerArrow = `<g transform="rotate(180) translate(0 ${num(-ah * 0.35)})">${chevronTail(w * 0.2, w * 0.13, arrowColor, Math.min(1, arrowOp + 0.12), 40)}</g>`;
      const bgOp = object.hollow ? 0 : round3(clamp(paint.opacityPct / 220, 0.06, 0.28));
      return `<rect x="${num(-w / 2)}" y="${num(-h / 2)}" width="${num(w)}" height="${num(h)}" fill="${paint.fill}" fill-opacity="${num(bgOp)}" stroke="${paint.stroke}" stroke-opacity="0.45" stroke-width="${num(Math.max(1, paint.strokeWidth * 0.7))}"/>${rows}${centerArrow}`;
    }

    case "knockback": {
      const r = object.radius;
      const bgOp = object.hollow ? 0 : round3(clamp(paint.opacityPct / 200, 0.08, 0.32));
      const cw = r * 0.22;
      const ch = r * 0.12;
      const rings = [0.28, 0.56, 0.84];
      const arrows = Array.from({ length: 16 }, (_, i) => {
        const deg = i * 22.5;
        const inner = rings
          .map(
            (s) =>
              `<g transform="translate(0 ${num(-r * s)})">${chevronTail(cw * s, ch * s, arrowColor, clamp(paint.opacityPct / 70, 0.45, 0.95), 40)}</g>`,
          )
          .join("");
        return `<g transform="rotate(${deg})">${inner}</g>`;
      }).join("");
      return `<circle cx="0" cy="0" r="${num(r)}" fill="${paint.fill}" fill-opacity="${num(bgOp)}" stroke="${object.hollow ? paint.stroke : "none"}" stroke-width="${object.hollow ? num(paint.strokeWidth) : 0}"/>${arrows}`;
    }

    case "line-knockback": {
      const w = object.width;
      const h = object.height;
      const cell = Math.max(26, Math.min(52, Math.min(w, h) / 2.2));
      const cols = Math.max(1, Math.floor(w / cell));
      const rows = Math.max(1, Math.floor(h / cell));
      const dx = w / cols;
      const dy = h / rows;
      const aw = Math.min(dx * 0.52, 26);
      const ah = aw * 0.62;
      const arrows: string[] = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const ax = -w / 2 + dx * (c + 0.5);
          const ay = -h / 2 + dy * (r + 0.5) - ah * 0.45;
          arrows.push(`<g transform="translate(${num(ax)} ${num(ay)})">${chevronTail(aw, ah, arrowColor, arrowOp, 40)}</g>`);
        }
      }
      return `<rect x="${num(-w / 2)}" y="${num(-h / 2)}" width="${num(w)}" height="${num(h)}" ${paintAttrs(paint)}/>${arrows.join("")}`;
    }

    case "line-knock-away": {
      const w = object.width;
      const h = object.height;
      const halfW = w / 2;
      const cellY = Math.max(26, Math.min(48, h / 2.2));
      const rows = Math.max(1, Math.floor(h / cellY));
      const dy = h / rows;
      const aw = Math.min(halfW * 0.48, 22);
      const ah = aw * 0.62;
      const colDist = halfW * 0.52;
      const arrows: string[] = [];
      for (let r = 0; r < rows; r++) {
        const ay = -h / 2 + dy * (r + 0.5);
        arrows.push(`<g transform="translate(${num(-colDist)} ${num(ay)}) rotate(-90)">${chevronTail(aw, ah, arrowColor, arrowOp, 40)}</g>`);
        arrows.push(`<g transform="translate(${num(colDist)} ${num(ay)}) rotate(90)">${chevronTail(aw, ah, arrowColor, arrowOp, 40)}</g>`);
      }
      const centerLine = `<line x1="0" y1="${num(-h / 2)}" x2="0" y2="${num(h / 2)}" stroke="${paint.stroke}" stroke-opacity="0.7" stroke-width="${num(Math.max(1.5, paint.strokeWidth * 0.8))}" stroke-dasharray="5 4"/>`;
      return `<rect x="${num(-halfW)}" y="${num(-h / 2)}" width="${num(w)}" height="${num(h)}" ${paintAttrs(paint)}/>${arrows.join("")}${centerLine}`;
    }

    case "proximity": {
      const r = object.radius;
      const gid = safeGradId(object.id, "prox");
      const shadowColor = shadowTintColor(paint.baseColor);
      const centerOp = object.hollow ? 0 : round3(clamp(paint.opacityPct / 100, 0.12, 0.85));
      const scale = Math.max(0.32, r / 180);
      const flareCorner = (s: number) =>
        `<path d="M4-6H6V-4H7V-7H4Z" transform="scale(${num(s)})" fill="${arrowColor}" fill-opacity="0.92"/>`;
      const corners = [0, 90, 180, 270]
        .map((deg) => `<g transform="rotate(${deg})">${flareCorner(1)}${flareCorner(2)}</g>`)
        .join("");
      const arrowPts = "0,0 12.86,15.32 7.71,21.45 0,12.45 -7.71,21.45 -12.86,15.32";
      const flareArrows = [0, 120, 240]
        .map(
          (deg) =>
            `<g transform="rotate(${deg}) translate(0 -58)"><polygon points="${arrowPts}" transform="translate(0 4)" fill="${shadowColor}" fill-opacity="0.65"/><polygon points="${arrowPts}" fill="${arrowColor}" fill-opacity="0.92"/></g>`,
        )
        .join("");
      const defs = `<defs><radialGradient id="${gid}" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="${paint.baseColor}" stop-opacity="${num(centerOp)}"/><stop offset="100%" stop-color="${paint.baseColor}" stop-opacity="${object.hollow ? 0 : 0.05}"/></radialGradient></defs>`;
      const ringStroke = object.hollow ? ` stroke="${paint.stroke}" stroke-width="${num(paint.strokeWidth)}"` : "";
      return `${defs}<circle cx="0" cy="0" r="${num(r)}" fill="url(#${gid})"${ringStroke}/><g transform="scale(${num(scale)})">${corners}${flareArrows}</g>`;
    }

    case "tower": {
      const r = object.radius;
      const count = object.count ?? 1;
      const members = stackMemberPositions(r, count, 0.25);
      const towers = members
        .map((m) => {
          const step = m.r * 0.16;
          const rings = [1, 2, 3, 4]
            .map(
              (k) =>
                `<circle cx="${num(m.x)}" cy="${num(m.y - step * k)}" r="${num(m.r)}" fill="none" stroke="${paint.stroke}" stroke-width="${num(paint.strokeWidth)}" stroke-opacity="${num(0.55 - k * 0.1)}"/>`,
            )
            .join("");
          return `<circle cx="${num(m.x)}" cy="${num(m.y)}" r="${num(m.r)}" ${paintAttrs(paint)}/>${rings}`;
        })
        .join("");
      const outer = count > 1 ? `<circle cx="0" cy="0" r="${num(r)}" ${strokeOnlyAttrs(paint)} opacity="0.65"/>` : "";
      return `${outer}${towers}`;
    }

    case "eye": {
      const scale = object.radius / 20;
      const gidEye = safeGradId(object.id, "eye");
      const gidIris = safeGradId(object.id, "iris");
      const mid = darkenColor(paint.baseColor, 0.38);
      const edge = darkenColor(paint.baseColor, 0.72);
      const stroke = shadowTintColor(paint.baseColor);
      const defs = `<defs><radialGradient id="${gidEye}" cx="50%" cy="50%" r="50%"><stop offset="14%" stop-color="${object.invert ? mid : paint.baseColor}"/><stop offset="22%" stop-color="${mid}"/><stop offset="100%" stop-color="${edge}"/></radialGradient><radialGradient id="${gidIris}" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#ffffff"/><stop offset="18%" stop-color="#ffffff"/><stop offset="32%" stop-color="${paint.baseColor}" stop-opacity="0.85"/><stop offset="100%" stop-color="${mid}" stop-opacity="0"/></radialGradient></defs>`;
      const outer = `<path d="M22 0Q13-9 0-9T-22 0Q-13 9 0 9T22 0Z" fill="${paint.hollow ? "none" : arrowColor}" stroke="${stroke}" stroke-width="2.6" stroke-linejoin="round"/>`;
      const inner = object.hollow
        ? ""
        : `<path d="M20 0Q10-9 0-9T-20 0Q-10 9 0 9T20 0Z" fill="url(#${gidEye})"/><line x1="-18" y1="0" x2="18" y2="0" stroke="${arrowColor}" stroke-width="0.4" opacity="0.7"/>`;
      const core = object.invert
        ? `<text x="0" y="1" text-anchor="middle" dominant-baseline="central" font-size="18" font-weight="800" fill="#ffffff" stroke="#e868e6" stroke-width="2.2" paint-order="stroke">?</text>`
        : `<circle cx="0" cy="0" r="9.5" fill="url(#${gidIris})"/>`;
      const gOp = paint.hasCustomStyle ? ` opacity="${num(clamp(paint.opacityPct / 100, 0.2, 1))}"` : "";
      return `${defs}<g transform="scale(${num(scale)})"${gOp}>${outer}${inner}${core}</g>`;
    }

    case "exaflare": {
      const r = object.radius;
      const len = object.length;
      const spacing = object.spacing ?? 50;
      const dash = Math.max(4, round3((2 * Math.PI * r) / 32));
      const trail = Array.from({ length: Math.max(0, len - 1) }, (_, idx) => {
        const i = idx + 1;
        const ty = -((r * 2 * spacing) / 100) * i;
        return `<circle cx="0" cy="${num(ty)}" r="${num(r)}" ${strokeOnlyAttrs(paint)} stroke-dasharray="${num(dash)} ${num(dash)}" opacity="0.52"/>`;
      }).join("");
      const aw = r * 0.78;
      const ah = r * 0.48;
      const head = `<circle cx="0" cy="0" r="${num(r)}" ${paintAttrs(paint)}/><g transform="translate(0 ${num(-ah * 0.9)})">${chevronTail(aw, ah, arrowColor, Math.min(1, arrowOp + 0.1), 40)}</g>`;
      return `${trail}${head}`;
    }

    case "starburst": {
      const r = object.radius;
      const spokes = object.spokes;
      const sw = object.spokeWidth;
      const bars =
        spokes % 2 === 0
          ? Array.from({ length: spokes / 2 }, (_, i) => {
              const deg = (i * 180) / (spokes / 2);
              return `<rect x="${num(-sw / 2)}" y="${num(-r)}" width="${num(sw)}" height="${num(r * 2)}" transform="rotate(${num(deg)})" ${paintAttrs(paint)}/>`;
            }).join("")
          : Array.from({ length: spokes }, (_, i) => {
              const deg = (i * 360) / spokes;
              return `<rect x="${num(-sw / 2)}" y="${num(-r)}" width="${num(sw)}" height="${num(r)}" transform="rotate(${num(deg)})" ${paintAttrs(paint)}/>`;
            }).join("");
      return bars;
    }

    case "rotate": {
      const r = object.radius;
      const isCw = object.direction === "cw";
      const s = r / 24;
      const stroke = shadowTintColor(paint.baseColor);
      const arrowPath = "M0-4-7 3-6 4-3 4 0 1 3 4 6 4 7 3Z";
      const arrows = [45, 90, 135, 225, 270, 315]
        .map(
          (deg) =>
            `<path d="${arrowPath}" transform="rotate(${deg}) translate(24 0) scale(${num(s)} ${num(s * (isCw ? -1 : 1))})" fill="${arrowColor}" stroke="${stroke}" stroke-width="${num(Math.max(1.2, r / 15))}" stroke-linejoin="round" paint-order="stroke"/>`,
        )
        .join("");
      return `<circle cx="0" cy="0" r="${num(r)}" ${paintAttrs(paint)}/>${arrows}`;
    }

    default:
      return "";
  }
}
