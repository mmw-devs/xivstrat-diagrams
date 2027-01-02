import { allAssets } from "@mmw-devs/xivstrat-reference";
import { z } from "zod";

/** 场景格式版本。格式发生不兼容变更时提升版本号，并同步旧版本读取测试。 */
export const SCENE_VERSION = "diagram/0.2" as const;

/**
 * 素材仓库 role 类别里适合单个 actor 的内容键（含退役条目，保证旧场景仍可读取）。
 * 双职能组合记录（如 tank-dps）带两张图标，不代表一个 actor 的单一职能，不接入。
 * actor.role 直接存这里的内容键，对应的图标由宿主通过素材仓库解析。
 */
const materialRoleKeys: string[] = allAssets
  .filter((asset) => asset.kind === "role" && asset.icons.length === 1)
  .map((asset) => asset.key);

export const MATERIAL_ROLE_KEYS: readonly string[] = materialRoleKeys;

/**
 * 素材仓库 indicator 类别里的场地标点（`waymark-a`…`waymark-d`、`waymark-1`…`waymark-4`）。
 * actor.role 直接存内容键，图标由宿主按 `indicator:<内容键>` 解析。
 */
const waymarkRoleKeys: string[] = allAssets
  .filter((asset) => asset.kind === "indicator" && asset.key.startsWith("waymark-"))
  .map((asset) => asset.key);

export const WAYMARK_ROLE_KEYS: readonly string[] = waymarkRoleKeys;

/** actor.role 的完整取值：素材库角色键，加上尚未进入素材库的标点与标记。 */
export const ACTOR_ROLES: [string, ...string[]] = [
  materialRoleKeys[0] ?? "any",
  ...materialRoleKeys.slice(1),
  ...waymarkRoleKeys,
  "waymark",
  "marker",
];

export const TONES = [
  "team-a",
  "team-b",
  "danger",
  "warning",
  "info",
  "neutral",
  "boss",
] as const;
export type Tone = (typeof TONES)[number];

const identifier = z
  .string()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
    "只能包含字母、数字、下划线和连字符，且以字母或数字开头",
  );

/** 逻辑坐标点，单位与 arena 的 width / height 一致。 */
export const pointSchema = z.tuple([z.number(), z.number()]);

const objectBase = {
  id: identifier,
  label: z.string().min(1).max(16).optional(),
  tone: z.enum(TONES).optional(),
  layer: z.number().int().min(-999).max(999).optional(),
  group: z.string().min(1).max(24).optional(),
  locked: z.boolean().optional(),
};

const actorSchema = z.strictObject({
  ...objectBase,
  kind: z.literal("actor"),
  role: z.enum(ACTOR_ROLES),
  size: z.number().positive().optional(),
});

const labelSchema = z.strictObject({
  ...objectBase,
  kind: z.literal("label"),
  text: z.string().min(1).max(80),
});

const shapeBase = {
  ...objectBase,
  kind: z.literal("shape"),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "颜色需为 6 位十六进制值，如 #fc972b")
    .optional(),
  opacity: z.number().min(0).max(100).optional(),
  hollow: z.boolean().optional(),
};

/** 受控图元：几何尺寸与样式在对象定义上固定，随状态变化的只有位置、朝向与显隐。 */
export const shapeSchema = z.union([
  z.strictObject({
    ...shapeBase,
    shape: z.literal("circle"),
    radius: z.number().positive(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("ring"),
    innerRadius: z.number().positive(),
    outerRadius: z.number().positive(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("sector"),
    radius: z.number().positive(),
    angle: z.number().positive().max(360),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("line"),
    length: z.number().positive(),
    width: z.number().positive(),
    arrow: z.boolean().optional(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("rect"),
    width: z.number().positive(),
    height: z.number().positive(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("arc"),
    innerRadius: z.number().positive(),
    outerRadius: z.number().positive(),
    angle: z.number().positive().max(360),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("polygon"),
    radius: z.number().positive(),
    sides: z.number().int().min(3).max(12),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("triangle"),
    width: z.number().positive(),
    height: z.number().positive(),
    right: z.boolean().optional(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("stack"),
    radius: z.number().positive(),
    count: z.number().int().min(1).max(4).optional(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("line-stack"),
    width: z.number().positive(),
    height: z.number().positive(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("knockback"),
    radius: z.number().positive(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("line-knockback"),
    width: z.number().positive(),
    height: z.number().positive(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("line-knock-away"),
    width: z.number().positive(),
    height: z.number().positive(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("proximity"),
    radius: z.number().positive(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("tower"),
    radius: z.number().positive(),
    count: z.number().int().min(1).max(4).optional(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("eye"),
    radius: z.number().positive(),
    invert: z.boolean().optional(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("exaflare"),
    radius: z.number().positive(),
    length: z.number().int().min(1).max(12),
    spacing: z.number().min(20).max(200).optional(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("starburst"),
    radius: z.number().positive(),
    spokes: z.number().int().min(3).max(16),
    spokeWidth: z.number().positive(),
  }),
  z.strictObject({
    ...shapeBase,
    shape: z.literal("rotate"),
    radius: z.number().positive(),
    direction: z.enum(["cw", "ccw"]),
  }),
]);

export const objectSchema = z.union([actorSchema, labelSchema, shapeSchema]);

/** 对象在某个时刻的姿态。rotation 以正上方为 0，顺时针为正，单位为度。 */
export const stateSchema = z.strictObject({
  x: z.number(),
  y: z.number(),
  rotation: z.number().optional(),
  visible: z.boolean().optional(),
});

export const TRANSITION_CURVES = ["polyline", "smooth"] as const;
export type TransitionCurve = (typeof TRANSITION_CURVES)[number];

export const TRANSITION_EASINGS = ["linear", "ease-in", "ease-out", "ease-in-out"] as const;
export type TransitionEasing = (typeof TRANSITION_EASINGS)[number];

export const transitionSchema = z.strictObject({
  mode: z.enum(["hold", "cut", "linear", "via"]),
  via: z.array(pointSchema).min(1).max(16).optional(),
  curve: z.enum(TRANSITION_CURVES).optional(),
  easing: z.enum(TRANSITION_EASINGS).optional(),
  startAtMs: z.number().int().min(0).optional(),
  endAtMs: z.number().int().min(0).optional(),
});

/**
 * 关键帧。states 只写发生变化的对象，其余对象沿用上一关键帧的姿态。
 * transitions 声明在目标关键帧上，描述对象从上一关键帧到本关键帧之间的过渡。
 */
export const keyframeSchema = z.strictObject({
  id: identifier,
  atMs: z.number().int().min(0),
  states: z.record(identifier, stateSchema),
  transitions: z.record(identifier, transitionSchema).optional(),
});

/** 读者可选的攻略步骤，只指向时间轴上的一个时刻，可以与关键帧不一一对应。 */
export const stepSchema = z.strictObject({
  id: identifier,
  title: z.string().min(1).max(40),
  description: z.string().max(240).optional(),
  atMs: z.number().int().min(0),
});

export const arenaSchema = z.strictObject({
  width: z.number().positive(),
  height: z.number().positive(),
  /** 逻辑坐标原点固定在场地左上角，x 向右、y 向下。 */
  background: z
    .strictObject({ assetId: z.string().min(1).max(120) })
    .optional(),
  metersPerUnit: z.number().positive().optional(),
});

export const sceneSchema = z.strictObject({
  version: z.literal(SCENE_VERSION),
  title: z.string().min(1).max(80).optional(),
  arena: arenaSchema,
  objects: z.array(objectSchema).min(1).max(200),
  keyframes: z.array(keyframeSchema).min(1).max(500),
  steps: z.array(stepSchema).max(500).optional(),
});

export type SceneObject = z.infer<typeof objectSchema>;
export type ActorObject = Extract<SceneObject, { kind: "actor" }>;
export type LabelObject = Extract<SceneObject, { kind: "label" }>;
export type ShapeObject = Extract<SceneObject, { kind: "shape" }>;
export type SceneState = z.infer<typeof stateSchema>;
export type Transition = z.infer<typeof transitionSchema>;
export type Keyframe = z.infer<typeof keyframeSchema>;
export type Step = z.infer<typeof stepSchema>;
export type Arena = z.infer<typeof arenaSchema>;
export type Scene = z.infer<typeof sceneSchema>;
export type Point = [number, number];
