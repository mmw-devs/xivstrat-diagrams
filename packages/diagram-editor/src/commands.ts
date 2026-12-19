import * as Y from "yjs";
import type {
  Arena,
  Keyframe,
  SceneObject,
  SceneState,
  Step,
  Transition,
} from "@xivstrat/diagram-core";
import { sceneTypes, type SceneTypes, type YMap } from "./document.ts";

export interface CommandOptions {
  /** 撤销管理器按来源区分「自己的修改」和别人的修改。 */
  origin?: unknown;
}

function transact(doc: Y.Doc, options: CommandOptions, fn: () => void): void {
  doc.transact(fn, options.origin ?? null);
}

function setDefined(map: YMap, source: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    map.set(key, Array.isArray(value) ? [...value] : value);
  }
}

function replaceFields(map: YMap, source: Record<string, unknown>): void {
  for (const key of Array.from(map.keys())) {
    if (!(key in source) || source[key] === undefined) map.delete(key);
  }
  setDefined(map, source);
}

function sortedKeyframeIds(t: SceneTypes): string[] {
  const entries: Array<{ id: string; atMs: number }> = [];
  t.keyframes.forEach((map, mapId) => {
    if (!(map instanceof Y.Map)) return;
    entries.push({ id: mapId as string, atMs: Number(map.get("atMs") ?? 0) });
  });
  entries.sort((a, b) => a.atMs - b.atMs);
  return entries.map((entry) => entry.id);
}

function writeState(map: YMap, state: SceneState): void {
  replaceFields(map, state as unknown as Record<string, unknown>);
}

function writeTransition(map: YMap, transition: Transition): void {
  replaceFields(map, transition as unknown as Record<string, unknown>);
}

export function setSceneTitle(doc: Y.Doc, title: string, options: CommandOptions = {}): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  const trimmed = title.trim();
  transact(doc, options, () => {
    if (trimmed.length === 0) t.root.delete("title");
    else t.root.set("title", trimmed);
  });
  return true;
}

export function updateArena(
  doc: Y.Doc,
  patch: Partial<Pick<Arena, "width" | "height" | "metersPerUnit">> & {
    backgroundAssetId?: string | null;
  },
  options: CommandOptions = {},
): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  transact(doc, options, () => {
    for (const key of ["width", "height", "metersPerUnit"] as const) {
      const value = patch[key];
      if (value !== undefined) t.arena.set(key, value);
    }
    if (patch.backgroundAssetId === null) t.arena.delete("backgroundAssetId");
    else if (patch.backgroundAssetId !== undefined) {
      t.arena.set("backgroundAssetId", patch.backgroundAssetId);
    }
  });
  return true;
}

export interface AddObjectOptions extends CommandOptions {
  /** 对象从哪个关键帧开始显示；缺省为最早的关键帧。 */
  keyframeId?: string;
}

export function addObject(
  doc: Y.Doc,
  object: SceneObject,
  pose: SceneState,
  options: AddObjectOptions = {},
): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  if (t.objects.has(object.id)) return false;

  const keyframeIds = sortedKeyframeIds(t);
  if (keyframeIds.length === 0) return false;
  const firstId = keyframeIds[0]!;
  const targetId =
    options.keyframeId && t.keyframes.has(options.keyframeId) ? options.keyframeId : firstId;
  const firstMap = t.keyframes.get(firstId);
  const targetMap = t.keyframes.get(targetId);
  if (!(firstMap instanceof Y.Map) || !(targetMap instanceof Y.Map)) return false;

  transact(doc, options, () => {
    const objectMap = new Y.Map<any>();
    setDefined(objectMap, object as unknown as Record<string, unknown>);
    t.objects.set(object.id, objectMap);
    t.objectOrder.push([object.id]);

    if (targetId === firstId) {
      const states = firstMap.get("states");
      if (states instanceof Y.Map) {
        const stateMap = new Y.Map<any>();
        setDefined(stateMap, pose as unknown as Record<string, unknown>);
        states.set(object.id, stateMap);
      }
      return;
    }

    const firstStates = firstMap.get("states");
    if (firstStates instanceof Y.Map) {
      const hidden = new Y.Map<any>();
      hidden.set("x", pose.x);
      hidden.set("y", pose.y);
      if (pose.rotation !== undefined) hidden.set("rotation", pose.rotation);
      hidden.set("visible", false);
      firstStates.set(object.id, hidden);
    }
    const states = targetMap.get("states");
    if (states instanceof Y.Map) {
      const stateMap = new Y.Map<any>();
      setDefined(stateMap, {
        ...pose,
        visible: pose.visible ?? true,
      });
      states.set(object.id, stateMap);
    }
  });
  return true;
}

export function updateObject(
  doc: Y.Doc,
  objectId: string,
  patch: Record<string, unknown>,
  options: CommandOptions = {},
): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  const objectMap = t.objects.get(objectId);
  if (!(objectMap instanceof Y.Map)) return false;
  transact(doc, options, () => {
    for (const [key, value] of Object.entries(patch)) {
      if (key === "id" || key === "kind") continue;
      if (value === undefined) objectMap.delete(key);
      else objectMap.set(key, Array.isArray(value) ? [...value] : value);
    }
  });
  return true;
}

export function removeObject(doc: Y.Doc, objectId: string, options: CommandOptions = {}): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  if (!t.objects.has(objectId)) return false;
  if (t.objects.size <= 1) return false;

  transact(doc, options, () => {
    t.objects.delete(objectId);
    const order = t.objectOrder.toArray();
    for (let index = order.length - 1; index >= 0; index -= 1) {
      if (order[index] === objectId) t.objectOrder.delete(index, 1);
    }
    t.keyframes.forEach((keyframeMap) => {
      if (!(keyframeMap instanceof Y.Map)) return;
      const states = keyframeMap.get("states");
      if (states instanceof Y.Map) states.delete(objectId);
      const transitions = keyframeMap.get("transitions");
      if (transitions instanceof Y.Map) transitions.delete(objectId);
    });
  });
  return true;
}

const DEFAULT_POSE = { x: 0, y: 0, rotation: 0, visible: true };

function readNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function readVisible(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** 读取对象在指定关键帧上的完整继承姿态（含本帧已写的部分字段）。 */
function inheritedPose(t: SceneTypes, keyframeId: string, objectId: string): SceneState {
  let pose: SceneState = { ...DEFAULT_POSE };
  for (const id of sortedKeyframeIds(t)) {
    const keyframeMap = t.keyframes.get(id);
    if (keyframeMap instanceof Y.Map) {
      const states = keyframeMap.get("states");
      const stateMap = states instanceof Y.Map ? states.get(objectId) : null;
      if (stateMap instanceof Y.Map) {
        pose = {
          x: readNumber(stateMap.get("x"), pose.x ?? 0),
          y: readNumber(stateMap.get("y"), pose.y ?? 0),
          rotation: readNumber(stateMap.get("rotation"), pose.rotation ?? 0),
          visible: readVisible(stateMap.get("visible"), pose.visible ?? true),
        };
      }
    }
    if (id === keyframeId) break;
  }
  return pose;
}

export function setObjectState(
  doc: Y.Doc,
  keyframeId: string,
  objectId: string,
  patch: Partial<SceneState>,
  options: CommandOptions = {},
): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  if (!t.objects.has(objectId)) return false;
  const keyframeMap = t.keyframes.get(keyframeId);
  if (!(keyframeMap instanceof Y.Map)) return false;
  const states = keyframeMap.get("states");
  if (!(states instanceof Y.Map)) return false;

  const base = inheritedPose(t, keyframeId, objectId);
  const merged: SceneState = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) (merged as unknown as Record<string, unknown>)[key] = value;
  }

  transact(doc, options, () => {
    let stateMap = states.get(objectId);
    const exists = stateMap instanceof Y.Map;
    if (!exists) {
      stateMap = new Y.Map<any>();
      states.set(objectId, stateMap);
    }
    const map = stateMap as YMap;
    // 只写本次修改的字段，尽量让并发编辑不同字段能按字段合并。
    // 新建状态表时必须带齐校验要求的 x/y（取继承后的值）。
    if (!exists || !map.has("x")) map.set("x", merged.x ?? base.x ?? 0);
    if (!exists || !map.has("y")) map.set("y", merged.y ?? base.y ?? 0);
    for (const [key, value] of Object.entries(patch)) {
      if (key === "x" || key === "y") {
        if (value !== undefined && typeof value === "number") map.set(key, value);
      } else if (value === undefined) {
        map.delete(key);
      } else {
        map.set(key, value);
      }
    }
  });
  return true;
}

export function setTransition(
  doc: Y.Doc,
  keyframeId: string,
  objectId: string,
  transition: Transition | null,
  options: CommandOptions = {},
): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  if (!t.objects.has(objectId)) return false;
  const keyframeMap = t.keyframes.get(keyframeId);
  if (!(keyframeMap instanceof Y.Map)) return false;
  if (transition === null && !(keyframeMap.get("transitions") instanceof Y.Map)) return true;
  transact(doc, options, () => {
    let transitions = keyframeMap.get("transitions");
    if (!(transitions instanceof Y.Map)) {
      transitions = new Y.Map<any>();
      keyframeMap.set("transitions", transitions);
    }
    if (transition === null) {
      (transitions as YMap).delete(objectId);
      return;
    }
    let transitionMap = (transitions as YMap).get(objectId);
    if (!(transitionMap instanceof Y.Map)) {
      transitionMap = new Y.Map<any>();
      (transitions as YMap).set(objectId, transitionMap);
    }
    writeTransition(transitionMap as YMap, transition);
  });
  return true;
}

function buildKeyframeMap(keyframe: Keyframe): YMap {
  const map = new Y.Map<any>();
  map.set("id", keyframe.id);
  map.set("atMs", keyframe.atMs);
  const states = new Y.Map<any>();
  for (const [objectId, state] of Object.entries(keyframe.states)) {
    const stateMap = new Y.Map<any>();
    setDefined(stateMap, state as unknown as Record<string, unknown>);
    states.set(objectId, stateMap);
  }
  map.set("states", states);
  const transitions = new Y.Map<any>();
  for (const [objectId, transition] of Object.entries(keyframe.transitions ?? {})) {
    const transitionMap = new Y.Map<any>();
    setDefined(transitionMap, transition as unknown as Record<string, unknown>);
    transitions.set(objectId, transitionMap);
  }
  map.set("transitions", transitions);
  return map;
}

export function addKeyframe(doc: Y.Doc, keyframe: Keyframe, options: CommandOptions = {}): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  if (t.keyframes.has(keyframe.id)) return false;
  transact(doc, options, () => {
    t.keyframes.set(keyframe.id, buildKeyframeMap(keyframe));
  });
  return true;
}

export function updateKeyframeTime(
  doc: Y.Doc,
  keyframeId: string,
  atMs: number,
  options: CommandOptions = {},
): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  const keyframeMap = t.keyframes.get(keyframeId);
  if (!(keyframeMap instanceof Y.Map)) return false;
  if (!Number.isFinite(atMs) || atMs < 0) return false;
  transact(doc, options, () => {
    keyframeMap.set("atMs", Math.round(atMs));
  });
  return true;
}

export function removeKeyframe(doc: Y.Doc, keyframeId: string, options: CommandOptions = {}): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  if (!t.keyframes.has(keyframeId)) return false;
  const order = sortedKeyframeIds(t);
  if (order.length <= 1) return false;
  if (order[0] === keyframeId) return false;
  transact(doc, options, () => {
    t.keyframes.delete(keyframeId);
  });
  return true;
}

export function addStep(doc: Y.Doc, step: Step, options: CommandOptions = {}): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  if (t.steps.has(step.id)) return false;
  transact(doc, options, () => {
    const map = new Y.Map<any>();
    setDefined(map, step as unknown as Record<string, unknown>);
    t.steps.set(step.id, map);
    t.stepOrder.push([step.id]);
  });
  return true;
}

export function updateStep(
  doc: Y.Doc,
  stepId: string,
  patch: Partial<Omit<Step, "id">>,
  options: CommandOptions = {},
): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  const stepMap = t.steps.get(stepId);
  if (!(stepMap instanceof Y.Map)) return false;
  transact(doc, options, () => {
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) stepMap.delete(key);
      else stepMap.set(key, value);
    }
  });
  return true;
}

export function removeStep(doc: Y.Doc, stepId: string, options: CommandOptions = {}): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  if (!t.steps.has(stepId)) return false;
  transact(doc, options, () => {
    t.steps.delete(stepId);
    const order = t.stepOrder.toArray();
    for (let index = order.length - 1; index >= 0; index -= 1) {
      if (order[index] === stepId) t.stepOrder.delete(index, 1);
    }
  });
  return true;
}

export function deleteStateField(
  doc: Y.Doc,
  keyframeId: string,
  objectId: string,
  field: keyof SceneState,
  options: CommandOptions = {},
): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  const keyframeMap = t.keyframes.get(keyframeId);
  if (!(keyframeMap instanceof Y.Map)) return false;
  const states = keyframeMap.get("states");
  if (!(states instanceof Y.Map)) return false;
  const stateMap = states.get(objectId);
  if (!(stateMap instanceof Y.Map)) return false;
  transact(doc, options, () => {
    (stateMap as YMap).delete(field);
  });
  return true;
}

/** 按给定顺序重排步骤，并把原有升序时间槽重新分配给新顺序。 */
export function reorderSteps(doc: Y.Doc, stepIds: string[], options: CommandOptions = {}): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  if (new Set(stepIds).size !== stepIds.length) return false;
  if (stepIds.some((id) => !t.steps.has(id))) return false;
  if (t.steps.size !== stepIds.length) return false;
  const times: number[] = [];
  t.steps.forEach((stepMap) => {
    if (stepMap instanceof Y.Map) times.push(Number(stepMap.get("atMs")));
  });
  if (times.length !== stepIds.length || times.some((value) => !Number.isFinite(value))) return false;
  times.sort((a, b) => a - b);
  transact(doc, options, () => {
    stepIds.forEach((id, index) => {
      const stepMap = t.steps.get(id);
      if (stepMap instanceof Y.Map) stepMap.set("atMs", times[index]!);
    });
    const currentOrder = t.stepOrder.toArray();
    if (currentOrder.length > 0) t.stepOrder.delete(0, currentOrder.length);
    t.stepOrder.push(stepIds);
  });
  return true;
}
