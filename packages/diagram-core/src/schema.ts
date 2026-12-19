import { z } from "zod";

/** 场景格式版本。格式发生不兼容变更时提升版本号，并同步旧版本读取测试。 */
export const SCENE_VERSION = "diagram/0.1" as const;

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
};

const actorSchema = z.strictObject({
  ...objectBase,
  kind: z.literal("actor"),
  role: z.enum(["player", "boss", "waymark", "marker"]),
  size: z.number().positive().optional(),
});

const labelSchema = z.strictObject({
  ...objectBase,
  kind: z.literal("label"),
  text: z.string().min(1).max(80),
});

const shapeBase = { ...objectBase, kind: z.literal("shape") };

/** 受控图元：几何尺寸在对象定义上固定，随状态变化的只有位置、朝向与显隐。 */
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
]);

export const objectSchema = z.union([actorSchema, labelSchema, shapeSchema]);

/** 对象在某个时刻的姿态。rotation 以正上方为 0，顺时针为正，单位为度。 */
export const stateSchema = z.strictObject({
  x: z.number(),
  y: z.number(),
  rotation: z.number().optional(),
  visible: z.boolean().optional(),
});

export const transitionSchema = z.strictObject({
  mode: z.enum(["hold", "cut", "linear", "via"]),
  via: z.array(pointSchema).min(1).max(16).optional(),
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
