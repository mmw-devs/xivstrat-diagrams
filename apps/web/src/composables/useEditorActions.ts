import { ref } from "vue";
import type { Scene, SceneObject, SceneState, Step, Tone, Transition } from "@xivstrat/diagram-core";
import { ACTOR_ROLES, getSceneDuration } from "@xivstrat/diagram-core";
import {
  newId,
  planAddKeyframe,
  planAddObject,
  planAddStep,
  planKeyframeTime,
  planRemoveKeyframe,
  planRemoveObject,
  planRemoveStep,
  planReorderSteps,
  planUpdateStep,
  setObjectState,
  setSceneTitle,
  setTransition,
  syncScene,
  updateObject,
  updateStep,
} from "@xivstrat/diagram-editor";
import { applyStructure, type StructureOp } from "../api";
import type { SceneRoom } from "./useSceneRoom";
import type { EditorSelection } from "./useEditorSelection";
import { movementTransition } from "../pathGeometry";
import { objectDisplay } from "./editorLabels";
import { clamp, round1 } from "./utils";

export type PendingDelete =
  | { kind: "keyframe"; id: string; label: string }
  | { kind: "object"; id: string; label: string }
  | { kind: "step"; id: string; label: string };

export function useEditorActions(id: string, room: SceneRoom, selection: EditorSelection) {
  const {
    scene,
    uiError,
    structureBusy,
    room: connection,
    editToken,
    origin,
    showStructureError,
  } = room;
  const {
    selectedKeyframe,
    sortedKeyframes,
    frame,
    isFirstKeyframe,
    steps,
    selectedObject,
    actorObject,
    labelObject,
    shapeObject,
    activePose,
    activeExplicitState,
    activeTransition,
    transitionMode,
    canEditTransition,
    selectedKeyframeId,
    selectedObjectIds,
    selectedObjectId,
    selectedObjects,
    pendingSelectKeyframeId,
    selectObject,
    selectObjects,
    shapeNumber,
  } = selection;

  const newKind = ref("any");
  const newLabel = ref("");
  const newTone = ref<Tone | "">("team-a");
  const objectAddOpen = ref(false);
  const pendingDelete = ref<PendingDelete | null>(null);

  function cancelDelete(): void {
    pendingDelete.value = null;
  }

  /** 只有首页能直接应用已校验的规划。协作场景即使断线也必须由服务端协调。 */
  async function commitStructure(candidate: Scene, op: StructureOp): Promise<void> {
    if (room.localMode) {
      const draft = connection.value;
      if (!draft || draft.provider) throw new Error("本地草稿不可用");
      syncScene(draft.doc, candidate);
      return;
    }
    await applyStructure(id, editToken.value, op);
  }

  function requireDoc(): { doc: NonNullable<SceneRoom["room"]["value"]>["doc"]; keyframeId: string } | null {
    const currentRoom = connection.value;
    const keyframe = selectedKeyframe.value;
    if (!currentRoom || !keyframe) return null;
    return { doc: currentRoom.doc, keyframeId: keyframe.id };
  }

  // ---------- 场景标题 ----------
  function onTitleChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = input.value.trim().slice(0, 80);
    input.value = value;
    const currentRoom = connection.value;
    if (!currentRoom) return;
    setSceneTitle(currentRoom.doc, value, { origin: origin.value });
  }

  // ---------- 关键帧 ----------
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

  async function onKeyframeTimeChange(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const k = selectedKeyframe.value;
    if (!k) return;
    if (isFirstKeyframe.value) {
      input.value = "0";
      return;
    }
    const value = Number(input.value);
    if (!Number.isFinite(value) || value < 0) {
      input.value = String(k.atMs);
      return;
    }
    const atMs = Math.round(value);
    const ok = await commitKeyframeTimeChange(k.id, atMs);
    if (ok) input.value = String(atMs);
    else input.value = String(k.atMs);
  }

  // ---------- 对象 ----------
  function buildObjectForKind(
    kind: string,
    options: { label?: string; tone?: Tone } = {},
  ): SceneObject {
    const objectId = newId("o");
    const label = options.label?.trim().slice(0, 16);
    const base = {
      id: objectId,
      ...(label ? { label } : {}),
      ...(options.tone ? { tone: options.tone } : {}),
    };
    if ((ACTOR_ROLES as readonly string[]).includes(kind)) {
      return { ...base, kind: "actor", role: kind };
    }
    switch (kind) {
      case "circle":
        return { ...base, kind: "shape", shape: "circle", radius: 60 };
      case "ring":
        return { ...base, kind: "shape", shape: "ring", innerRadius: 40, outerRadius: 80 };
      case "sector":
        return { ...base, kind: "shape", shape: "sector", radius: 70, angle: 90 };
      case "line":
        return { ...base, kind: "shape", shape: "line", length: 100, width: 6, arrow: true };
      default:
        return { ...base, kind: "label", text: "说明文字" };
    }
  }

  async function addObjectAt(
    kind: string,
    x?: number,
    y?: number,
    options: { label?: string; tone?: Tone } = {},
  ): Promise<boolean> {
    const current = scene.value;
    const keyframe = selectedKeyframe.value;
    if (!current || !keyframe || structureBusy.value) return false;
    if (current.objects.length >= 200) {
      uiError.value = "对象数量已经达到上限 200";
      return false;
    }
    const object = buildObjectForKind(kind, options);
    const pose: SceneState = {
      x: round1(clamp(x ?? current.arena.width / 2, 0, current.arena.width)),
      y: round1(clamp(y ?? current.arena.height / 2, 0, current.arena.height)),
    };
    const plan = planAddObject(current, object, pose, { keyframeId: keyframe.id });
    if (!plan.ok) {
      uiError.value = `不能新增对象：${plan.issues[0]?.message ?? "场景未通过校验"}`;
      return false;
    }
    structureBusy.value = true;
    try {
      await commitStructure(plan.scene, {
        type: "add-object",
        object,
        pose,
        keyframeId: keyframe.id,
      });
      uiError.value = "";
      selectObject(object.id);
      return true;
    } catch (err) {
      showStructureError(err, "添加对象失败，请稍后重试");
      return false;
    } finally {
      structureBusy.value = false;
    }
  }

  async function addObjectFromForm(): Promise<void> {
    const label = newLabel.value.trim().slice(0, 16);
    const tone = newTone.value || undefined;
    const ok = await addObjectAt(newKind.value, undefined, undefined, { label, tone });
    if (ok) newLabel.value = "";
  }

  function removeSelectedObject(): void {
    const current = scene.value;
    const object = selectedObject.value;
    if (!current || !object || structureBusy.value) return;
    const plan = planRemoveObject(current, object.id);
    if (!plan.ok) {
      uiError.value = plan.issues[0]?.message ?? "不能删除这个对象";
      return;
    }
    pendingDelete.value = { kind: "object", id: object.id, label: objectDisplay(object) };
  }

  async function performRemoveObject(objectId: string): Promise<void> {
    const current = scene.value;
    if (!current || structureBusy.value) return;
    const plan = planRemoveObject(current, objectId);
    if (!plan.ok) {
      uiError.value = plan.issues[0]?.message ?? "不能删除这个对象";
      return;
    }
    structureBusy.value = true;
    try {
      await commitStructure(plan.scene, {
        type: "remove-object",
        objectId,
      });
      uiError.value = "";
    } catch (err) {
      showStructureError(err, "删除对象失败，请稍后重试");
    } finally {
      structureBusy.value = false;
    }
  }

  function patchSelected(patch: Record<string, unknown>): void {
    const data = requireDoc();
    const object = selectedObject.value;
    if (!data || !object) return;
    if (updateObject(data.doc, object.id, patch, { origin: origin.value })) uiError.value = "";
  }

  function onLabelChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = input.value.trim().slice(0, 16);
    input.value = value;
    patchSelected({ label: value.length > 0 ? value : undefined });
  }

  function onToneChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    patchSelected({ tone: value || undefined });
  }

  function onLayerChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const object = selectedObject.value;
    if (!object) return;
    const raw = input.value.trim();
    if (raw === "") {
      input.value = "";
      patchSelected({ layer: undefined });
      return;
    }
    const value = Number(raw);
    if (!Number.isInteger(value) || value < -999 || value > 999) {
      input.value = object.layer === undefined ? "" : String(object.layer);
      uiError.value = "层级需要是 -999 到 999 之间的整数";
      return;
    }
    input.value = String(value);
    patchSelected({ layer: value });
  }

  function onRoleChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    patchSelected({ role: value });
  }

  function onSizeChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const object = actorObject.value;
    if (!object) return;
    const raw = input.value.trim();
    if (raw === "") {
      input.value = "";
      patchSelected({ size: undefined });
      return;
    }
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) {
      input.value = object.size === undefined ? "" : String(object.size);
      uiError.value = "尺寸需要是大于 0 的数字";
      return;
    }
    const rounded = round1(value);
    input.value = String(rounded);
    patchSelected({ size: rounded });
  }

  function onLabelTextChange(event: Event): void {
    const input = event.target as HTMLTextAreaElement;
    const object = labelObject.value;
    if (!object) return;
    const value = input.value.trim().slice(0, 80);
    if (value.length === 0) {
      input.value = object.text;
      uiError.value = "文字对象的内容不能为空";
      return;
    }
    input.value = value;
    patchSelected({ text: value });
  }

  function onShapeNumberChange(
    event: Event,
    field: "radius" | "innerRadius" | "outerRadius" | "angle" | "length" | "width",
  ): void {
    const input = event.target as HTMLInputElement;
    const object = shapeObject.value;
    if (!object) return;
    const current = shapeNumber(field);
    const value = Number(input.value);
    let message = "";
    let rounded = value;
    if (!Number.isFinite(value) || value <= 0) {
      message = "尺寸需要是大于 0 的数字";
    } else if (field === "angle" && value > 360) {
      message = "扇形角度需要在 0 到 360 之间";
    } else if (field === "innerRadius" && value >= (shapeNumber("outerRadius") ?? Infinity)) {
      message = "内半径必须小于外半径";
    } else if (field === "outerRadius" && value <= (shapeNumber("innerRadius") ?? 0)) {
      message = "外半径必须大于内半径";
    } else {
      rounded = round1(value);
    }
    if (message) {
      input.value = current === undefined ? "" : String(current);
      uiError.value = message;
      return;
    }
    input.value = String(rounded);
    patchSelected({ [field]: rounded });
  }

  function onLineArrowChange(event: Event): void {
    patchSelected({ arrow: (event.target as HTMLInputElement).checked });
  }

  // ---------- 姿态与过渡 ----------
  function onPoseXChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const data = requireDoc();
    const current = scene.value;
    const objectId = selectedObjectId.value;
    if (!data || !current || !objectId) return;
    const value = Number(input.value);
    if (!Number.isFinite(value)) {
      input.value = String(activePose.value?.x ?? 0);
      return;
    }
    const x = round1(clamp(value, 0, current.arena.width));
    input.value = String(x);
    setObjectState(data.doc, data.keyframeId, objectId, { x }, { origin: origin.value });
  }

  function onPoseYChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const data = requireDoc();
    const current = scene.value;
    const objectId = selectedObjectId.value;
    if (!data || !current || !objectId) return;
    const value = Number(input.value);
    if (!Number.isFinite(value)) {
      input.value = String(activePose.value?.y ?? 0);
      return;
    }
    const y = round1(clamp(value, 0, current.arena.height));
    input.value = String(y);
    setObjectState(data.doc, data.keyframeId, objectId, { y }, { origin: origin.value });
  }

  function onPoseRotationChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const data = requireDoc();
    const objectId = selectedObjectId.value;
    if (!data || !objectId) return;
    const value = Number(input.value);
    if (!Number.isFinite(value)) {
      input.value = String(activePose.value?.rotation ?? 0);
      return;
    }
    const rotation = round1(value);
    input.value = String(rotation);
    setObjectState(data.doc, data.keyframeId, objectId, { rotation }, { origin: origin.value });
  }

  function onVisibleChange(event: Event): void {
    const data = requireDoc();
    const objectId = selectedObjectId.value;
    if (!data || !objectId) return;
    setObjectState(
      data.doc,
      data.keyframeId,
      objectId,
      { visible: (event.target as HTMLInputElement).checked },
      { origin: origin.value },
    );
  }

  function onTransitionChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const data = requireDoc();
    const objectId = selectedObjectId.value;
    const k = selectedKeyframe.value;
    if (!data || !objectId || !k || !activeExplicitState.value) {
      select.value = transitionMode.value;
      return;
    }
    const value = select.value;
    if (value === "via") return;
    const transition: Transition = value === "linear"
      ? movementTransition([], activeTransition.value)
      : { mode: value as "hold" | "cut" };
    if (setTransition(data.doc, k.id, objectId, transition, { origin: origin.value })) uiError.value = "";
  }

  // ---------- 步骤 ----------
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

  function onStepTitleChange(event: Event, stepId: string, oldTitle: string): void {
    const input = event.target as HTMLInputElement;
    const value = input.value.trim().slice(0, 40);
    if (value.length === 0) {
      input.value = oldTitle;
      uiError.value = "步骤标题不能为空";
      return;
    }
    input.value = value;
    const data = requireDoc();
    if (data) updateStep(data.doc, stepId, { title: value }, { origin: origin.value });
  }

  function onStepDescriptionChange(event: Event, stepId: string): void {
    const input = event.target as HTMLTextAreaElement;
    const value = input.value.trim().slice(0, 240);
    input.value = value;
    const data = requireDoc();
    if (data) updateStep(data.doc, stepId, { description: value.length > 0 ? value : undefined }, { origin: origin.value });
  }

  async function onStepTimeChange(event: Event, stepId: string, index: number, oldAtMs: number): Promise<void> {
    const input = event.target as HTMLInputElement;
    const current = scene.value;
    if (!current || structureBusy.value) return;
    const value = Number(input.value);
    if (!Number.isFinite(value)) {
      input.value = String(oldAtMs);
      return;
    }
    const lower = index > 0 ? steps.value[index - 1]!.atMs : 0;
    const upper = index < steps.value.length - 1 ? steps.value[index + 1]!.atMs : getSceneDuration(current);
    const atMs = Math.round(clamp(value, lower, upper));
    input.value = String(atMs);
    const plan = planUpdateStep(current, stepId, { atMs });
    if (!plan.ok) {
      input.value = String(oldAtMs);
      uiError.value = `这个时间不可用：${plan.issues[0]?.message ?? "步骤顺序不正确"}`;
      return;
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
    } catch (err) {
      input.value = String(oldAtMs);
      showStructureError(err, "修改步骤时间失败，请稍后重试");
    } finally {
      structureBusy.value = false;
    }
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

  async function confirmDelete(): Promise<void> {
    const pending = pendingDelete.value;
    if (!pending) return;
    pendingDelete.value = null;
    if (pending.kind === "object") await performRemoveObject(pending.id);
    else if (pending.kind === "keyframe") {
      const keyframe = scene.value?.keyframes.find((item) => item.id === pending.id);
      if (!keyframe) {
        uiError.value = "这个关键帧已不存在";
        return;
      }
      await performRemoveKeyframe(keyframe);
    } else await performRemoveStep(pending.id);
  }

  async function duplicateSelectedObjects(): Promise<void> {
    const current = scene.value;
    if (!current || structureBusy.value) return;
    const keyframe = selectedKeyframe.value;
    if (!keyframe) return;
    const targets = selectedObjects.value;
    if (targets.length === 0) return;
    structureBusy.value = true;
    const createdIds: string[] = [];
    try {
      for (const object of targets) {
        const base = selection.frame.value?.poses[object.id];
        const sourceX = base?.x ?? current.arena.width / 2;
        const sourceY = base?.y ?? current.arena.height / 2;
        const copy = structuredClone(object);
        copy.id = newId(object.kind === "actor" ? "act" : object.kind === "shape" ? "shp" : "lbl");
        const pose = {
          ...(base ?? { rotation: 0 }),
          x: clamp(round1(sourceX + 12), 0, current.arena.width),
          y: clamp(round1(sourceY + 12), 0, current.arena.height),
          rotation: base?.rotation ?? 0,
          visible: true,
        };
        const plan = planAddObject(scene.value ?? current, copy, pose, { keyframeId: keyframe.id });
        if (!plan.ok) {
          uiError.value = `不能复制对象：${plan.issues[0]?.message ?? "场景未通过校验"}`;
          break;
        }
        await commitStructure(plan.scene, {
          type: "add-object",
          object: copy,
          pose,
          keyframeId: keyframe.id,
        });
        createdIds.push(copy.id);
      }
      if (createdIds.length > 0) {
        selectObjects(createdIds);
        uiError.value = "";
      }
    } catch (err) {
      showStructureError(err, "复制对象失败，请稍后重试");
    } finally {
      structureBusy.value = false;
    }
  }

  function nudgeSelectedObjects(deltaX: number, deltaY: number): void {
    const current = scene.value;
    const connection = room.room.value;
    const keyframe = selectedKeyframe.value;
    const frame = selection.frame.value;
    if (!current || !connection || !keyframe || structureBusy.value) return;
    if (selectedObjectIds.value.length === 0) return;
    const doc = connection.doc;
    doc.transact(
      () => {
        for (const id of selectedObjectIds.value) {
          const pose = frame?.poses[id];
          if (!pose) continue;
          const x = round1(clamp(pose.x + deltaX, 0, current.arena.width));
          const y = round1(clamp(pose.y + deltaY, 0, current.arena.height));
          if (x === pose.x && y === pose.y) continue;
          setObjectState(doc, keyframe.id, id, { x, y }, { origin: origin.value });
        }
      },
      origin.value,
    );
    uiError.value = "";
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
    newKind,
    newLabel,
    newTone,
    objectAddOpen,
    pendingDelete,
    cancelDelete,
    confirmDelete,
    onTitleChange,
    addNewKeyframe,
    removeCurrentKeyframe,
    onKeyframeTimeChange,
    commitKeyframeTimeChange,
    addObjectFromForm,
    addObjectAt,
    removeSelectedObject,
    patchSelected,
    onLabelChange,
    onToneChange,
    onLayerChange,
    onRoleChange,
    onSizeChange,
    onLabelTextChange,
    onShapeNumberChange,
    onLineArrowChange,
    onPoseXChange,
    onPoseYChange,
    onPoseRotationChange,
    onVisibleChange,
    onTransitionChange,
    duplicateSelectedObjects,
    nudgeSelectedObjects,
    addNewStep,
    onStepTitleChange,
    onStepDescriptionChange,
    onStepTimeChange,
    removeStepById,
    reorderSteps,
  };
}

export type EditorActions = ReturnType<typeof useEditorActions>;
