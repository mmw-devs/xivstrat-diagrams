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
  TransitionCurve,
  TransitionEasing,
} from "./schema.ts";
export {
  applyEasing,
  buildRoutePolyline,
  sampleTransitionPolyline,
  travelPolyline,
  travelRoute,
} from "./path.ts";
export {
  findActiveStepIndex,
  getSceneDuration,
  resolveKeyframePoses,
  sampleObjectTrajectory,
  sampleScene,
  type Pose,
  type SampledFrame,
  type TrajectoryPoint,
  type TrajectorySegment,
} from "./sample.ts";
export {
  TONE_STYLES,
  effectiveLayer,
  renderFrameSvg,
  renderObjectLocalSvg,
  renderSceneSvg,
  type ObjectLocalSvg,
  type RenderOptions,
  type RenderResult,
} from "./svg.ts";
