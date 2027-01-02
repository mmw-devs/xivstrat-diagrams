<script setup lang="ts">
import { computed } from "vue";
import {
  DEFAULT_AOE_COLOR,
  renderObjectLocalSvg,
  type ShapeObject,
} from "@xivstrat/diagram-core";

const props = withDefaults(
  defineProps<{
    presetKey?: string;
    object?: ShapeObject;
    color?: string;
    size?: number;
  }>(),
  {
    size: 24,
  },
);

let iconCounter = 0;
const instanceKey = `ico${++iconCounter}`;

/** 为素材栏/搜索框/对象栏生成适配 -50..50 缩略图视口的归一化范围对象。 */
function buildNormalizedPreset(key: string, id: string, overrideColor?: string): ShapeObject | null {
  const c = overrideColor ?? DEFAULT_AOE_COLOR;
  const base = { id, kind: "shape" as const, opacity: 42 };
  switch (key) {
    case "circle":
      return { ...base, shape: "circle", radius: 34, color: c };
    case "ring":
      return { ...base, shape: "ring", innerRadius: 18, outerRadius: 36, color: c };
    case "sector":
      return { ...base, shape: "sector", radius: 42, angle: 90, color: c };
    case "arc":
      return { ...base, shape: "arc", innerRadius: 18, outerRadius: 42, angle: 110, color: c };
    case "rect":
      return { ...base, shape: "rect", width: 66, height: 48, color: c };
    case "line":
      return { ...base, shape: "line", length: 72, width: 12, arrow: true, color: overrideColor ?? "#0066ff", opacity: 60 };
    case "triangle":
      return { ...base, shape: "triangle", width: 68, height: 58, color: c };
    case "right-triangle":
      return { ...base, shape: "triangle", width: 62, height: 62, right: true, color: c };
    case "polygon":
      return { ...base, shape: "polygon", radius: 38, sides: 6, color: c };
    case "stack":
      return { ...base, shape: "stack", radius: 38, color: c, opacity: 48 };
    case "line-stack":
      return { ...base, shape: "line-stack", width: 52, height: 74, color: c, opacity: 48 };
    case "knockback":
      return { ...base, shape: "knockback", radius: 40, color: c, opacity: 46 };
    case "line-knockback":
      return { ...base, shape: "line-knockback", width: 66, height: 66, color: c, opacity: 44 };
    case "line-knock-away":
      return { ...base, shape: "line-knock-away", width: 70, height: 60, color: c, opacity: 44 };
    case "proximity":
      return { ...base, shape: "proximity", radius: 42, color: overrideColor ?? "#bae3ff", opacity: 75 };
    case "tower":
      return { ...base, shape: "tower", radius: 30, count: 1, color: overrideColor ?? "#bae3ff", opacity: 50 };
    case "eye":
      return { ...base, shape: "eye", radius: 38, color: overrideColor ?? "#ff0000", opacity: 95 };
    case "exaflare":
      return { ...base, shape: "exaflare", radius: 22, length: 3, spacing: 55, color: c, opacity: 50 };
    case "starburst":
      return { ...base, shape: "starburst", radius: 40, spokes: 8, spokeWidth: 12, color: c };
    case "rotate-cw":
      return { ...base, shape: "rotate", radius: 32, direction: "cw", color: c, opacity: 55 };
    case "rotate-ccw":
      return { ...base, shape: "rotate", radius: 32, direction: "ccw", color: overrideColor ?? "#0066ff", opacity: 55 };
    default:
      return null;
  }
}

function normalizeObjectForThumb(object: ShapeObject, id: string): ShapeObject {
  const style = {
    ...(object.tone ? { tone: object.tone } : {}),
    ...(object.color ? { color: object.color } : {}),
    ...(object.opacity !== undefined ? { opacity: object.opacity } : {}),
    ...(object.hollow !== undefined ? { hollow: object.hollow } : {}),
  };
  const key =
    object.shape === "triangle" && object.right
      ? "right-triangle"
      : object.shape === "rotate"
        ? object.direction === "ccw"
          ? "rotate-ccw"
          : "rotate-cw"
        : object.shape;
  const preset = buildNormalizedPreset(key, id, object.color);
  if (!preset) return { ...object, id };
  return {
    ...preset,
    ...style,
    ...(object.shape === "polygon" ? { sides: object.sides } : {}),
    ...(object.shape === "stack" && object.count ? { count: object.count } : {}),
    ...(object.shape === "tower" && object.count ? { count: object.count } : {}),
    ...(object.shape === "eye" && object.invert ? { invert: true } : {}),
    ...(object.shape === "line" && object.arrow === false ? { arrow: false } : {}),
    ...(object.shape === "starburst" ? { spokes: object.spokes } : {}),
    // 无自定义 color 时保留原有 tone 配色，与画布保持一致。
    ...(object.color === undefined && object.opacity === undefined && object.hollow === undefined
      ? { opacity: undefined }
      : {}),
  } as ShapeObject;
}

const staticThumbCache = new Map<string, string>();

const viewBox = computed(() => {
  const key = props.object?.shape ?? props.presetKey;
  if (key === "exaflare") return "-44 -70 88 96";
  return "-48 -48 96 96";
});

const innerSvg = computed(() => {
  if (props.object) {
    const normalized = normalizeObjectForThumb(props.object, instanceKey);
    const local = renderObjectLocalSvg(normalized);
    if (normalized.shape === "line") {
      return `<g transform="rotate(45)">${local.rotatableSvg}${local.uprightSvg}</g>`;
    }
    return `${local.rotatableSvg}${local.uprightSvg}`;
  }
  const key = props.presetKey;
  if (!key) return "";
  const isGrad = key === "proximity" || key === "eye";
  if (!isGrad && !props.color) {
    const cached = staticThumbCache.get(key);
    if (cached !== undefined) return cached;
  }
  const preset = buildNormalizedPreset(key, isGrad ? `${key}_${instanceKey}` : `p_${key}`, props.color);
  if (!preset) return "";
  const local = renderObjectLocalSvg(preset);
  const svg =
    key === "line"
      ? `<g transform="rotate(45)">${local.rotatableSvg}${local.uprightSvg}</g>`
      : `${local.rotatableSvg}${local.uprightSvg}`;
  if (!isGrad && !props.color) {
    staticThumbCache.set(key, svg);
  }
  return svg;
});
</script>

<template>
  <svg
    class="shape-preset-icon"
    :width="size"
    :height="size"
    :viewBox="viewBox"
    aria-hidden="true"
    v-html="innerSvg"
  ></svg>
</template>

<style scoped>
.shape-preset-icon {
  display: block;
  flex-shrink: 0;
  overflow: visible;
}
</style>
