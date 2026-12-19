import {
  resolveKeyframePoses,
  validateScene,
  type Issue,
  type Keyframe,
  type Scene,
  type SceneObject,
  type SceneState,
  type Step,
  type Transition,
} from "@xivstrat/diagram-core";

export type ScenePlan =
  | { ok: true; scene: Scene }
  | { ok: false; issues: Issue[] };

export type AddKeyframePlan =
  | { ok: true; scene: Scene; keyframe: Keyframe }
  | { ok: false; issues: Issue[] };

export interface AddKeyframePlanOptions {
  id: string;
  atMs?: number;
  states?: Record<string, SceneState>;
  transitions?: Record<string, Transition>;
}

function fail(message: string, code = "invalid_edit"): { ok: false; issues: Issue[] } {
  return { ok: false, issues: [{ severity: "error", code, message }] };
}

/** 删除非首帧关键帧后的候选场景；校验通过才算可提交。 */
export function planRemoveKeyframe(scene: Scene, keyframeId: string): ScenePlan {
  const index = scene.keyframes.findIndex((keyframe) => keyframe.id === keyframeId);
  if (index < 0) return fail("关键帧不存在", "not_found");
  if (index === 0) return fail("不能删除首帧");
  if (scene.keyframes.length <= 1) return fail("场景至少需要一个关键帧");
  const candidate = structuredClone(scene);
  candidate.keyframes.splice(index, 1);
  const validation = validateScene(candidate);
  return validation.ok ? { ok: true, scene: validation.scene } : { ok: false, issues: validation.issues };
}

/** 修改非首帧关键帧时间后的候选场景；会检查时间是否严格递增。 */
export function planKeyframeTime(scene: Scene, keyframeId: string, atMs: number): ScenePlan {
  const index = scene.keyframes.findIndex((keyframe) => keyframe.id === keyframeId);
  if (index < 0) return fail("关键帧不存在", "not_found");
  if (index === 0) return fail("首帧固定为 0，不能修改时间");
  if (!Number.isFinite(atMs) || atMs < 0) return fail("关键帧时间必须是不小于 0 的数字");
  const candidate = structuredClone(scene);
  candidate.keyframes[index]!.atMs = Math.round(atMs);
  const validation = validateScene(candidate);
  return validation.ok ? { ok: true, scene: validation.scene } : { ok: false, issues: validation.issues };
}

/**
 * 新增关键帧后的候选场景：缺省接在最后一帧后 1 秒，姿态取最后一帧的继承结果，
 * 所有对象默认 linear 过渡，方便直接拖动形成运动。
 */
export function planAddKeyframe(scene: Scene, options: AddKeyframePlanOptions): AddKeyframePlan {
  const last = scene.keyframes[scene.keyframes.length - 1];
  if (!last) return fail("场景还没有关键帧");
  const atMs = options.atMs ?? last.atMs + 1000;
  const lastPoses = resolveKeyframePoses(scene)[scene.keyframes.length - 1] ?? {};
  const states: Record<string, SceneState> = options.states
    ? structuredClone(options.states)
    : Object.fromEntries(
        scene.objects.map((object) => {
          const pose = lastPoses[object.id] ?? { x: 0, y: 0, rotation: 0, visible: true };
          return [object.id, { ...pose }];
        }),
      );
  const transitions: Record<string, Transition> = options.transitions
    ? structuredClone(options.transitions)
    : Object.fromEntries(Object.keys(states).map((id) => [id, { mode: "linear" as const }]));
  const keyframe: Keyframe = { id: options.id, atMs: Math.round(atMs), states, transitions };
  const candidate = structuredClone(scene);
  candidate.keyframes.push(keyframe);
  candidate.keyframes.sort((a, b) => a.atMs - b.atMs);
  const validation = validateScene(candidate);
  return validation.ok
    ? { ok: true, scene: validation.scene, keyframe }
    : { ok: false, issues: validation.issues };
}


export interface AddObjectPlanOptions {
  keyframeId?: string;
}

/** 新增对象后的候选场景：若不在首帧出现，首帧隐藏、目标帧显示。 */
export function planAddObject(
  scene: Scene,
  object: SceneObject,
  pose: SceneState,
  options: AddObjectPlanOptions = {},
): ScenePlan {
  if (scene.objects.some((item) => item.id === object.id)) {
    return fail(`对象 ${object.id} 已存在`, "duplicate_id");
  }
  const candidate = structuredClone(scene);
  const keyframeIds = [...candidate.keyframes]
    .sort((a, b) => a.atMs - b.atMs)
    .map((item) => item.id);
  if (keyframeIds.length === 0) return fail("场景还没有关键帧");
  const firstId = keyframeIds[0]!;
  const targetId =
    options.keyframeId && keyframeIds.includes(options.keyframeId) ? options.keyframeId : firstId;
  const first = candidate.keyframes.find((item) => item.id === firstId)!;
  const target = candidate.keyframes.find((item) => item.id === targetId)!;
  candidate.objects.push(structuredClone(object));
  if (targetId === firstId) {
    target.states[object.id] = { ...pose, visible: pose.visible ?? true };
  } else {
    first.states[object.id] = { ...pose, visible: false };
    target.states[object.id] = { ...pose, visible: pose.visible ?? true };
  }
  const validation = validateScene(candidate);
  return validation.ok ? { ok: true, scene: validation.scene } : { ok: false, issues: validation.issues };
}

/** 删除对象后的候选场景：同步清理所有关键帧里的状态和过渡。 */
export function planRemoveObject(scene: Scene, objectId: string): ScenePlan {
  if (!scene.objects.some((item) => item.id === objectId)) {
    return fail("对象不存在", "not_found");
  }
  if (scene.objects.length <= 1) return fail("至少需要保留一个对象");
  const candidate = structuredClone(scene);
  candidate.objects = candidate.objects.filter((item) => item.id !== objectId);
  for (const keyframe of candidate.keyframes) {
    delete keyframe.states[objectId];
    if (keyframe.transitions) delete keyframe.transitions[objectId];
  }
  const validation = validateScene(candidate);
  return validation.ok ? { ok: true, scene: validation.scene } : { ok: false, issues: validation.issues };
}

/** 新增步骤后的候选场景。 */
export function planAddStep(scene: Scene, step: Step): ScenePlan {
  if (scene.steps?.some((item) => item.id === step.id)) {
    return fail(`步骤 ${step.id} 已存在`, "duplicate_id");
  }
  const candidate = structuredClone(scene);
  candidate.steps = [...(candidate.steps ?? []), structuredClone(step)];
  const validation = validateScene(candidate);
  return validation.ok ? { ok: true, scene: validation.scene } : { ok: false, issues: validation.issues };
}

/** 修改步骤后的候选场景。 */
export function planUpdateStep(
  scene: Scene,
  stepId: string,
  patch: Partial<Omit<Step, "id">>,
): ScenePlan {
  const candidate = structuredClone(scene);
  const step = candidate.steps?.find((item) => item.id === stepId);
  if (!step) return fail("步骤不存在", "not_found");
  for (const [key, value] of Object.entries(patch)) {
    if (key === "id") continue;
    if (value === undefined) delete (step as unknown as Record<string, unknown>)[key];
    else (step as unknown as Record<string, unknown>)[key] = value;
  }
  const validation = validateScene(candidate);
  return validation.ok ? { ok: true, scene: validation.scene } : { ok: false, issues: validation.issues };
}

/** 删除步骤后的候选场景。 */
export function planRemoveStep(scene: Scene, stepId: string): ScenePlan {
  if (!scene.steps?.some((item) => item.id === stepId)) {
    return fail("步骤不存在", "not_found");
  }
  const candidate = structuredClone(scene);
  candidate.steps = (candidate.steps ?? []).filter((item) => item.id !== stepId);
  const validation = validateScene(candidate);
  return validation.ok ? { ok: true, scene: validation.scene } : { ok: false, issues: validation.issues };
}

/** 重排步骤：步骤内容随新顺序移动，原有一组时间槽按升序重新分配，保证场景仍按时间递增。 */
export function planReorderSteps(scene: Scene, stepIds: string[]): ScenePlan {
  const existing = scene.steps ?? [];
  if (stepIds.length !== existing.length) return fail("步骤数量不一致", "invalid_order");
  const existingIds = new Set(existing.map((step) => step.id));
  if (new Set(stepIds).size !== stepIds.length || stepIds.some((id) => !existingIds.has(id))) {
    return fail("步骤列表不完整或包含未知步骤", "invalid_order");
  }
  const times = existing.map((step) => step.atMs).sort((a, b) => a - b);
  const byId = new Map(existing.map((step) => [step.id, step]));
  const candidate = structuredClone(scene);
  candidate.steps = stepIds.map((id, index) => ({ ...structuredClone(byId.get(id)!), atMs: times[index]! }));
  const validation = validateScene(candidate);
  return validation.ok ? { ok: true, scene: validation.scene } : { ok: false, issues: validation.issues };
}
