import { computed, ref } from "vue";
import type {
  Pose,
  SceneObject,
  SceneState,
  Tone,
  Transition,
  TransitionCurve,
  TransitionEasing,
} from "@xivstrat/diagram-core";
import {
  ACTOR_ROLES,
  DEFAULT_AOE_COLOR,
  DEFAULT_AOE_OPACITY,
  TRANSITION_CURVES,
  TRANSITION_EASINGS,
  effectiveLayer,
  resolveKeyframePoses,
} from "@xivstrat/diagram-core";
import {
  newId,
  planAddObject,
  planRemoveObject,
  setObjectState,
  setTransition,
  updateObject,
} from "@xivstrat/diagram-editor";
import {
  computeAlignPatches,
  computeDistributePatches,
  type AlignKind,
  type DistributeKind,
} from "../alignObjects";
import type { EditorActionDeps } from "./editorActionShared";
import type { KeyframeActions } from "./useKeyframeActions";
import { movementTransition } from "../pathGeometry";
import { objectDisplay } from "./editorLabels";
import { clamp, round1 } from "./utils";

export type ShapeNumberField =
  | "radius"
  | "innerRadius"
  | "outerRadius"
  | "angle"
  | "length"
  | "width"
  | "height"
  | "sides"
  | "count"
  | "spacing"
  | "spokes"
  | "spokeWidth";

export function isWaymarkKind(kind: string): boolean {
  return kind === "waymark" || kind.startsWith("waymark-");
}

/** 生成新建或预览用的素材对象模板，统一默认尺寸与语义配色。 */
export function buildAssetTemplate(
  kind: string,
  options: { id?: string; label?: string; tone?: Tone; layer?: number } = {},
): SceneObject {
  const objectId = options.id ?? newId("o");
  const label = options.label?.trim().slice(0, 16);
  const base = {
    id: objectId,
    ...(label ? { label } : {}),
    ...(options.layer !== undefined ? { layer: options.layer } : {}),
  };
  if ((ACTOR_ROLES as readonly string[]).includes(kind)) {
    const isBoss = kind === "boss" || kind === "enemy-level1";
    const isWaymark = isWaymarkKind(kind);
    const isMarker = kind === "marker";
    const defaultSize = isBoss ? 28 : isWaymark ? 18 : isMarker ? 10 : 20;
    const tone = options.tone ?? (isMarker ? "warning" : undefined);
    return {
      ...base,
      ...(tone ? { tone } : {}),
      kind: "actor",
      role: kind,
      size: defaultSize,
    };
  }
  const shapeColor = DEFAULT_AOE_COLOR;
  const shapeOpacity = DEFAULT_AOE_OPACITY;
  switch (kind) {
    case "circle":
      return { ...base, tone: options.tone ?? "danger", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "circle", radius: 60 };
    case "ring":
      return { ...base, tone: options.tone ?? "danger", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "ring", innerRadius: 40, outerRadius: 80 };
    case "sector":
      return { ...base, tone: options.tone ?? "danger", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "sector", radius: 75, angle: 90 };
    case "arc":
      return { ...base, tone: options.tone ?? "danger", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "arc", innerRadius: 40, outerRadius: 90, angle: 90 };
    case "rect":
      return { ...base, tone: options.tone ?? "danger", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "rect", width: 120, height: 120 };
    case "line":
      return { ...base, tone: options.tone ?? "info", color: "#0066ff", opacity: 50, kind: "shape", shape: "line", length: 110, width: 8, arrow: true };
    case "triangle":
      return { ...base, tone: options.tone ?? "danger", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "triangle", width: 120, height: 100 };
    case "right-triangle":
      return { ...base, tone: options.tone ?? "danger", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "triangle", width: 110, height: 110, right: true };
    case "polygon":
      return { ...base, tone: options.tone ?? "danger", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "polygon", radius: 65, sides: 6 };
    case "stack":
      return { ...base, tone: options.tone ?? "warning", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "stack", radius: 65, count: 1 };
    case "line-stack":
      return { ...base, tone: options.tone ?? "warning", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "line-stack", width: 80, height: 140 };
    case "knockback":
      return { ...base, tone: options.tone ?? "warning", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "knockback", radius: 110 };
    case "line-knockback":
      return { ...base, tone: options.tone ?? "warning", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "line-knockback", width: 120, height: 120 };
    case "line-knock-away":
      return { ...base, tone: options.tone ?? "warning", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "line-knock-away", width: 140, height: 120 };
    case "proximity":
      return { ...base, tone: options.tone ?? "info", color: "#bae3ff", opacity: shapeOpacity, kind: "shape", shape: "proximity", radius: 140 };
    case "tower":
      return { ...base, tone: options.tone ?? "info", color: "#bae3ff", opacity: shapeOpacity, kind: "shape", shape: "tower", radius: 36, count: 1 };
    case "eye":
      return { ...base, tone: options.tone ?? "danger", color: "#ff0000", opacity: 90, kind: "shape", shape: "eye", radius: 26 };
    case "exaflare":
      return { ...base, tone: options.tone ?? "danger", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "exaflare", radius: 36, length: 4, spacing: 55 };
    case "starburst":
      return { ...base, tone: options.tone ?? "danger", color: shapeColor, opacity: shapeOpacity, kind: "shape", shape: "starburst", radius: 140, spokes: 8, spokeWidth: 28 };
    case "rotate-cw":
      return { ...base, tone: options.tone ?? "warning", color: shapeColor, opacity: 50, kind: "shape", shape: "rotate", radius: 28, direction: "cw" };
    case "rotate-ccw":
      return { ...base, tone: options.tone ?? "info", color: "#0066ff", opacity: 50, kind: "shape", shape: "rotate", radius: 28, direction: "ccw" };
    default:
      return { ...base, ...(options.tone ? { tone: options.tone } : {}), kind: "label", text: "说明文字" };
  }
}

export function createAssetPreviewObject(kind: string): SceneObject {
  return buildAssetTemplate(kind, { id: "asset-preview" });
}

export function useObjectActions(
  deps: EditorActionDeps,
  ensureEditableKeyframeForEdit: KeyframeActions["ensureEditableKeyframeForEdit"],
) {
  const { room, selection, playback, pendingDelete, commitStructure, requireDoc } = deps;
  const { scene, uiError, structureBusy, origin, showStructureError } = room;
  const {
    selectedKeyframe,
    selectedObject,
    actorObject,
    labelObject,
    shapeObject,
    activePose,
    activeExplicitState,
    activeTransition,
    transitionMode,
    selectedObjectId,
    selectedObjectIds,
    selectedObjects,
    selectObject,
    selectObjects,
    shapeNumber,
  } = selection;

  const newKind = ref("any");
  const newLabel = ref("");
  const newTone = ref<Tone | "">("team-a");
  const objectAddOpen = ref(false);
  const poseClipboard = ref<Array<{ objectId: string; pose: Pose }> | null>(null);
  const hasPoseClipboard = computed(() => !!poseClipboard.value?.length);

  function buildObjectForKind(
    kind: string,
    options: { label?: string; tone?: Tone; layer?: number } = {},
  ): SceneObject {
    return buildAssetTemplate(kind, options);
  }

  async function addObjectAt(
    kind: string,
    x?: number,
    y?: number,
    options: { label?: string; tone?: Tone; layer?: number } = {},
  ): Promise<boolean> {
    if (structureBusy.value) return false;
    const before = scene.value;
    if (!before) return false;
    if (before.objects.length >= 200) {
      uiError.value = "对象数量已经达到上限 200";
      return false;
    }
    const target = await ensureEditableKeyframeForEdit();
    if (!target) return false;
    const current = target.scene;
    const topLayer = clamp(
      (current.objects.length > 0 ? Math.max(...current.objects.map(effectiveLayer)) : 0) + 1,
      -999,
      999,
    );
    const object = buildObjectForKind(kind, { ...options, layer: options.layer ?? topLayer });
    const pose: SceneState = {
      x: round1(clamp(x ?? current.arena.width / 2, 0, current.arena.width)),
      y: round1(clamp(y ?? current.arena.height / 2, 0, current.arena.height)),
    };
    const plan = planAddObject(current, object, pose, { keyframeId: target.keyframeId });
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
        keyframeId: target.keyframeId,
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

  function isObjectLocked(objectId: string): boolean {
    return !!scene.value?.objects.find((object) => object.id === objectId)?.locked;
  }

  function removeSelectedObject(): void {
    const current = scene.value;
    const object = selectedObject.value;
    if (!current || !object || structureBusy.value || object.locked) return;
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
    if (!data || !object || object.locked) return;
    if (updateObject(data.doc, object.id, patch, { origin: origin.value })) uiError.value = "";
  }

  function setObjectLabel(raw: string): string {
    const object = selectedObject.value;
    if (object?.locked) return object.label ?? "";
    const value = raw.trim().slice(0, 16);
    patchSelected({ label: value.length > 0 ? value : undefined });
    return value;
  }

  function onLabelChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = setObjectLabel(input.value);
  }

  function setObjectTone(value: string): void {
    patchSelected({ tone: value || undefined });
  }

  function onToneChange(event: Event): void {
    setObjectTone((event.target as HTMLSelectElement).value);
  }

  function setObjectLayer(raw: string): string | null {
    const object = selectedObject.value;
    if (!object) return null;
    if (object.locked) return object.layer === undefined ? "" : String(object.layer);
    const trimmed = raw.trim();
    if (trimmed === "") {
      patchSelected({ layer: undefined });
      return "";
    }
    const value = Number(trimmed);
    if (!Number.isInteger(value) || value < -999 || value > 999) {
      uiError.value = "层级需要是 -999 到 999 之间的整数";
      return object.layer === undefined ? "" : String(object.layer);
    }
    patchSelected({ layer: value });
    return String(value);
  }

  function onLayerChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const next = setObjectLayer(input.value);
    if (next !== null) input.value = next;
  }

  function setActorRole(value: string): void {
    patchSelected({ role: value });
  }

  function onRoleChange(event: Event): void {
    setActorRole((event.target as HTMLSelectElement).value);
  }

  function setActorSize(raw: string): string | null {
    const object = actorObject.value;
    if (!object) return null;
    if (object.locked) return object.size === undefined ? "" : String(object.size);
    const trimmed = raw.trim();
    if (trimmed === "") {
      patchSelected({ size: undefined });
      return "";
    }
    const value = Number(trimmed);
    if (!Number.isFinite(value) || value <= 0) {
      uiError.value = "尺寸需要是大于 0 的数字";
      return object.size === undefined ? "" : String(object.size);
    }
    const rounded = round1(value);
    patchSelected({ size: rounded });
    return String(rounded);
  }

  function onSizeChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const next = setActorSize(input.value);
    if (next !== null) input.value = next;
  }

  function setLabelText(raw: string): string | null {
    const object = labelObject.value;
    if (!object) return null;
    if (object.locked) return object.text;
    const value = raw.trim().slice(0, 80);
    if (value.length === 0) {
      uiError.value = "文字对象的内容不能为空";
      return object.text;
    }
    patchSelected({ text: value });
    return value;
  }

  function onLabelTextChange(event: Event): void {
    const input = event.target as HTMLTextAreaElement;
    const next = setLabelText(input.value);
    if (next !== null) input.value = next;
  }

  function setShapeNumber(field: ShapeNumberField, raw: string): string | null {
    const object = shapeObject.value;
    if (!object) return null;
    const current = shapeNumber(field);
    if (object.locked) return current === undefined ? "" : String(current);
    const value = Number(raw);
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
    } else if (field === "sides") {
      rounded = clamp(Math.round(value), 3, 12);
    } else if (field === "count") {
      rounded = clamp(Math.round(value), 1, 4);
    } else if (field === "spokes") {
      rounded = clamp(Math.round(value), 3, 16);
    } else if (field === "spacing") {
      rounded = clamp(round1(value), 20, 200);
    } else if (field === "length" && object.shape === "exaflare") {
      rounded = clamp(Math.round(value), 1, 12);
    } else {
      rounded = round1(value);
    }
    if (message) {
      uiError.value = message;
      return current === undefined ? "" : String(current);
    }
    patchSelected({ [field]: rounded });
    return String(rounded);
  }

  function onShapeNumberChange(event: Event, field: ShapeNumberField): void {
    const input = event.target as HTMLInputElement;
    const next = setShapeNumber(field, input.value);
    if (next !== null) input.value = next;
  }

  function setShapeColor(raw: string): boolean {
    const object = shapeObject.value;
    if (!object || object.locked) return false;
    const color = raw.trim().toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(color)) return false;
    patchSelected({ color });
    return true;
  }

  function setShapeOpacity(raw: string): string | null {
    const object = shapeObject.value;
    if (!object) return null;
    const current = object.opacity ?? DEFAULT_AOE_OPACITY;
    if (object.locked) return String(current);
    const trimmed = raw.trim();
    if (trimmed === "") {
      patchSelected({ opacity: undefined });
      return "";
    }
    const value = Number(trimmed);
    if (!Number.isFinite(value)) return String(current);
    const opacity = round1(clamp(value, 0, 100));
    patchSelected({ opacity });
    return String(opacity);
  }

  function setShapeHollow(checked: boolean): void {
    if (!shapeObject.value || shapeObject.value.locked) return;
    patchSelected({ hollow: checked ? true : undefined });
  }

  function onShapeHollowChange(event: Event): void {
    setShapeHollow((event.target as HTMLInputElement).checked);
  }

  function setShapeFlag(field: "right" | "invert", checked: boolean): void {
    const object = shapeObject.value;
    if (!object || object.locked) return;
    if (field === "right" && object.shape !== "triangle") return;
    if (field === "invert" && object.shape !== "eye") return;
    patchSelected({ [field]: checked ? true : undefined });
  }

  function onTriangleRightChange(event: Event): void {
    setShapeFlag("right", (event.target as HTMLInputElement).checked);
  }

  function onEyeInvertChange(event: Event): void {
    setShapeFlag("invert", (event.target as HTMLInputElement).checked);
  }

  function setRotateDirection(direction: "cw" | "ccw"): void {
    const object = shapeObject.value;
    if (!object || object.locked || object.shape !== "rotate") return;
    patchSelected({ direction });
  }

  function onRotateDirectionChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (value === "cw" || value === "ccw") setRotateDirection(value);
  }

  function setLineArrow(checked: boolean): void {
    patchSelected({ arrow: checked });
  }

  function onLineArrowChange(event: Event): void {
    setLineArrow((event.target as HTMLInputElement).checked);
  }

  // ---------- 姿态与过渡 ----------
  function applyPosePatch(objectId: string, patch: Partial<SceneState>): void {
    if (isObjectLocked(objectId)) return;
    if (playback.playing.value) playback.pause();
    if (playback.isBetweenKeyframes.value) {
      void ensureEditableKeyframeForEdit({ initialStateOverrides: { [objectId]: patch } });
      return;
    }
    const data = requireDoc();
    if (!data) return;
    setObjectState(data.doc, data.keyframeId, objectId, patch, { origin: origin.value });
  }

  function setPoseX(raw: string): string | null {
    const current = scene.value;
    const objectId = selectedObjectId.value;
    if (!current || !objectId) return null;
    const value = Number(raw);
    const fallback = playback.displayFrame.value?.poses[objectId]?.x ?? activePose.value?.x ?? 0;
    if (isObjectLocked(objectId) || !Number.isFinite(value)) return String(fallback);
    const x = round1(clamp(value, 0, current.arena.width));
    applyPosePatch(objectId, { x });
    return String(x);
  }

  function onPoseXChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const next = setPoseX(input.value);
    if (next !== null) input.value = next;
  }

  function setPoseY(raw: string): string | null {
    const current = scene.value;
    const objectId = selectedObjectId.value;
    if (!current || !objectId) return null;
    const value = Number(raw);
    const fallback = playback.displayFrame.value?.poses[objectId]?.y ?? activePose.value?.y ?? 0;
    if (isObjectLocked(objectId) || !Number.isFinite(value)) return String(fallback);
    const y = round1(clamp(value, 0, current.arena.height));
    applyPosePatch(objectId, { y });
    return String(y);
  }

  function onPoseYChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const next = setPoseY(input.value);
    if (next !== null) input.value = next;
  }

  function setPoseRotation(raw: string): string | null {
    const objectId = selectedObjectId.value;
    if (!objectId) return null;
    const value = Number(raw);
    const fallback = playback.displayFrame.value?.poses[objectId]?.rotation ?? activePose.value?.rotation ?? 0;
    if (isObjectLocked(objectId) || !Number.isFinite(value)) return String(fallback);
    const rotation = round1(value);
    applyPosePatch(objectId, { rotation });
    return String(rotation);
  }

  function onPoseRotationChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const next = setPoseRotation(input.value);
    if (next !== null) input.value = next;
  }

  function setVisible(checked: boolean): void {
    const objectId = selectedObjectId.value;
    if (!objectId) return;
    applyPosePatch(objectId, { visible: checked });
  }

  function onVisibleChange(event: Event): void {
    setVisible((event.target as HTMLInputElement).checked);
  }

  function setTransitionMode(value: string): string {
    const data = requireDoc();
    const objectId = selectedObjectId.value;
    const k = selectedKeyframe.value;
    if (!data || !objectId || !k || !activeExplicitState.value || isObjectLocked(objectId)) return transitionMode.value;
    if (value === "via") return transitionMode.value;
    const transition: Transition = value === "linear"
      ? movementTransition([], activeTransition.value)
      : { mode: value as "hold" | "cut" };
    if (setTransition(data.doc, k.id, objectId, transition, { origin: origin.value })) uiError.value = "";
    return value;
  }

  function onTransitionChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    select.value = setTransitionMode(select.value);
  }

  function setTransitionCurve(value: string): string {
    const data = requireDoc();
    const objectId = selectedObjectId.value;
    const k = selectedKeyframe.value;
    const previous = activeTransition.value;
    if (!data || !objectId || !k || !activeExplicitState.value || isObjectLocked(objectId) || !previous || previous.mode !== "via") {
      return previous?.curve ?? "polyline";
    }
    if (!(TRANSITION_CURVES as readonly string[]).includes(value)) return previous.curve ?? "polyline";
    const curve = value as TransitionCurve;
    const transition: Transition = { ...previous };
    if (curve === "smooth") transition.curve = "smooth";
    else delete transition.curve;
    if (setTransition(data.doc, k.id, objectId, transition, { origin: origin.value })) uiError.value = "";
    return curve;
  }

  function onTransitionCurveChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    select.value = setTransitionCurve(select.value);
  }

  function setTransitionEasing(value: string): string {
    const data = requireDoc();
    const objectId = selectedObjectId.value;
    const k = selectedKeyframe.value;
    const previous = activeTransition.value;
    if (
      !data || !objectId || !k || !activeExplicitState.value || isObjectLocked(objectId) ||
      !previous || (previous.mode !== "linear" && previous.mode !== "via")
    ) {
      return previous?.easing ?? "linear";
    }
    if (!(TRANSITION_EASINGS as readonly string[]).includes(value)) return previous.easing ?? "linear";
    const easing = value as TransitionEasing;
    const transition: Transition = { ...previous };
    if (easing !== "linear") transition.easing = easing;
    else delete transition.easing;
    if (setTransition(data.doc, k.id, objectId, transition, { origin: origin.value })) uiError.value = "";
    return easing;
  }

  function onTransitionEasingChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    select.value = setTransitionEasing(select.value);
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
        delete copy.locked;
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

  function applyBatchPoseOverrides(overrides: Record<string, Partial<SceneState>>): boolean {
    if (Object.keys(overrides).length === 0) return false;
    if (playback.playing.value) playback.pause();
    if (playback.isBetweenKeyframes.value) {
      void ensureEditableKeyframeForEdit({ initialStateOverrides: overrides });
      return true;
    }
    const connection = room.room.value;
    const keyframe = selectedKeyframe.value;
    if (!connection || !keyframe || structureBusy.value) return false;
    const doc = connection.doc;
    room.stopCapturing();
    doc.transact(
      () => {
        for (const [id, patch] of Object.entries(overrides)) {
          setObjectState(doc, keyframe.id, id, patch, { origin: origin.value });
        }
      },
      origin.value,
    );
    room.stopCapturing();
    uiError.value = "";
    return true;
  }

  function selectAllVisibleObjects(): void {
    const liveFrame = playback.displayFrame.value;
    if (!liveFrame) return;
    const ids = selection.objects.value
      .filter((object) => !object.locked && liveFrame.poses[object.id]?.visible)
      .map((object) => object.id);
    if (ids.length > 0) selectObjects(ids);
  }

  function toggleSelectedVisibility(): boolean {
    const liveFrame = playback.displayFrame.value;
    const unlocked = selectedObjects.value.filter((object) => !object.locked);
    if (!liveFrame || unlocked.length === 0) return false;
    const primary = unlocked.find((item) => item.id === selectedObjectId.value) ?? unlocked[0]!;
    const currentVisible = liveFrame.poses[primary.id]?.visible ?? true;
    const nextVisible = !currentVisible;
    const overrides: Record<string, Partial<SceneState>> = {};
    for (const object of unlocked) {
      overrides[object.id] = { visible: nextVisible };
    }
    return applyBatchPoseOverrides(overrides);
  }

  function adjustSelectedLayer(direction: "front" | "forward" | "backward" | "back"): boolean {
    const current = scene.value;
    const connection = room.room.value;
    const unlocked = selectedObjects.value.filter((object) => !object.locked);
    if (!current || !connection || unlocked.length === 0) return false;
    const selectedSet = new Set(unlocked.map((object) => object.id));
    const others = current.objects.filter((object) => !selectedSet.has(object.id));
    const patches = new Map<string, number>();

    if (direction === "front") {
      const target = clamp(
        (others.length > 0 ? Math.max(...others.map(effectiveLayer)) : 0) + 1,
        -999,
        999,
      );
      for (const object of unlocked) patches.set(object.id, target);
    } else if (direction === "back") {
      const target = clamp(
        (others.length > 0 ? Math.min(...others.map(effectiveLayer)) : 0) - 1,
        -999,
        999,
      );
      for (const object of unlocked) patches.set(object.id, target);
    } else {
      const delta = direction === "forward" ? 1 : -1;
      for (const object of unlocked) {
        patches.set(object.id, clamp(effectiveLayer(object) + delta, -999, 999));
      }
    }

    const doc = connection.doc;
    room.stopCapturing();
    doc.transact(
      () => {
        for (const [id, layer] of patches.entries()) {
          updateObject(doc, id, { layer }, { origin: origin.value });
        }
      },
      origin.value,
    );
    room.stopCapturing();
    uiError.value = "";
    return true;
  }

  function alignSelectedObjects(kind: AlignKind): boolean {
    const current = scene.value;
    const liveFrame = playback.displayFrame.value;
    if (!current || !liveFrame) return false;
    const items = selectedObjects.value
      .filter((object) => !object.locked)
      .map((object) => {
        const pose = liveFrame.poses[object.id];
        return pose ? { id: object.id, x: pose.x, y: pose.y } : null;
      })
      .filter((item): item is { id: string; x: number; y: number } => item !== null);
    if (items.length < 2) return false;
    const rawPatches = computeAlignPatches(items, kind);
    const overrides: Record<string, Partial<SceneState>> = {};
    for (const [id, patch] of Object.entries(rawPatches)) {
      overrides[id] = {
        ...(patch.x !== undefined ? { x: round1(clamp(patch.x, 0, current.arena.width)) } : {}),
        ...(patch.y !== undefined ? { y: round1(clamp(patch.y, 0, current.arena.height)) } : {}),
      };
    }
    return applyBatchPoseOverrides(overrides);
  }

  function distributeSelectedObjects(kind: DistributeKind): boolean {
    const current = scene.value;
    const liveFrame = playback.displayFrame.value;
    if (!current || !liveFrame) return false;
    const items = selectedObjects.value
      .filter((object) => !object.locked)
      .map((object) => {
        const pose = liveFrame.poses[object.id];
        return pose ? { id: object.id, x: pose.x, y: pose.y } : null;
      })
      .filter((item): item is { id: string; x: number; y: number } => item !== null);
    if (items.length < 3) return false;
    const rawPatches = computeDistributePatches(items, kind);
    const overrides: Record<string, Partial<SceneState>> = {};
    for (const [id, patch] of Object.entries(rawPatches)) {
      overrides[id] = {
        ...(patch.x !== undefined ? { x: round1(clamp(patch.x, 0, current.arena.width)) } : {}),
        ...(patch.y !== undefined ? { y: round1(clamp(patch.y, 0, current.arena.height)) } : {}),
      };
    }
    return applyBatchPoseOverrides(overrides);
  }

  function resetSelectedToPreviousKeyframe(): boolean {
    const current = scene.value;
    const keyframe = selectedKeyframe.value;
    if (!current || !keyframe || playback.playing.value || playback.isBetweenKeyframes.value) return false;
    const index = current.keyframes.findIndex((item) => item.id === keyframe.id);
    if (index <= 0) return false;
    const prevPoses = resolveKeyframePoses(current)[index - 1];
    if (!prevPoses) return false;
    const overrides: Record<string, Partial<SceneState>> = {};
    for (const id of selectedObjectIds.value) {
      if (isObjectLocked(id)) continue;
      const pose = prevPoses[id];
      if (!pose) continue;
      overrides[id] = {
        x: round1(clamp(pose.x, 0, current.arena.width)),
        y: round1(clamp(pose.y, 0, current.arena.height)),
        rotation: round1(pose.rotation),
        visible: pose.visible,
      };
    }
    return applyBatchPoseOverrides(overrides);
  }

  function copySelectedPoses(): number {
    const liveFrame = playback.displayFrame.value;
    if (!liveFrame || selectedObjectIds.value.length === 0) return 0;
    const entries: Array<{ objectId: string; pose: Pose }> = [];
    for (const id of selectedObjectIds.value) {
      const pose = liveFrame.poses[id];
      if (pose) entries.push({ objectId: id, pose: { ...pose } });
    }
    if (entries.length === 0) return 0;
    poseClipboard.value = entries;
    return entries.length;
  }

  function pastePoses(): boolean {
    const clip = poseClipboard.value;
    const current = scene.value;
    if (!clip || clip.length === 0 || !current) return false;
    const aliveIds = new Set(current.objects.map((object) => object.id));
    const overrides: Record<string, Partial<SceneState>> = {};
    if (clip.length === 1 && selectedObjectIds.value.length === 1) {
      const targetId = selectedObjectIds.value[0]!;
      if (aliveIds.has(targetId) && !isObjectLocked(targetId)) {
        const pose = clip[0]!.pose;
        overrides[targetId] = {
          x: round1(clamp(pose.x, 0, current.arena.width)),
          y: round1(clamp(pose.y, 0, current.arena.height)),
          rotation: round1(pose.rotation),
          visible: pose.visible,
        };
      }
    } else {
      for (const { objectId, pose } of clip) {
        if (!aliveIds.has(objectId) || isObjectLocked(objectId)) continue;
        overrides[objectId] = {
          x: round1(clamp(pose.x, 0, current.arena.width)),
          y: round1(clamp(pose.y, 0, current.arena.height)),
          rotation: round1(pose.rotation),
          visible: pose.visible,
        };
      }
    }
    return applyBatchPoseOverrides(overrides);
  }

  function getGroupMemberIds(groupName: string): string[] {
    return (scene.value?.objects ?? [])
      .filter((object) => object.group === groupName)
      .map((object) => object.id);
  }

  function nextGroupName(): string {
    const used = new Set(
      (scene.value?.objects ?? [])
        .map((object) => object.group)
        .filter((name): name is string => !!name),
    );
    let idx = 1;
    while (used.has(`编组 ${idx}`)) idx += 1;
    return `编组 ${idx}`.slice(0, 24);
  }

  /** 按最终的成员归属计算，清理只剩 1 个成员的孤立编组。 */
  function collectOrphanCleanupIds(
    assignments: Map<string, string | undefined>,
    affectedGroups: Set<string>,
  ): string[] {
    const cleanupIds: string[] = [];
    for (const groupName of affectedGroups) {
      const remaining: string[] = [];
      for (const object of scene.value?.objects ?? []) {
        const nextGroup = assignments.has(object.id) ? assignments.get(object.id) : object.group;
        if (nextGroup === groupName) remaining.push(object.id);
      }
      if (remaining.length === 1) cleanupIds.push(remaining[0]!);
    }
    return cleanupIds;
  }

  function groupSelectedObjects(customName?: string): string | null {
    const connection = room.room.value;
    const current = scene.value;
    if (!connection || !current || structureBusy.value) return null;
    if (selectedObjectIds.value.length < 2) return null;
    const rawName = (customName ?? "").trim();
    const name = (rawName || nextGroupName()).slice(0, 24);
    const assignments = new Map<string, string | undefined>();
    const affectedOldGroups = new Set<string>();
    for (const object of selectedObjects.value) {
      if (object.group && object.group !== name) affectedOldGroups.add(object.group);
      assignments.set(object.id, name);
    }
    for (const orphanId of collectOrphanCleanupIds(assignments, affectedOldGroups)) {
      assignments.set(orphanId, undefined);
    }
    const doc = connection.doc;
    room.stopCapturing();
    doc.transact(
      () => {
        for (const [id, group] of assignments.entries()) {
          updateObject(doc, id, { group }, { origin: origin.value });
        }
      },
      origin.value,
    );
    room.stopCapturing();
    uiError.value = "";
    return name;
  }

  function ungroupSelectedObjects(): boolean {
    const connection = room.room.value;
    if (!connection || structureBusy.value) return false;
    const assignments = new Map<string, string | undefined>();
    const affectedGroups = new Set<string>();
    for (const object of selectedObjects.value) {
      if (!object.group) continue;
      affectedGroups.add(object.group);
      assignments.set(object.id, undefined);
    }
    if (assignments.size === 0) return false;
    for (const orphanId of collectOrphanCleanupIds(assignments, affectedGroups)) {
      assignments.set(orphanId, undefined);
    }
    const doc = connection.doc;
    room.stopCapturing();
    doc.transact(
      () => {
        for (const [id, group] of assignments.entries()) {
          updateObject(doc, id, { group }, { origin: origin.value });
        }
      },
      origin.value,
    );
    room.stopCapturing();
    uiError.value = "";
    return true;
  }

  function ungroupByName(groupName: string): boolean {
    const connection = room.room.value;
    if (!connection || structureBusy.value || !groupName) return false;
    const memberIds = getGroupMemberIds(groupName);
    if (memberIds.length === 0) return false;
    const doc = connection.doc;
    room.stopCapturing();
    doc.transact(
      () => {
        for (const id of memberIds) {
          updateObject(doc, id, { group: undefined }, { origin: origin.value });
        }
      },
      origin.value,
    );
    room.stopCapturing();
    uiError.value = "";
    return true;
  }

  function renameGroup(oldName: string, rawNewName: string): string | null {
    const connection = room.room.value;
    const current = scene.value;
    if (!connection || !current || structureBusy.value || !oldName) return null;
    const nextName = rawNewName.trim().slice(0, 24);
    if (!nextName) {
      uiError.value = "编组名称不能为空";
      return null;
    }
    if (nextName === oldName) return oldName;
    const hasConflict = current.objects.some((object) => object.group === nextName);
    if (hasConflict) {
      uiError.value = `已存在同名编组「${nextName}」`;
      return null;
    }
    const memberIds = getGroupMemberIds(oldName);
    if (memberIds.length === 0) return null;
    const doc = connection.doc;
    room.stopCapturing();
    doc.transact(
      () => {
        for (const id of memberIds) {
          updateObject(doc, id, { group: nextName }, { origin: origin.value });
        }
      },
      origin.value,
    );
    room.stopCapturing();
    uiError.value = "";
    return nextName;
  }

  function selectGroup(
    groupName: string,
    options: { additive?: boolean; primaryId?: string } = {},
  ): void {
    const memberIds = getGroupMemberIds(groupName);
    if (memberIds.length === 0) return;
    const ordered =
      options.primaryId && memberIds.includes(options.primaryId)
        ? [...memberIds.filter((id) => id !== options.primaryId), options.primaryId]
        : memberIds;
    selectObjects(ordered, { additive: options.additive });
  }

  function setObjectsLocked(ids: readonly string[], locked: boolean): boolean {
    const connection = room.room.value;
    const current = scene.value;
    if (!connection || !current || structureBusy.value) return false;
    const aliveSet = new Set(current.objects.map((object) => object.id));
    const targets = [...new Set(ids)].filter((id) => aliveSet.has(id));
    if (targets.length === 0) return false;
    const doc = connection.doc;
    room.stopCapturing();
    doc.transact(
      () => {
        for (const id of targets) {
          updateObject(doc, id, { locked: locked ? true : undefined }, { origin: origin.value });
        }
      },
      origin.value,
    );
    room.stopCapturing();
    uiError.value = "";
    return true;
  }

  function toggleObjectLock(objectId: string): boolean {
    const object = scene.value?.objects.find((item) => item.id === objectId);
    if (!object) return false;
    return setObjectsLocked([objectId], !object.locked);
  }

  function toggleSelectedLock(): boolean {
    const targets = selectedObjects.value;
    if (targets.length === 0) return false;
    const shouldLock = targets.some((object) => !object.locked);
    return setObjectsLocked(targets.map((object) => object.id), shouldLock);
  }

  function toggleGroupLock(groupName: string): boolean {
    const members = (scene.value?.objects ?? []).filter((object) => object.group === groupName);
    if (members.length === 0) return false;
    const shouldLock = members.some((object) => !object.locked);
    return setObjectsLocked(members.map((object) => object.id), shouldLock);
  }

  function toggleObjectVisibility(objectId: string): boolean {
    const object = scene.value?.objects.find((item) => item.id === objectId);
    const liveFrame = playback.displayFrame.value;
    if (!object || object.locked || structureBusy.value || !liveFrame) return false;
    const currentVisible = liveFrame.poses[objectId]?.visible ?? true;
    applyPosePatch(objectId, { visible: !currentVisible });
    return true;
  }

  function toggleGroupVisibility(groupName: string): boolean {
    const liveFrame = playback.displayFrame.value;
    const memberIds = getGroupMemberIds(groupName).filter((id) => !isObjectLocked(id));
    if (!liveFrame || memberIds.length === 0) return false;
    const anyVisible = memberIds.some((id) => liveFrame.poses[id]?.visible ?? true);
    const nextVisible = !anyVisible;
    const overrides: Record<string, Partial<SceneState>> = {};
    for (const id of memberIds) overrides[id] = { visible: nextVisible };
    return applyBatchPoseOverrides(overrides);
  }

  function setSelectedObjectGroup(raw: string): string {
    const connection = room.room.value;
    const object = selectedObject.value;
    if (!connection || !object) return "";
    if (object.locked) return object.group ?? "";
    const nextName = raw.trim().slice(0, 24);
    const nextGroup = nextName.length > 0 ? nextName : undefined;
    if (nextGroup === object.group) return nextName;
    const assignments = new Map<string, string | undefined>([[object.id, nextGroup]]);
    const affectedOldGroups = new Set<string>();
    if (object.group) affectedOldGroups.add(object.group);
    for (const orphanId of collectOrphanCleanupIds(assignments, affectedOldGroups)) {
      assignments.set(orphanId, undefined);
    }
    const doc = connection.doc;
    room.stopCapturing();
    doc.transact(
      () => {
        for (const [id, group] of assignments.entries()) {
          updateObject(doc, id, { group }, { origin: origin.value });
        }
      },
      origin.value,
    );
    room.stopCapturing();
    uiError.value = "";
    return nextName;
  }

  function nudgeSelectedObjects(deltaX: number, deltaY: number): void {
    const current = scene.value;
    if (playback.playing.value) playback.pause();
    const liveFrame = playback.displayFrame.value;
    if (!current || !liveFrame || selectedObjectIds.value.length === 0) return;
    const overrides: Record<string, Partial<SceneState>> = {};
    for (const id of selectedObjectIds.value) {
      if (isObjectLocked(id)) continue;
      const pose = liveFrame.poses[id];
      if (!pose) continue;
      const x = round1(clamp(pose.x + deltaX, 0, current.arena.width));
      const y = round1(clamp(pose.y + deltaY, 0, current.arena.height));
      if (x === pose.x && y === pose.y) continue;
      overrides[id] = { x, y };
    }
    applyBatchPoseOverrides(overrides);
  }

  return {
    newKind,
    newLabel,
    newTone,
    objectAddOpen,
    addObjectFromForm,
    addObjectAt,
    removeSelectedObject,
    performRemoveObject,
    patchSelected,
    setObjectLabel,
    onLabelChange,
    setObjectTone,
    onToneChange,
    setObjectLayer,
    onLayerChange,
    setActorRole,
    onRoleChange,
    setActorSize,
    onSizeChange,
    setLabelText,
    onLabelTextChange,
    setShapeNumber,
    onShapeNumberChange,
    setShapeColor,
    setShapeOpacity,
    setShapeHollow,
    onShapeHollowChange,
    setShapeFlag,
    onTriangleRightChange,
    onEyeInvertChange,
    setRotateDirection,
    onRotateDirectionChange,
    setLineArrow,
    onLineArrowChange,
    setPoseX,
    onPoseXChange,
    setPoseY,
    onPoseYChange,
    setPoseRotation,
    onPoseRotationChange,
    setVisible,
    onVisibleChange,
    setTransitionMode,
    onTransitionChange,
    setTransitionCurve,
    onTransitionCurveChange,
    setTransitionEasing,
    onTransitionEasingChange,
    duplicateSelectedObjects,
    selectAllVisibleObjects,
    toggleSelectedVisibility,
    adjustSelectedLayer,
    alignSelectedObjects,
    distributeSelectedObjects,
    resetSelectedToPreviousKeyframe,
    poseClipboard,
    hasPoseClipboard,
    copySelectedPoses,
    pastePoses,
    groupSelectedObjects,
    ungroupSelectedObjects,
    ungroupByName,
    renameGroup,
    selectGroup,
    toggleObjectVisibility,
    toggleGroupVisibility,
    setObjectsLocked,
    toggleObjectLock,
    toggleSelectedLock,
    toggleGroupLock,
    setSelectedObjectGroup,
    nudgeSelectedObjects,
  };
}
