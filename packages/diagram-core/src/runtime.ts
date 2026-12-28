/**
 * 纯运行时入口：仅包含时间采样与 SVG 字符串渲染，不包含 Zod Schema、
 * 语义校验或参考素材注册表，便于站点客户端按需打包以控制 JS 体积。
 */
export type {
  ActorObject,
  Arena,
  Keyframe,
  LabelObject,
  Point,
  Scene,
  SceneObject,
  SceneState,
  ShapeObject,
  Step,
  Tone,
  Transition,
} from "./schema.ts";
export {
  findActiveStepIndex,
  getSceneDuration,
  resolveKeyframePoses,
  sampleScene,
  type Pose,
  type SampledFrame,
} from "./sample.ts";
export {
  TONE_STYLES,
  renderFrameSvg,
  renderSceneSvg,
  type RenderOptions,
  type RenderResult,
} from "./svg.ts";
