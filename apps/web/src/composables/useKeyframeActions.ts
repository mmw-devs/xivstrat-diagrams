import { sampleScene, type Scene, type SceneState, type Step } from "@xivstrat/diagram-core";
import {
  newId,
  planAddKeyframe,
  planAddStep,
  planKeyframeTime,
  planRemoveKeyframe,
  planRemoveStep,
  setObjectState,
} from "@xivstrat/diagram-editor";
import type { EditorActionDeps } from "./editorActionShared";
import { clamp, round1 } from "./utils";

export interface InsertKeyframeAtOptions {
  withStep?: boolean;
  initialStateOverrides?: Record<string, Partial<SceneState>>;
}

export interface EditableKeyframeResult {
  keyframeId: string;
  scene: Scene;
  inserted: boolean;
  snapped: boolean;
}

export function useKeyframeActions(deps: EditorActionDeps) {
  const { room, selection, playback, pendingDelete, commitStructure } = deps;
  const { scene, uiError, structureBusy, origin, showStructureError } = room;
  const {
    selectedKeyframe,
    sortedKeyframes,
    isFirstKeyframe,
    steps,
    selectedKeyframeId,
    pendingSelectKeyframeId,
  } = selection;

  async function addNewKeyframe(options: { withStep?: boolean } = {}): Promise<void> {
    const current = scene.value;
    if (!current || structureBusy.value) return;
    if (current.keyframes.length >= 500) {
      uiError.value = "关键帧数量已经达到上限 500";
      return;
    }
    const sorted = sortedKeyframes.value;
    const last = sorted[sorted.length - 1];
    if (!last) return;
    const nextAtMs = last.atMs + 1000;
    const step: Step | undefined = options.withStep
      ? {
          id: newId("s"),
          title: `步骤 ${steps.value.length + 1}`,
          atMs: Math.round(nextAtMs),
        }
      : undefined;
    const plan = planAddKeyframe(current, { id: newId("k"), atMs: nextAtMs, step });
    if (!plan.ok) {
      uiError.value = `不能新增${options.withStep ? "步骤" : "关键帧"}：${plan.issues[0]?.message ?? "场景未通过校验"}`;
      return;
    }
    structureBusy.value = true;
    try {
      // 本地同步写入、协作广播都可能先于请求返回，提前登记要选中的帧。
      pendingSelectKeyframeId.value = plan.keyframe.id;
      await commitStructure(plan.scene, {
        type: "add-keyframe",
        keyframe: plan.keyframe,
        expectedLastId: last.id,
        expectedLastAtMs: last.atMs,
        ...(step ? { step } : {}),
      });
      uiError.value = "";
    } catch (err) {
      pendingSelectKeyframeId.value = "";
      showStructureError(err, `新增${options.withStep ? "步骤" : "关键帧"}失败，请稍后重试`);
    } finally {
      structureBusy.value = false;
    }
  }

  function removeKeyframeById(keyframeId: string): void {
    const current = scene.value;
    if (!current || structureBusy.value || current.keyframes.length <= 1) return;
    const sorted = sortedKeyframes.value;
    const index = sorted.findIndex((item) => item.id === keyframeId);
    if (index <= 0) return;
    const k = sorted[index]!;
    const plan = planRemoveKeyframe(current, k.id, { removeBoundSteps: true });
    if (!plan.ok) {
      uiError.value = `不能删除这个关键帧：${plan.issues[0]?.message ?? "会影响步骤时间"}`;
      return;
    }
    const bound = steps.value.find((item) => item.atMs === k.atMs);
    const label = bound
      ? `步骤「${bound.title}」（${Math.round(k.atMs)} ms）`
      : `过渡帧 ${Math.round(k.atMs)} ms`;
    pendingDelete.value = { kind: "keyframe", id: k.id, label };
  }

  function removeCurrentKeyframe(): void {
    const k = selectedKeyframe.value;
    if (!k || isFirstKeyframe.value) return;
    removeKeyframeById(k.id);
  }

  async function insertKeyframeAfter(
    keyframeId: string,
    options: { withStep?: boolean } = {},
  ): Promise<EditableKeyframeResult | null> {
    const sorted = sortedKeyframes.value;
    const index = sorted.findIndex((item) => item.id === keyframeId);
    if (index < 0) return null;
    const current = sorted[index]!;
    const next = sorted[index + 1];
    if (!next) {
      return insertKeyframeAt(current.atMs + 1000, options);
    }
    if (next.atMs - current.atMs < 2) {
      uiError.value = "相邻关键帧间隔过小，无法在中间插入新帧";
      return null;
    }
    return insertKeyframeAt(Math.round((current.atMs + next.atMs) / 2), options);
  }

  async function performRemoveKeyframe(k: { id: string; atMs: number }): Promise<void> {
    const current = scene.value;
    if (!current || structureBusy.value) return;
    const sorted = sortedKeyframes.value;
    const index = sorted.findIndex((item) => item.id === k.id);
    if (index <= 0) {
      uiError.value = "这个关键帧已不存在或不能删除";
      return;
    }
    const plan = planRemoveKeyframe(current, k.id, { removeBoundSteps: true });
    if (!plan.ok) {
      uiError.value = `不能删除这个关键帧：${plan.issues[0]?.message ?? "会影响步骤时间"}`;
      return;
    }
    structureBusy.value = true;
    try {
      await commitStructure(plan.scene, {
        type: "remove-keyframe",
        keyframeId: k.id,
        expectedAtMs: k.atMs,
        removeBoundSteps: true,
      });
      selectedKeyframeId.value = sorted[index - 1]!.id;
      uiError.value = "";
    } catch (err) {
      showStructureError(err, "删除关键帧失败，请稍后重试");
    } finally {
      structureBusy.value = false;
    }
  }

  async function commitKeyframeTimeChange(
    keyframeId: string,
    atMs: number,
    options: { syncSteps?: boolean } = { syncSteps: true },
  ): Promise<boolean> {
    const current = scene.value;
    if (!current || structureBusy.value) return false;
    const k = current.keyframes.find((item) => item.id === keyframeId);
    if (!k) return false;
    if (sortedKeyframes.value[0]?.id === keyframeId) {
      uiError.value = "首帧时间固定为 0，不能修改";
      return false;
    }
    if (!Number.isFinite(atMs) || atMs < 0) return false;
    const syncSteps = options.syncSteps ?? true;
    const plan = planKeyframeTime(current, keyframeId, atMs, { syncSteps });
    if (!plan.ok) {
      uiError.value = `这个时间不可用：${plan.issues[0]?.message ?? "会破坏关键帧、步骤或过渡的顺序"}`;
      return false;
    }
    structureBusy.value = true;
    try {
      await commitStructure(plan.scene, {
        type: "update-keyframe-time",
        keyframeId,
        atMs,
        expectedAtMs: k.atMs,
        syncSteps,
      });
      uiError.value = "";
      return true;
    } catch (err) {
      showStructureError(err, "修改关键帧时间失败，请稍后重试");
      return false;
    } finally {
      structureBusy.value = false;
    }
  }

  async function setKeyframeTime(raw: string): Promise<string | null> {
    const k = selectedKeyframe.value;
    if (!k) return null;
    if (isFirstKeyframe.value) return "0";
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) return String(k.atMs);
    const atMs = Math.round(value);
    const ok = await commitKeyframeTimeChange(k.id, atMs);
    return ok ? String(atMs) : String(k.atMs);
  }

  async function onKeyframeTimeChange(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const next = await setKeyframeTime(input.value);
    if (next !== null) input.value = next;
  }

  /** 将指定关键帧在「步骤帧」和「纯动画过渡帧」之间切换。 */
  async function toggleKeyframeStep(keyframeId: string): Promise<void> {
    const current = scene.value;
    if (!current || structureBusy.value) return;
    const keyframe = current.keyframes.find((item) => item.id === keyframeId);
    if (!keyframe) return;
    const bound = steps.value.filter((item) => item.atMs === keyframe.atMs);

    structureBusy.value = true;
    try {
      if (bound.length > 0) {
        const target = bound[0]!;
        const plan = planRemoveStep(current, target.id);
        if (!plan.ok) {
          uiError.value = plan.issues[0]?.message ?? "无法取消该帧的步骤标记";
          return;
        }
        await commitStructure(plan.scene, { type: "remove-step", stepId: target.id });
        uiError.value = "";
        return;
      }

      if (steps.value.length >= 500) {
        uiError.value = "步骤数量已经达到上限 500";
        return;
      }
      const indexBefore = steps.value.filter((item) => item.atMs < keyframe.atMs).length;
      const step: Step = {
        id: newId("s"),
        title: `步骤 ${indexBefore + 1}`,
        atMs: Math.round(keyframe.atMs),
      };
      const plan = planAddStep(current, step);
      if (!plan.ok) {
        uiError.value = `无法将该帧设为步骤：${plan.issues[0]?.message ?? "场景未通过校验"}`;
        return;
      }
      await commitStructure(plan.scene, { type: "add-step", step });
      uiError.value = "";
    } catch (err) {
      showStructureError(err, "切换步骤标记失败，请稍后重试");
    } finally {
      structureBusy.value = false;
    }
  }

  /**
   * 手动在指定时刻插入关键帧（可选同步建步骤），不受自动插帧吸附阈值限制。
   * 仅当恰好落在已有关键帧的整数毫秒时刻上时才复用该帧。
   */
  async function insertKeyframeAt(
    atMs: number,
    options: InsertKeyframeAtOptions = {},
  ): Promise<EditableKeyframeResult | null> {
    const current = scene.value;
    if (!current || structureBusy.value) return null;
    if (!Number.isFinite(atMs) || atMs < 0) return null;
    const roundedAtMs = Math.round(atMs);
    const exact = current.keyframes.find((item) => item.atMs === roundedAtMs);
    if (exact) {
      if (options.initialStateOverrides && room.room.value) {
        const doc = room.room.value.doc;
        room.stopCapturing();
        doc.transact(() => {
          for (const [objectId, patch] of Object.entries(options.initialStateOverrides!)) {
            setObjectState(doc, exact.id, objectId, patch, { origin: origin.value });
          }
        }, origin.value);
        room.stopCapturing();
      }
      selection.selectKeyframe(exact.id);
      playback.playheadMs.value = exact.atMs;
      return { keyframeId: exact.id, scene: current, inserted: false, snapped: true };
    }
    if (current.keyframes.length >= 500) {
      uiError.value = "关键帧数量已经达到上限 500";
      return null;
    }
    const sorted = sortedKeyframes.value;
    const last = sorted[sorted.length - 1];
    if (!last) return null;
    const sampled = sampleScene(current, roundedAtMs).poses;
    const states: Record<string, SceneState> = {};
    for (const object of current.objects) {
      const base = sampled[object.id] ?? { x: 0, y: 0, rotation: 0, visible: true };
      const override = options.initialStateOverrides?.[object.id];
      const x = override?.x !== undefined ? override.x : base.x;
      const y = override?.y !== undefined ? override.y : base.y;
      const rotation = override?.rotation !== undefined ? override.rotation : base.rotation;
      const visible = override?.visible !== undefined ? override.visible : base.visible;
      states[object.id] = {
        x: round1(clamp(x, 0, current.arena.width)),
        y: round1(clamp(y, 0, current.arena.height)),
        rotation: round1(rotation),
        visible,
      };
    }
    const step: Step | undefined = options.withStep
      ? {
          id: newId("s"),
          title: `步骤 ${steps.value.filter((item) => item.atMs < roundedAtMs).length + 1}`,
          atMs: roundedAtMs,
        }
      : undefined;
    const plan = planAddKeyframe(current, {
      id: newId("k"),
      atMs: roundedAtMs,
      states,
      ...(step ? { step } : {}),
    });
    if (!plan.ok) {
      uiError.value = `不能新增${options.withStep ? "步骤" : "关键帧"}：${plan.issues[0]?.message ?? "场景未通过校验"}`;
      return null;
    }
    structureBusy.value = true;
    try {
      pendingSelectKeyframeId.value = plan.keyframe.id;
      await commitStructure(plan.scene, {
        type: "add-keyframe",
        keyframe: plan.keyframe,
        expectedLastId: last.id,
        expectedLastAtMs: last.atMs,
        ...(step ? { step } : {}),
      });
      selectedKeyframeId.value = plan.keyframe.id;
      playback.playheadMs.value = plan.keyframe.atMs;
      uiError.value = "";
      return { keyframeId: plan.keyframe.id, scene: plan.scene, inserted: true, snapped: false };
    } catch (err) {
      pendingSelectKeyframeId.value = "";
      showStructureError(err, `新增${options.withStep ? "步骤" : "关键帧"}失败，请稍后重试`);
      return null;
    } finally {
      structureBusy.value = false;
    }
  }

  /**
   * 为自动插帧类编辑解析目标关键帧：
   * - 停在关键帧上：直接返回当前关键帧；
   * - 停在中间时刻且落在 AUTO_KEYFRAME_SNAP_MS 吸附阈值内：强制吸附已有关键帧并写入修改；
   * - 停在中间时刻且远离所有关键帧：自动插入过渡帧并直接写入修改。
   */
  async function ensureEditableKeyframeForEdit(
    options: { initialStateOverrides?: Record<string, Partial<SceneState>> } = {},
  ): Promise<EditableKeyframeResult | null> {
    if (playback.playing.value) playback.pause();
    const current = scene.value;
    if (!current) return null;
    if (!playback.isBetweenKeyframes.value) {
      const kf = selectedKeyframe.value;
      if (!kf) return null;
      if (options.initialStateOverrides && room.room.value) {
        const doc = room.room.value.doc;
        room.stopCapturing();
        doc.transact(() => {
          for (const [objectId, patch] of Object.entries(options.initialStateOverrides!)) {
            setObjectState(doc, kf.id, objectId, patch, { origin: origin.value });
          }
        }, origin.value);
        room.stopCapturing();
      }
      return { keyframeId: kf.id, scene: current, inserted: false, snapped: false };
    }

    const nearby = playback.nearbyAutoSnapKeyframe.value;
    if (nearby) {
      playback.playheadMs.value = nearby.atMs;
      selection.selectKeyframe(nearby.id);
      if (options.initialStateOverrides && room.room.value) {
        const doc = room.room.value.doc;
        room.stopCapturing();
        doc.transact(() => {
          for (const [objectId, patch] of Object.entries(options.initialStateOverrides!)) {
            setObjectState(doc, nearby.id, objectId, patch, { origin: origin.value });
          }
        }, origin.value);
        room.stopCapturing();
      }
      uiError.value = "";
      return { keyframeId: nearby.id, scene: current, inserted: false, snapped: true };
    }

    return insertKeyframeAt(playback.playheadMs.value, {
      withStep: false,
      initialStateOverrides: options.initialStateOverrides,
    });
  }

  return {
    addNewKeyframe,
    insertKeyframeAt,
    insertKeyframeAfter,
    ensureEditableKeyframeForEdit,
    removeCurrentKeyframe,
    removeKeyframeById,
    performRemoveKeyframe,
    commitKeyframeTimeChange,
    setKeyframeTime,
    onKeyframeTimeChange,
    toggleKeyframeStep,
  };
}

export type KeyframeActions = ReturnType<typeof useKeyframeActions>;
