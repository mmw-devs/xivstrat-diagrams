import type { Step } from "@xivstrat/diagram-core";
import { getSceneDuration } from "@xivstrat/diagram-core";
import {
  newId,
  planAddStep,
  planRemoveStep,
  planReorderSteps,
  planUpdateStep,
  updateStep,
} from "@xivstrat/diagram-editor";
import type { EditorActionDeps } from "./editorActionShared";
import { clamp } from "./utils";

export function useStepActions(deps: EditorActionDeps) {
  const { room, selection, pendingDelete, commitStructure, requireDoc } = deps;
  const { scene, uiError, structureBusy, origin, showStructureError } = room;
  const { selectedKeyframe, steps } = selection;

  async function addNewStep(): Promise<void> {
    const current = scene.value;
    const k = selectedKeyframe.value;
    if (!current || !k || structureBusy.value) return;
    if (steps.value.length >= 500) {
      uiError.value = "步骤数量已经达到上限 500";
      return;
    }
    const duration = getSceneDuration(current);
    const last = steps.value[steps.value.length - 1];
    const atMs = Math.min(duration, Math.max(last?.atMs ?? 0, k.atMs));
    const step: Step = {
      id: newId("s"),
      title: `步骤 ${steps.value.length + 1}`,
      atMs: Math.round(atMs),
    };
    const plan = planAddStep(current, step);
    if (!plan.ok) {
      uiError.value = `不能新增步骤：${plan.issues[0]?.message ?? "场景未通过校验"}`;
      return;
    }
    structureBusy.value = true;
    try {
      await commitStructure(plan.scene, { type: "add-step", step });
      uiError.value = "";
    } catch (err) {
      showStructureError(err, "新增步骤失败，请稍后重试");
    } finally {
      structureBusy.value = false;
    }
  }

  function setStepTitle(stepId: string, raw: string, oldTitle: string): string {
    const value = raw.trim().slice(0, 40);
    if (value.length === 0) {
      uiError.value = "步骤标题不能为空";
      return oldTitle;
    }
    const data = requireDoc();
    if (data) updateStep(data.doc, stepId, { title: value }, { origin: origin.value });
    return value;
  }

  function onStepTitleChange(event: Event, stepId: string, oldTitle: string): void {
    const input = event.target as HTMLInputElement;
    input.value = setStepTitle(stepId, input.value, oldTitle);
  }

  function setStepDescription(stepId: string, raw: string): string {
    const value = raw.trim().slice(0, 240);
    const data = requireDoc();
    if (data) {
      updateStep(data.doc, stepId, { description: value.length > 0 ? value : undefined }, { origin: origin.value });
    }
    return value;
  }

  function onStepDescriptionChange(event: Event, stepId: string): void {
    const input = event.target as HTMLTextAreaElement;
    input.value = setStepDescription(stepId, input.value);
  }

  async function setStepTime(stepId: string, index: number, raw: string, oldAtMs: number): Promise<string | null> {
    const current = scene.value;
    if (!current || structureBusy.value) return null;
    const value = Number(raw);
    if (!Number.isFinite(value)) return String(oldAtMs);
    const lower = index > 0 ? steps.value[index - 1]!.atMs : 0;
    const upper = index < steps.value.length - 1 ? steps.value[index + 1]!.atMs : getSceneDuration(current);
    const atMs = Math.round(clamp(value, lower, upper));
    const plan = planUpdateStep(current, stepId, { atMs });
    if (!plan.ok) {
      uiError.value = `这个时间不可用：${plan.issues[0]?.message ?? "步骤顺序不正确"}`;
      return String(oldAtMs);
    }
    structureBusy.value = true;
    try {
      await commitStructure(plan.scene, {
        type: "update-step",
        stepId,
        patch: { atMs },
        expectedAtMs: oldAtMs,
      });
      uiError.value = "";
      return String(atMs);
    } catch (err) {
      showStructureError(err, "修改步骤时间失败，请稍后重试");
      return String(oldAtMs);
    } finally {
      structureBusy.value = false;
    }
  }

  async function onStepTimeChange(event: Event, stepId: string, index: number, oldAtMs: number): Promise<void> {
    const input = event.target as HTMLInputElement;
    const next = await setStepTime(stepId, index, input.value, oldAtMs);
    if (next !== null) input.value = next;
  }

  function removeStepById(stepId: string): void {
    const current = scene.value;
    if (!current || structureBusy.value) return;
    const plan = planRemoveStep(current, stepId);
    if (!plan.ok) {
      uiError.value = plan.issues[0]?.message ?? "不能删除这个步骤";
      return;
    }
    const stepsList = current.steps ?? [];
    const index = stepsList.findIndex((item) => item.id === stepId);
    const step = stepsList[index];
    pendingDelete.value = {
      kind: "step",
      id: stepId,
      label: `步骤 #${index + 1}${step ? `「${step.title}」` : ""}`,
    };
  }

  async function performRemoveStep(stepId: string): Promise<void> {
    const current = scene.value;
    if (!current || structureBusy.value) return;
    const plan = planRemoveStep(current, stepId);
    if (!plan.ok) {
      uiError.value = plan.issues[0]?.message ?? "不能删除这个步骤";
      return;
    }
    structureBusy.value = true;
    try {
      await commitStructure(plan.scene, { type: "remove-step", stepId });
      uiError.value = "";
    } catch (err) {
      showStructureError(err, "删除步骤失败，请稍后重试");
    } finally {
      structureBusy.value = false;
    }
  }

  async function reorderSteps(stepIds: string[]): Promise<void> {
    const current = scene.value;
    if (!current || structureBusy.value) return;
    const plan = planReorderSteps(current, stepIds);
    if (!plan.ok) {
      uiError.value = `不能重排步骤：${plan.issues[0]?.message ?? "场景未通过校验"}`;
      return;
    }
    structureBusy.value = true;
    try {
      await commitStructure(plan.scene, { type: "reorder-steps", stepIds });
      uiError.value = "";
    } catch (err) {
      showStructureError(err, "重排步骤失败，请稍后重试");
    } finally {
      structureBusy.value = false;
    }
  }

  return {
    addNewStep,
    setStepTitle,
    onStepTitleChange,
    setStepDescription,
    onStepDescriptionChange,
    setStepTime,
    onStepTimeChange,
    removeStepById,
    performRemoveStep,
    reorderSteps,
  };
}
