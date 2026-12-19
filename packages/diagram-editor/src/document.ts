import * as Y from "yjs";
import {
  SCENE_VERSION,
  validateScene,
  type Arena,
  type Keyframe,
  type Scene,
  type SceneObject,
  type Step,
  type ValidationResult,
} from "@xivstrat/diagram-core";

export type YMap = Y.Map<any>;
export type YArray = Y.Array<any>;

/**
 * 实时文档里场景的顶层结构。根类型必须在服务端创建，
 * 客户端只读取，避免两端同时初始化把空结构合并进已有场景。
 */
export interface SceneTypes {
  root: YMap;
  arena: YMap;
  objects: YMap;
  objectOrder: Y.Array<string>;
  keyframes: YMap;
  steps: YMap;
  stepOrder: Y.Array<string>;
}

export function sceneTypes(doc: Y.Doc): SceneTypes | null {
  const root = doc.getMap<any>("scene");
  if (!root.has("version")) return null;
  const arena = root.get("arena");
  const objects = root.get("objects");
  const objectOrder = root.get("objectOrder");
  const keyframes = root.get("keyframes");
  const steps = root.get("steps");
  const stepOrder = root.get("stepOrder");
  if (
    !(arena instanceof Y.Map) ||
    !(objects instanceof Y.Map) ||
    !(objectOrder instanceof Y.Array) ||
    !(keyframes instanceof Y.Map) ||
    !(steps instanceof Y.Map) ||
    !(stepOrder instanceof Y.Array)
  ) {
    return null;
  }
  return { root, arena, objects, objectOrder, keyframes, steps, stepOrder };
}

function setDefined(map: YMap, source: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    map.set(key, Array.isArray(value) ? [...value] : value);
  }
}

function buildObjectMap(object: SceneObject): YMap {
  const map = new Y.Map<any>();
  setDefined(map, object as unknown as Record<string, unknown>);
  return map;
}

function buildStateMap(state: Record<string, unknown>): YMap {
  const map = new Y.Map<any>();
  setDefined(map, state);
  return map;
}

function buildTransitionMap(transition: Record<string, unknown>): YMap {
  const map = new Y.Map<any>();
  setDefined(map, transition);
  return map;
}

function buildKeyframeMap(keyframe: Keyframe): YMap {
  const map = new Y.Map<any>();
  map.set("id", keyframe.id);
  map.set("atMs", keyframe.atMs);
  const states = new Y.Map<any>();
  for (const [objectId, state] of Object.entries(keyframe.states)) {
    states.set(objectId, buildStateMap(state as unknown as Record<string, unknown>));
  }
  map.set("states", states);
  const transitions = new Y.Map<any>();
  for (const [objectId, transition] of Object.entries(keyframe.transitions ?? {})) {
    transitions.set(objectId, buildTransitionMap(transition as unknown as Record<string, unknown>));
  }
  // 每个关键帧一开始就带过渡表，避免两人首次给不同对象设过渡时各自新建父表而合并丢失。
  map.set("transitions", transitions);
  return map;
}

function buildStepMap(step: Step): YMap {
  const map = new Y.Map<any>();
  setDefined(map, step as unknown as Record<string, unknown>);
  return map;
}

/** 用一份合法场景重建实时文档。只应在一个场景首次创建或迁移时调用。 */
export function replaceScene(doc: Y.Doc, scene: Scene): void {
  doc.transact(() => {
    const root = doc.getMap<any>("scene");
    root.clear();
    root.set("version", scene.version);
    if (scene.title) root.set("title", scene.title);

    const arena = new Y.Map<any>();
    arena.set("width", scene.arena.width);
    arena.set("height", scene.arena.height);
    if (scene.arena.metersPerUnit !== undefined) {
      arena.set("metersPerUnit", scene.arena.metersPerUnit);
    }
    if (scene.arena.background) arena.set("backgroundAssetId", scene.arena.background.assetId);
    root.set("arena", arena);

    const objects = new Y.Map<any>();
    const objectOrder = new Y.Array<string>();
    for (const object of scene.objects) {
      objects.set(object.id, buildObjectMap(object));
      objectOrder.push([object.id]);
    }
    root.set("objects", objects);
    root.set("objectOrder", objectOrder);

    const keyframes = new Y.Map<any>();
    for (const keyframe of scene.keyframes) {
      keyframes.set(keyframe.id, buildKeyframeMap(keyframe));
    }
    root.set("keyframes", keyframes);

    const steps = new Y.Map<any>();
    const stepOrder = new Y.Array<string>();
    for (const step of scene.steps ?? []) {
      steps.set(step.id, buildStepMap(step));
      stepOrder.push([step.id]);
    }
    root.set("steps", steps);
    root.set("stepOrder", stepOrder);
  }, "server-seed");
}

export function createSceneDoc(scene: Scene, doc = new Y.Doc()): Y.Doc {
  replaceScene(doc, scene);
  return doc;
}

function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  return JSON.stringify(left) === JSON.stringify(right);
}

/** 让 Y.Map 的字段与目标对象一致，只改动有差异的字段，返回是否发生变化。 */
function syncFields(map: YMap, source: Record<string, unknown>): boolean {
  let changed = false;
  for (const key of Array.from(map.keys())) {
    if (!(key in source) || source[key] === undefined) {
      map.delete(key);
      changed = true;
    }
  }
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    if (!map.has(key) || !sameValue(map.get(key), value)) {
      map.set(key, Array.isArray(value) ? structuredClone(value) : value);
      changed = true;
    }
  }
  return changed;
}

function syncOrder(order: Y.Array<string>, ids: string[]): void {
  const current = order.toArray();
  if (current.length === ids.length && current.every((value, index) => value === ids[index])) return;
  order.delete(0, current.length);
  order.push(ids);
}

/**
 * 把一份合法场景按字段同步进实时文档。与 replaceScene 不同，它保留仍然存在的
 * 对象、关键帧和步骤的 Yjs 标识，只改动有差异的字段，浏览器里正在编辑的人
 * 会实时看到这次修改，也不会丢掉各自的字段级未提交改动。
 */
export function syncScene(doc: Y.Doc, scene: Scene, options: { origin?: unknown } = {}): void {
  doc.transact(() => {
    let t = sceneTypes(doc);
    if (!t) {
      replaceScene(doc, scene);
      t = sceneTypes(doc)!;
    }

    if (t.root.get("version") !== scene.version) t.root.set("version", scene.version);
    if (scene.title !== undefined) {
      if (t.root.get("title") !== scene.title) t.root.set("title", scene.title);
    } else if (t.root.has("title")) {
      t.root.delete("title");
    }

    syncFields(t.arena, {
      width: scene.arena.width,
      height: scene.arena.height,
      ...(scene.arena.metersPerUnit === undefined ? {} : { metersPerUnit: scene.arena.metersPerUnit }),
      ...(scene.arena.background === undefined ? {} : { backgroundAssetId: scene.arena.background.assetId }),
    });

    const objectIds = new Set(scene.objects.map((object) => object.id));
    for (const id of Array.from(t.objects.keys())) {
      if (!objectIds.has(id as string)) t.objects.delete(id as string);
    }
    for (const object of scene.objects) {
      let map = t.objects.get(object.id);
      if (!(map instanceof Y.Map)) {
        map = new Y.Map<any>();
        t.objects.set(object.id, map);
      }
      syncFields(map as YMap, object as unknown as Record<string, unknown>);
    }
    syncOrder(t.objectOrder, scene.objects.map((object) => object.id));

    const keyframeIds = new Set(scene.keyframes.map((keyframe) => keyframe.id));
    for (const id of Array.from(t.keyframes.keys())) {
      if (!keyframeIds.has(id as string)) t.keyframes.delete(id as string);
    }
    for (const keyframe of scene.keyframes) {
      let map = t.keyframes.get(keyframe.id);
      if (!(map instanceof Y.Map)) {
        const created = new Y.Map<any>();
        t.keyframes.set(keyframe.id, created);
        map = created;
      }
      const keyframeMap = map as YMap;
      if (keyframeMap.get("id") !== keyframe.id) keyframeMap.set("id", keyframe.id);
      if (keyframeMap.get("atMs") !== keyframe.atMs) keyframeMap.set("atMs", keyframe.atMs);

      let states = keyframeMap.get("states");
      if (!(states instanceof Y.Map)) {
        states = new Y.Map<any>();
        keyframeMap.set("states", states);
      }
      const statesMap = states as YMap;
      for (const objectId of Array.from(statesMap.keys())) {
        if (!(objectId in keyframe.states)) statesMap.delete(objectId as string);
      }
      for (const [objectId, state] of Object.entries(keyframe.states)) {
        let stateMap = statesMap.get(objectId);
        if (!(stateMap instanceof Y.Map)) {
          stateMap = new Y.Map<any>();
          statesMap.set(objectId, stateMap);
        }
        syncFields(stateMap as YMap, state as unknown as Record<string, unknown>);
      }

      let transitions = keyframeMap.get("transitions");
      if (!(transitions instanceof Y.Map)) {
        transitions = new Y.Map<any>();
        keyframeMap.set("transitions", transitions);
      }
      const transitionsMap = transitions as YMap;
      const targetTransitions = keyframe.transitions ?? {};
      for (const objectId of Array.from(transitionsMap.keys())) {
        if (!(objectId in targetTransitions)) transitionsMap.delete(objectId as string);
      }
      for (const [objectId, transition] of Object.entries(targetTransitions)) {
        let transitionMap = transitionsMap.get(objectId);
        if (!(transitionMap instanceof Y.Map)) {
          transitionMap = new Y.Map<any>();
          transitionsMap.set(objectId, transitionMap);
        }
        syncFields(transitionMap as YMap, transition as unknown as Record<string, unknown>);
      }
    }

    const steps = scene.steps ?? [];
    const stepIds = new Set(steps.map((step) => step.id));
    for (const id of Array.from(t.steps.keys())) {
      if (!stepIds.has(id as string)) t.steps.delete(id as string);
    }
    for (const step of steps) {
      let map = t.steps.get(step.id);
      if (!(map instanceof Y.Map)) {
        map = new Y.Map<any>();
        t.steps.set(step.id, map);
      }
      syncFields(map as YMap, step as unknown as Record<string, unknown>);
    }
    syncOrder(t.stepOrder, steps.map((step) => step.id));
  }, options.origin ?? null);
}

/** 补齐旧文档里缺失的过渡表；返回文档是否发生变化。 */
export function ensureSceneShape(doc: Y.Doc): boolean {
  const t = sceneTypes(doc);
  if (!t) return false;
  let changed = false;
  doc.transact(() => {
    t.keyframes.forEach((keyframeMap) => {
      if (!(keyframeMap instanceof Y.Map)) return;
      if (!(keyframeMap.get("transitions") instanceof Y.Map)) {
        keyframeMap.set("transitions", new Y.Map<any>());
        changed = true;
      }
    });
  }, "shape-migration");
  return changed;
}

function clean(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      if (inner !== undefined) result[key] = clean(inner);
    }
    return result;
  }
  return value;
}

function mapToPlain(map: YMap): Record<string, unknown> {
  return clean(map.toJSON()) as Record<string, unknown>;
}

function readArena(arena: YMap): Record<string, unknown> {
  const result: Record<string, unknown> = {
    width: arena.get("width"),
    height: arena.get("height"),
  };
  const metersPerUnit = arena.get("metersPerUnit");
  if (metersPerUnit !== undefined) result.metersPerUnit = metersPerUnit;
  const assetId = arena.get("backgroundAssetId");
  if (typeof assetId === "string" && assetId.length > 0) {
    result.background = { assetId };
  }
  return result;
}

function readObject(map: YMap, id: string): Record<string, unknown> {
  return { ...mapToPlain(map), id };
}

function readStates(states: unknown, objectIds: Set<string>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (!(states instanceof Y.Map)) return result;
  states.forEach((stateMap, objectId) => {
    if (!objectIds.has(objectId) || !(stateMap instanceof Y.Map)) return;
    const state = mapToPlain(stateMap);
    if (Object.keys(state).length > 0) result[objectId] = state;
  });
  return result;
}

function readTransitions(transitions: unknown, objectIds: Set<string>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (!(transitions instanceof Y.Map)) return result;
  transitions.forEach((transitionMap, objectId) => {
    if (!objectIds.has(objectId) || !(transitionMap instanceof Y.Map)) return;
    const transition = mapToPlain(transitionMap);
    if (Object.keys(transition).length > 0) result[objectId] = transition;
  });
  return result;
}

/**
 * 把实时文档读成普通场景对象。读取结果不保证通过校验：合并冲突的中间状态
 * 需要由调用方交给 validateScene 检查并提示。
 */
export function readScene(doc: Y.Doc): unknown | null {
  const t = sceneTypes(doc);
  if (!t) return null;

  const objects: Record<string, unknown>[] = [];
  const objectIds = new Set<string>();
  const seen = new Set<string>();
  const appendObject = (id: string) => {
    if (seen.has(id)) return;
    const map = t.objects.get(id);
    if (!(map instanceof Y.Map)) return;
    seen.add(id);
    objectIds.add(id);
    objects.push(readObject(map, id));
  };
  for (const id of t.objectOrder.toArray()) {
    if (typeof id === "string") appendObject(id);
  }
  for (const id of Array.from(t.objects.keys()).sort()) {
    if (typeof id === "string") appendObject(id);
  }

  const keyframes: Record<string, unknown>[] = [];
  t.keyframes.forEach((keyframeMap, mapId) => {
    if (!(keyframeMap instanceof Y.Map)) return;
    const keyframe: Record<string, unknown> = {
      id: String(keyframeMap.get("id") ?? mapId),
      atMs: keyframeMap.get("atMs"),
      states: readStates(keyframeMap.get("states"), objectIds),
    };
    const transitions = readTransitions(keyframeMap.get("transitions"), objectIds);
    if (Object.keys(transitions).length > 0) keyframe.transitions = transitions;
    keyframes.push(keyframe);
  });
  keyframes.sort((a, b) => Number(a.atMs) - Number(b.atMs));

  const steps: Record<string, unknown>[] = [];
  const stepOrder = t.stepOrder.toArray();
  const orderIndex = new Map<string, number>();
  stepOrder.forEach((id, index) => {
    if (typeof id === "string" && !orderIndex.has(id)) orderIndex.set(id, index);
  });
  t.steps.forEach((stepMap, mapId) => {
    if (!(stepMap instanceof Y.Map)) return;
    steps.push({ ...mapToPlain(stepMap), id: String(stepMap.get("id") ?? mapId) });
  });
  steps.sort((a, b) => {
    const byTime = Number(a.atMs) - Number(b.atMs);
    if (byTime !== 0) return byTime;
    const aIndex = orderIndex.get(String(a.id)) ?? Number.MAX_SAFE_INTEGER;
    const bIndex = orderIndex.get(String(b.id)) ?? Number.MAX_SAFE_INTEGER;
    if (aIndex !== bIndex) return aIndex - bIndex;
    return String(a.id).localeCompare(String(b.id));
  });

  const rootTitle = t.root.get("title");
  const scene: Record<string, unknown> = {
    version: t.root.get("version") ?? SCENE_VERSION,
    arena: readArena(t.arena),
    objects,
    keyframes,
  };
  if (typeof rootTitle === "string" && rootTitle.length > 0) scene.title = rootTitle;
  if (steps.length > 0) scene.steps = steps;
  return scene;
}

export function validateSceneDoc(doc: Y.Doc): ValidationResult {
  const raw = readScene(doc);
  if (raw === null) {
    return {
      ok: false,
      issues: [
        {
          severity: "error",
          code: "empty-document",
          message: "实时文档尚未初始化",
        },
      ],
    };
  }
  return validateScene(raw);
}

export function sceneObjects(scene: Scene): SceneObject[] {
  return scene.objects;
}

export function sceneArena(scene: Scene): Arena {
  return scene.arena;
}
