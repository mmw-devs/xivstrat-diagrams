import {
  newId,
  planAddKeyframe,
  planKeyframeTime,
  planRemoveKeyframe,
} from "@xivstrat/diagram-editor";
import type { EditorActionDeps } from "./editorActionShared";

export function useKeyframeActions(deps: EditorActionDeps) {
  const { room, selection, pendingDelete, commitStructure } = deps;
  const { scene, uiError, structureBusy, showStructureError } = room;
  const {
    selectedKeyframe,
    sortedKeyframes,
    isFirstKeyframe,
    selectedKeyframeId,
    pendingSelectKeyframeId,
  } = selection;

  async function addNewKeyframe(): Promise<void> {
    const current = scene.value;
    if (!current || structureBusy.value) return;
    if (current.keyframes.length >= 500) {
      uiError.value = "关键帧数量已经达到上限 500";
      return;
    }
    const sorted = sortedKeyframes.value;
    const last = sorted[sorted.length - 1];
    if (!last) return;
    const plan = planAddKeyframe(current, { id: newId("k") });
    if (!plan.ok) {
      uiError.value = `不能新增关键帧：${plan.issues[0]?.message ?? "场景未通过校验"}`;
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
      });
      uiError.value = "";
    } catch (err) {
      pendingSelectKeyframeId.value = "";
      showStructureError(err, "新增关键帧失败，请稍后重试");
    } finally {
      structureBusy.value = false;
    }
  }

  function removeCurrentKeyframe(): void {
    const current = scene.value;
    const k = selectedKeyframe.value;
    if (!current || !k || isFirstKeyframe.value || structureBusy.value) return;
    if (current.keyframes.length <= 1) return;
    const sorted = sortedKeyframes.value;
    const index = sorted.findIndex((item) => item.id === k.id);
    if (index <= 0) return;
    const plan = planRemoveKeyframe(current, k.id);
    if (!plan.ok) {
      uiError.value = `不能删除这个关键帧：${plan.issues[0]?.message ?? "会影响步骤时间"}`;
      return;
    }
    pendingDelete.value = { kind: "keyframe", id: k.id, label: `关键帧 ${Math.round(k.atMs)} ms` };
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
    const plan = planRemoveKeyframe(current, k.id);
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
      });
      selectedKeyframeId.value = sorted[index - 1]!.id;
      uiError.value = "";
    } catch (err) {
      showStructureError(err, "删除关键帧失败，请稍后重试");
    } finally {
      structureBusy.value = false;
    }
  }

  async function commitKeyframeTimeChange(keyframeId: string, atMs: number): Promise<boolean> {
    const current = scene.value;
    if (!current || structureBusy.value) return false;
    const k = current.keyframes.find((item) => item.id === keyframeId);
    if (!k) return false;
    if (sortedKeyframes.value[0]?.id === keyframeId) {
      uiError.value = "首帧时间固定为 0，不能修改";
      return false;
    }
    if (!Number.isFinite(atMs) || atMs < 0) return false;
    const plan = planKeyframeTime(current, keyframeId, atMs);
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

  return {
    addNewKeyframe,
    removeCurrentKeyframe,
    performRemoveKeyframe,
    commitKeyframeTimeChange,
    setKeyframeTime,
    onKeyframeTimeChange,
  };
}
