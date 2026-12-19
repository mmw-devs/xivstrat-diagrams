import * as Y from "yjs";

export {
  createSceneDoc,
  ensureSceneShape,
  readScene,
  replaceScene,
  sceneArena,
  syncScene,
  sceneObjects,
  sceneTypes,
  validateSceneDoc,
  type SceneTypes,
  type YArray,
  type YMap,
} from "./document.ts";
export {
  addKeyframe,
  addObject,
  addStep,
  deleteStateField,
  removeKeyframe,
  removeObject,
  removeStep,
  reorderSteps,
  setObjectState,
  setSceneTitle,
  setTransition,
  updateArena,
  updateKeyframeTime,
  updateObject,
  updateStep,
  type AddObjectOptions,
  type CommandOptions,
} from "./commands.ts";
export {
  planAddKeyframe,
  planAddObject,
  planAddStep,
  planKeyframeTime,
  planRemoveKeyframe,
  planRemoveObject,
  planRemoveStep,
  planReorderSteps,
  planUpdateStep,
  type AddKeyframePlan,
  type AddKeyframePlanOptions,
  type ScenePlan,
} from "./editing.ts";

/**
 * 只记录本编辑者来源的修改，所以撤销/重做不会动到别人刚提交的内容。
 * 历史保存在内存里，刷新页面后清空。
 */
export function createUndoManager(doc: Y.Doc, origin: unknown): Y.UndoManager {
  return new Y.UndoManager(doc, {
    trackedOrigins: new Set([origin]),
    captureTimeout: 350,
  });
}

/** 生成符合场景格式的短标识。 */
export function newId(prefix: string): string {
  const random =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().replaceAll("-", "").slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${random}`;
}
