<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import type { Scene, SceneObject, SceneState, Tone, Transition } from "@xivstrat/diagram-core";
import { SCENE_VERSION, TONES, getSceneDuration, renderSceneSvg, sampleScene, validateScene } from "@xivstrat/diagram-core";
import type { Issue } from "@xivstrat/diagram-core";
import {
  createUndoManager,
  newId,
  planAddKeyframe,
  planAddObject,
  planAddStep,
  planKeyframeTime,
  planRemoveKeyframe,
  planRemoveObject,
  planUpdateStep,
  planRemoveStep,
  readScene,
  replaceScene,
  setObjectState,
  setSceneTitle,
  setTransition,
  updateObject,
  updateStep,
} from "@xivstrat/diagram-editor";
import type { Step } from "@xivstrat/diagram-core";
import type { UndoManager } from "yjs";
import { ApiError, applyStructure, getScene, verifyEditToken } from "../api";
import { navigate, parseHashToken } from "../navigation";
import {
  connectRoom,
  readMembers,
  setLocalAwareness,
  type MemberInfo,
  type RoomConnection,
} from "../realtime";
import {
  getEditToken,
  getManageToken,
  getName,
  saveEditToken,
  setName,
} from "../storage";

type NewKind = "player" | "boss" | "waymark" | "marker" | "circle" | "ring" | "sector" | "line" | "label";

const props = defineProps<{ id: string }>();

const fatalError = ref("");
const loadingStage = ref("正在验证编辑链接…");
const ready = ref(false);
const connection = ref<"connecting" | "connected">("connecting");
const synced = ref(false);
// 场景对象来自校验后的普通 JS 对象；用浅层 ref 避免 Vue 深度代理干扰 Yjs 与撤销记录。
const scene = shallowRef<Scene | null>(null);
const issues = ref<Issue[]>([]);
const uiError = ref("");
const editToken = ref("");
const manageToken = ref("");
const members = ref<MemberInfo[]>([]);
const selfName = ref(getName());
const copyNotice = ref("");
const selectedKeyframeId = ref("");
const selectedObjectId = ref("");
const canUndo = ref(false);
const canRedo = ref(false);
const dragging = ref(false);
const structureBusy = ref(false);
const validatedVersion = ref<number | null>(null);
const savedAt = ref("");
const draftRaw = ref<unknown>(null);
const pendingSelectKeyframeId = ref("");

const newKind = ref<NewKind>("player");
const newLabel = ref("");
const newTone = ref<Tone | "">("team-a");
const objectAddOpen = ref(false);

let room: RoomConnection | null = null;
let undoManager: UndoManager | null = null;
let origin: object = { id: "local" };
let copyTimer = 0;
let metaTimer = 0;
let dragMoved = false;
let dragStart = { x: 0, y: 0 };

const selectedKeyframe = computed(() => {
  const current = scene.value;
  if (!current) return null;
  return current.keyframes.find((keyframe) => keyframe.id === selectedKeyframeId.value) ?? null;
});

const sortedKeyframes = computed(() => {
  const current = scene.value;
  if (!current) return [];
  return [...current.keyframes].sort((a, b) => a.atMs - b.atMs);
});

const isFirstKeyframe = computed(() => {
  const k = selectedKeyframe.value;
  return !!k && sortedKeyframes.value[0]?.id === k.id;
});

const objects = computed(() => scene.value?.objects ?? []);

const steps = computed(() => scene.value?.steps ?? []);

const selectedObject = computed(() => {
  const current = scene.value;
  if (!current) return null;
  return current.objects.find((object) => object.id === selectedObjectId.value) ?? null;
});

const actorObject = computed(() => {
  const object = selectedObject.value;
  return object && object.kind === "actor" ? object : null;
});

const labelObject = computed(() => {
  const object = selectedObject.value;
  return object && object.kind === "label" ? object : null;
});

const shapeObject = computed(() => {
  const object = selectedObject.value;
  return object && object.kind === "shape" ? object : null;
});

const frame = computed(() => {
  if (!scene.value) return null;
  return sampleScene(scene.value, selectedKeyframe.value?.atMs ?? 0);
});

const activePose = computed(() => {
  if (!frame.value || !selectedObjectId.value) return null;
  return frame.value.poses[selectedObjectId.value] ?? null;
});

const activeExplicitState = computed(() => {
  const k = selectedKeyframe.value;
  if (!k || !selectedObjectId.value) return null;
  return k.states[selectedObjectId.value] ?? null;
});

const activeTransition = computed(() => {
  const k = selectedKeyframe.value;
  if (!k || !selectedObjectId.value) return null;
  return k.transitions?.[selectedObjectId.value] ?? null;
});

const transitionMode = computed(() => activeTransition.value?.mode ?? "hold");
const canEditTransition = computed(
  () => !!selectedKeyframe.value && !isFirstKeyframe.value && !!activeExplicitState.value,
);

const readUrl = computed(() => `${window.location.origin}/s/${props.id}`);
const editUrl = computed(() => `${window.location.origin}/e/${props.id}#${editToken.value}`);
const manageUrl = computed(() =>
  manageToken.value ? `${window.location.origin}/m/${props.id}#${manageToken.value}` : "",
);
const agentSkillUrl = computed(() => `${window.location.origin}/api/agent/skill`);
const agentApiUrl = computed(() => `${window.location.origin}/api/scenes/${props.id}/agent`);
const agentPrompt = computed(() =>
  [
    "请先读取这份技能说明，并按其中的流程操作：",
    agentSkillUrl.value,
    "",
    "我已经打开了这个动态站位图编辑器，接入信息如下：",
    `- 服务地址：${window.location.origin}`,
    `- 场景 ID：${props.id}`,
    `- 编辑令牌：${editToken.value}`,
    `- Agent JSON 接口：${agentApiUrl.value}`,
    "",
    "我的需求：",
  ].join("\n"),
);

const canvasSvg = computed(() => {
  if (!scene.value) return "";
  return renderSceneSvg(scene.value, selectedKeyframe.value?.atMs ?? 0, {
    ariaLabel: scene.value.title ?? "站位图",
  });
});

const canDrag = computed(() => !!activePose.value?.visible && !!selectedKeyframe.value && synced.value);

watch(scene, (next) => {
  if (!next) return;
  if (
    pendingSelectKeyframeId.value &&
    next.keyframes.some((keyframe) => keyframe.id === pendingSelectKeyframeId.value)
  ) {
    selectedKeyframeId.value = pendingSelectKeyframeId.value;
    pendingSelectKeyframeId.value = "";
  }
  if (!next.keyframes.some((keyframe) => keyframe.id === selectedKeyframeId.value)) {
    selectedKeyframeId.value = sortedKeyframes.value[0]?.id ?? "";
  }
  if (!next.objects.some((object) => object.id === selectedObjectId.value)) {
    selectedObjectId.value = next.objects[0]?.id ?? "";
  }
});

function applyDoc(): void {
  if (!room) return;
  const raw = readScene(room.doc);
  if (!raw) return;
  draftRaw.value = raw;
  const validation = validateScene(raw);
  if (validation.ok) {
    scene.value = validation.scene;
    issues.value = [];
  } else {
    // 保留上一份有效场景用于继续显示和恢复，同时展示当前草稿的校验问题。
    issues.value = validation.issues;
  }
}

function formatClock(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleTimeString("zh-CN", { hour12: false });
}

async function refreshMeta(): Promise<void> {
  try {
    const view = await getScene(props.id);
    validatedVersion.value = view.version;
    savedAt.value = view.updatedAt;
  } catch {
    // 元数据查询失败不打断编辑，实时通道仍可继续工作。
  }
}

function showStructureError(err: unknown, fallback: string): void {
  if (err instanceof ApiError) {
    const detail = Array.isArray(err.issues) && err.issues.length
      ? `：${(err.issues[0] as { message?: string }).message ?? ""}`
      : "";
    uiError.value = err.message + detail;
  } else {
    uiError.value = fallback;
  }
}

function downloadDraft(): void {
  if (draftRaw.value === null || draftRaw.value === undefined) return;
  const blob = new Blob([JSON.stringify(draftRaw.value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${props.id}-draft-${Date.now()}.json`;
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function recoverToValid(): void {
  if (!room || !scene.value) return;
  replaceScene(room.doc, structuredClone(scene.value));
  uiError.value = "已用最近一次通过的场景覆盖当前草稿";
}

function requireDoc(): { doc: NonNullable<RoomConnection>["doc"]; keyframeId: string } | null {
  if (!room || !selectedKeyframe.value) return null;
  return { doc: room.doc, keyframeId: selectedKeyframe.value.id };
}

function refreshMembers(): void {
  if (!room) return;
  members.value = readMembers(room.provider, room.doc.clientID);
}

function refreshHistory(): void {
  canUndo.value = undoManager?.canUndo() ?? false;
  canRedo.value = undoManager?.canRedo() ?? false;
}

function doUndo(): void {
  if (!undoManager || !undoManager.canUndo()) return;
  undoManager.undo();
}

function doRedo(): void {
  if (!undoManager || !undoManager.canRedo()) return;
  undoManager.redo();
}

function onNameChange(): void {
  const next = selfName.value.trim().slice(0, 20) || "访客";
  selfName.value = next;
  setName(next);
  if (room) setLocalAwareness(room.provider, { name: next, role: "editor" });
}

function copyText(text: string, label: string): void {
  navigator.clipboard
    .writeText(text)
    .then(() => {
      copyNotice.value = `已复制${label}`;
    })
    .catch(() => {
      copyNotice.value = `无法自动复制${label}，请手动选中内容复制`;
    });
  window.clearTimeout(copyTimer);
  copyTimer = window.setTimeout(() => (copyNotice.value = ""), 2500);
}

function copyAgentPrompt(): void {
  copyText(agentPrompt.value, "Agent 接入指令");
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatMs(ms: number): string {
  return `${Math.round(ms)} ms（${(ms / 1000).toFixed(1)}s）`;
}

function kindText(kind: NewKind): string {
  const map: Record<NewKind, string> = {
    player: "玩家",
    boss: "首领",
    waymark: "标点",
    marker: "标记",
    circle: "圆形",
    ring: "环形",
    sector: "扇形",
    line: "线段",
    label: "文字",
  };
  return map[kind];
}

function objectKindLabel(object: SceneObject): string {
  if (object.kind === "actor") return object.role === "player" ? "玩家" : object.role === "boss" ? "首领" : object.role === "waymark" ? "标点" : "标记";
  if (object.kind === "label") return "文字";
  return { circle: "圆形", ring: "环形", sector: "扇形", line: "线段" }[object.shape];
}

function objectDisplay(object: SceneObject): string {
  if (object.kind === "label") return object.text;
  return object.label ?? object.id;
}

function shapeNumber(key: "radius" | "innerRadius" | "outerRadius" | "angle" | "length" | "width"): number | undefined {
  const object = shapeObject.value;
  if (!object) return undefined;
  return (object as unknown as Record<string, unknown>)[key] as number | undefined;
}

// ---------- 场景标题 ----------
function onTitleChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  const value = input.value.trim().slice(0, 80);
  input.value = value;
  if (!room) return;
  setSceneTitle(room.doc, value, { origin });
}

// ---------- 关键帧 ----------
function selectKeyframe(id: string): void {
  selectedKeyframeId.value = id;
}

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
    await applyStructure(props.id, editToken.value, {
      type: "add-keyframe",
      keyframe: plan.keyframe,
      expectedLastId: last.id,
      expectedLastAtMs: last.atMs,
    });
    pendingSelectKeyframeId.value = plan.keyframe.id;
    uiError.value = "";
  } catch (err) {
    showStructureError(err, "新增关键帧失败，请稍后重试");
  } finally {
    structureBusy.value = false;
  }
}

async function removeCurrentKeyframe(): Promise<void> {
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
  structureBusy.value = true;
  try {
    await applyStructure(props.id, editToken.value, {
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

async function onKeyframeTimeChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const current = scene.value;
  const k = selectedKeyframe.value;
  if (!current || !k) return;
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
  const plan = planKeyframeTime(current, k.id, atMs);
  if (!plan.ok) {
    input.value = String(k.atMs);
    uiError.value = `这个时间不可用：${plan.issues[0]?.message ?? "会破坏关键帧、步骤或过渡的顺序"}`;
    return;
  }
  structureBusy.value = true;
  try {
    await applyStructure(props.id, editToken.value, {
      type: "update-keyframe-time",
      keyframeId: k.id,
      atMs,
      expectedAtMs: k.atMs,
    });
    input.value = String(atMs);
    uiError.value = "";
  } catch (err) {
    input.value = String(k.atMs);
    showStructureError(err, "修改关键帧时间失败，请稍后重试");
  } finally {
    structureBusy.value = false;
  }
}

// ---------- 对象 ----------
function selectObject(id: string): void {
  selectedObjectId.value = id;
  uiError.value = "";
}

async function addObjectFromForm(): Promise<void> {
  const current = scene.value;
  const keyframe = selectedKeyframe.value;
  if (!current || !keyframe || structureBusy.value) return;
  if (current.objects.length >= 200) {
    uiError.value = "对象数量已经达到上限 200";
    return;
  }
  const label = newLabel.value.trim().slice(0, 16);
  const id = newId("o");
  let object: SceneObject;
  const tone = newTone.value || undefined;
  const base = { id, ...(label ? { label } : {}), ...(tone ? { tone } : {}) };
  switch (newKind.value) {
    case "player":
      object = { ...base, kind: "actor", role: "player" };
      break;
    case "boss":
      object = { ...base, kind: "actor", role: "boss" };
      break;
    case "waymark":
      object = { ...base, kind: "actor", role: "waymark" };
      break;
    case "marker":
      object = { ...base, kind: "actor", role: "marker" };
      break;
    case "circle":
      object = { ...base, kind: "shape", shape: "circle", radius: 60 };
      break;
    case "ring":
      object = { ...base, kind: "shape", shape: "ring", innerRadius: 40, outerRadius: 80 };
      break;
    case "sector":
      object = { ...base, kind: "shape", shape: "sector", radius: 70, angle: 90 };
      break;
    case "line":
      object = { ...base, kind: "shape", shape: "line", length: 100, width: 6, arrow: true };
      break;
    default:
      object = { ...base, kind: "label", text: "说明文字" };
  }
  const pose: SceneState = {
    x: round1(current.arena.width / 2),
    y: round1(current.arena.height / 2),
  };
  const plan = planAddObject(current, object, pose, { keyframeId: keyframe.id });
  if (!plan.ok) {
    uiError.value = `不能新增对象：${plan.issues[0]?.message ?? "场景未通过校验"}`;
    return;
  }
  structureBusy.value = true;
  try {
    await applyStructure(props.id, editToken.value, {
      type: "add-object",
      object,
      pose,
      keyframeId: keyframe.id,
    });
    uiError.value = "";
    selectedObjectId.value = id;
    newLabel.value = "";
  } catch (err) {
    showStructureError(err, "添加对象失败，请稍后重试");
  } finally {
    structureBusy.value = false;
  }
}

async function removeSelectedObject(): Promise<void> {
  const current = scene.value;
  const object = selectedObject.value;
  if (!current || !object || structureBusy.value) return;
  const plan = planRemoveObject(current, object.id);
  if (!plan.ok) {
    uiError.value = plan.issues[0]?.message ?? "不能删除这个对象";
    return;
  }
  structureBusy.value = true;
  try {
    await applyStructure(props.id, editToken.value, {
      type: "remove-object",
      objectId: object.id,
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
  if (updateObject(data.doc, object.id, patch, { origin })) uiError.value = "";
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

function onShapeNumberChange(event: Event, field: "radius" | "innerRadius" | "outerRadius" | "angle" | "length" | "width"): void {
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
  setObjectState(data.doc, data.keyframeId, objectId, { x }, { origin });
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
  setObjectState(data.doc, data.keyframeId, objectId, { y }, { origin });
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
  setObjectState(data.doc, data.keyframeId, objectId, { rotation }, { origin });
}

function onVisibleChange(event: Event): void {
  const data = requireDoc();
  const objectId = selectedObjectId.value;
  if (!data || !objectId) return;
  setObjectState(data.doc, data.keyframeId, objectId, { visible: (event.target as HTMLInputElement).checked }, { origin });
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
  const transition: Transition = { mode: value as "hold" | "cut" | "linear" };
  if (setTransition(data.doc, k.id, objectId, transition, { origin })) uiError.value = "";
}

// ---------- 画布拖动 ----------
function svgRect(): DOMRect | null {
  const svg = document.querySelector<SVGSVGElement>(".editor-stage svg");
  return svg ? svg.getBoundingClientRect() : null;
}

function pointerToArena(event: PointerEvent): { x: number; y: number } | null {
  const current = scene.value;
  const rect = svgRect();
  if (!current || !rect || rect.width === 0 || rect.height === 0) return null;
  return {
    x: round1(clamp(((event.clientX - rect.left) / rect.width) * current.arena.width, 0, current.arena.width)),
    y: round1(clamp(((event.clientY - rect.top) / rect.height) * current.arena.height, 0, current.arena.height)),
  };
}

function onCanvasPointerDown(event: PointerEvent): void {
  const data = requireDoc();
  const objectId = selectedObjectId.value;
  if (!data || !objectId || !activePose.value?.visible || !scene.value) return;
  if (event.button !== 0) return;
  dragging.value = true;
  dragMoved = false;
  dragStart = { x: event.clientX, y: event.clientY };
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  event.preventDefault();
}

function onCanvasPointerMove(event: PointerEvent): void {
  if (!dragging.value) return;
  const data = requireDoc();
  const objectId = selectedObjectId.value;
  if (!data || !objectId) return;
  if (!dragMoved) {
    if (Math.hypot(event.clientX - dragStart.x, event.clientY - dragStart.y) < 3) return;
    dragMoved = true;
  }
  const point = pointerToArena(event);
  if (!point) return;
  setObjectState(data.doc, data.keyframeId, objectId, { x: point.x, y: point.y }, { origin });
}

function onCanvasPointerUp(event: PointerEvent): void {
  if (!dragging.value) return;
  dragging.value = false;
  const target = event.currentTarget as HTMLElement;
  if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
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
    await applyStructure(props.id, editToken.value, { type: "add-step", step });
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
  if (data) updateStep(data.doc, stepId, { title: value }, { origin });
}

function onStepDescriptionChange(event: Event, stepId: string): void {
  const input = event.target as HTMLTextAreaElement;
  const value = input.value.trim().slice(0, 240);
  input.value = value;
  const data = requireDoc();
  if (data) updateStep(data.doc, stepId, { description: value.length > 0 ? value : undefined }, { origin });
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
    await applyStructure(props.id, editToken.value, {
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

async function removeStepById(stepId: string): Promise<void> {
  const current = scene.value;
  if (!current || structureBusy.value) return;
  const plan = planRemoveStep(current, stepId);
  if (!plan.ok) {
    uiError.value = plan.issues[0]?.message ?? "不能删除这个步骤";
    return;
  }
  structureBusy.value = true;
  try {
    await applyStructure(props.id, editToken.value, { type: "remove-step", stepId });
    uiError.value = "";
  } catch (err) {
    showStructureError(err, "删除步骤失败，请稍后重试");
  } finally {
    structureBusy.value = false;
  }
}

// ---------- 生命周期 ----------
function onKeydown(event: KeyboardEvent): void {
  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
    return;
  }
  event.preventDefault();
  if (event.shiftKey) doRedo();
  else doUndo();
}

onMounted(async () => {
  const fromHash = parseHashToken(window.location.hash);
  editToken.value = fromHash || getEditToken(props.id) || "";
  if (fromHash) saveEditToken(props.id, fromHash);
  manageToken.value = getManageToken(props.id) || "";
  selfName.value = getName();

  if (!editToken.value) {
    fatalError.value = "这个地址里没有编辑令牌。请使用创建场景时得到的编辑链接（/e/场景 ID#令牌），或者先在首页打开场景。";
    return;
  }

  loadingStage.value = "正在验证编辑链接…";
  try {
    const result = await verifyEditToken(props.id, editToken.value);
    if (!result.valid) {
      fatalError.value = "编辑令牌无效，或者已经被管理员轮换失效。请向管理员要最新的编辑链接。";
      return;
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      fatalError.value = "场景不存在，可能已经被删除。";
    } else {
      fatalError.value = err instanceof ApiError ? err.message : "验证编辑链接失败";
    }
    return;
  }

  loadingStage.value = "正在读取最近通过校验的场景…";
  try {
    const view = await getScene(props.id);
    const valid = validateScene(view.scene);
    if (valid.ok) scene.value = valid.scene;
    validatedVersion.value = view.version;
    savedAt.value = view.updatedAt;
  } catch (err) {
    fatalError.value = err instanceof ApiError ? err.message : "读取场景失败";
    return;
  }

  loadingStage.value = "正在连接实时房间…";
  room = connectRoom(props.id, editToken.value);
  origin = { id: `local-${Math.random().toString(36).slice(2)}` };
  undoManager = createUndoManager(room.doc, origin);
  undoManager.on("stack-item-added", refreshHistory);
  undoManager.on("stack-item-popped", refreshHistory);
  undoManager.on("stack-cleared", refreshHistory);
  refreshHistory();
  setLocalAwareness(room.provider, { name: selfName.value, role: "editor" });
  refreshMembers();
  room.provider.awareness.on("change", refreshMembers);
  room.provider.on("status", (event: { status: string }) => {
    connection.value = event.status === "connected" ? "connected" : "connecting";
  });
  room.provider.on("connection-close", () => {
    connection.value = "connecting";
  });
  room.provider.on("closed", () => {
    synced.value = false;
    fatalError.value = "编辑令牌已经失效（管理员可能轮换了编辑链接）。请向管理员要最新的编辑链接。";
  });
  room.provider.on("sync", (isSynced: boolean) => {
    synced.value = isSynced;
    if (isSynced) {
      applyDoc();
      ready.value = true;
      void refreshMeta();
    }
  });
  room.doc.on("update", applyDoc);
  window.addEventListener("keydown", onKeydown);
  if (room.provider.synced) {
    synced.value = true;
    applyDoc();
    ready.value = true;
  }
  metaTimer = window.setInterval(() => {
    if (synced.value) void refreshMeta();
  }, 5000);
});

onBeforeUnmount(() => {
  window.clearTimeout(copyTimer);
  window.clearInterval(metaTimer);
  window.removeEventListener("keydown", onKeydown);
  if (room) {
    room.provider.awareness.off("change", refreshMembers);
    room.destroy();
    room = null;
  }
  undoManager = null;
});
</script>

<template>
  <main class="page-wide">
    <div v-if="fatalError" class="card panel error-card">
      <h2>打不开编辑器</h2>
      <p class="alert" style="margin: 12px 0 16px;">{{ fatalError }}</p>
      <button class="btn primary" type="button" @click="navigate('/')">回到首页</button>
    </div>

    <div v-else-if="!ready" class="card panel loading-card">
      <h2>{{ loadingStage }}</h2>
      <p class="muted">正在等待实时房间把场景同步过来。这个页面需要服务端和 WebSocket 都正常运行。</p>
    </div>

    <template v-else-if="scene">
      <header class="card editor-head">
        <div class="row head-row">
          <input
            class="input title-input"
            type="text"
            maxlength="80"
            placeholder="场景标题"
            :value="scene.title ?? ''"
            @change="onTitleChange"
          />
          <span class="tag" :class="{ ok: synced, warn: !synced }">
            {{ synced ? "已连接实时房间" : connection === "connected" ? "正在同步…" : "正在重新连接…" }}
          </span>
          <span class="tag">最近落盘 {{ savedAt ? formatClock(savedAt) : "—" }}</span>
          <span class="tag ok">已校验版本 v{{ validatedVersion ?? "—" }}</span>
          <span class="spacer"></span>
          <button class="btn small" type="button" :disabled="!canUndo" title="Ctrl/⌘ + Z" @click="doUndo">撤销</button>
          <button class="btn small" type="button" :disabled="!canRedo" title="Ctrl/⌘ + Shift + Z" @click="doRedo">重做</button>
          <a class="btn small" :href="readUrl" target="_blank" rel="noopener">打开只读播放 ↗</a>
        </div>

        <details class="share">
          <summary>分享链接与在线成员（{{ members.length }} 人在线）</summary>
          <div class="share-body">
            <div class="link-row">
              <label class="field grow">
                只读链接（任何人都能看，改不了）
                <div class="row">
                  <input class="input mono" readonly :value="readUrl" />
                  <button class="btn small" type="button" @click="copyText(readUrl, '只读链接')">复制</button>
                </div>
              </label>
            </div>
            <div class="link-row">
              <label class="field grow">
                编辑链接（持有令牌即可同时编辑）
                <div class="row">
                  <input class="input mono" readonly :value="editUrl" />
                  <button class="btn small" type="button" @click="copyText(editUrl, '编辑链接')">复制</button>
                </div>
              </label>
            </div>
            <div v-if="manageUrl" class="link-row">
              <label class="field grow">
                管理链接（只能轮换编辑令牌或删除场景，请只交给可信管理员）
                <div class="row">
                  <input class="input mono" readonly :value="manageUrl" />
                  <button class="btn small" type="button" @click="copyText(manageUrl, '管理链接')">复制</button>
                </div>
              </label>
            </div>
            <p v-else class="muted">管理链接只在创建场景或打开管理链接的浏览器里保存；换了设备请使用创建时保存的管理链接。</p>
            <span v-if="copyNotice" class="tag ok">{{ copyNotice }}</span>
            <div class="row members-row">
              <label class="field" style="max-width: 190px;">
                我的显示名
                <input v-model="selfName" class="input" maxlength="20" @change="onNameChange" />
              </label>
              <div class="member-chips">
                <span v-for="member in members" :key="member.clientId" class="member-chip">
                  <span class="party-dot" :style="{ background: member.color }"></span>
                  {{ member.name }}
                  <span class="muted">{{ member.role === "editor" ? "编辑" : "观看" }}</span>
                </span>
              </div>
            </div>
          </div>
        </details>

        <details class="share">
          <summary>Agent 接入（把你的 agent 接到当前场景）</summary>
          <div class="share-body">
            <p class="muted">
              复制下面的接入指令发给你的 agent。它会读取技能文档，通过 Agent 接口读取并修改当前实时草稿，修改会实时出现在这个编辑器里。
            </p>
            <div class="link-row">
              <label class="field grow">
                技能文档地址（读取后即可知道怎么改这个场景 JSON）
                <div class="row">
                  <input class="input mono" readonly :value="agentSkillUrl" />
                  <button class="btn small" type="button" @click="copyText(agentSkillUrl, '技能文档地址')">复制</button>
                </div>
              </label>
            </div>
            <label class="field">
              接入指令（含编辑令牌，只发给信任的 agent）
              <textarea class="input mono" rows="8" readonly :value="agentPrompt"></textarea>
            </label>
            <div class="row">
              <button class="btn small primary" type="button" @click="copyAgentPrompt">复制接入指令</button>
              <span class="muted">Agent JSON 接口：{{ agentApiUrl }}</span>
            </div>
            <span v-if="copyNotice" class="tag ok">{{ copyNotice }}</span>
          </div>
        </details>
      </header>

      <p v-if="uiError" class="alert" style="margin-bottom: 10px;">{{ uiError }}</p>
      <div v-if="issues.length" class="alert" style="margin-bottom: 10px;">
        当前协作草稿未通过校验，界面保持在上一份有效场景。可以先下载草稿，再恢复为已校验版本（恢复会覆盖当前草稿）：
        <ul>
          <li v-for="(issue, index) in issues.slice(0, 5)" :key="index">{{ issue.message }}</li>
        </ul>
        <div class="row" style="margin-top: 8px; gap: 8px;">
          <button class="btn small" type="button" @click="downloadDraft">下载当前草稿</button>
          <button class="btn small primary" type="button" @click="recoverToValid">恢复为已校验版本</button>
        </div>
      </div>

      <div class="editor-grid">
        <!-- 左侧：对象列表与属性 -->
        <aside class="card side-panel">
          <div class="panel-head">
            <h2>对象（{{ objects.length }}）</h2>
            <button class="btn small" type="button" @click="objectAddOpen = !objectAddOpen">
              {{ objectAddOpen ? "收起添加" : "+ 添加对象" }}
            </button>
          </div>

          <div v-if="objectAddOpen" class="add-box">
            <label class="field">
              类型
              <select v-model="newKind" class="input">
                <option value="player">玩家</option>
                <option value="boss">首领</option>
                <option value="waymark">标点</option>
                <option value="marker">标记</option>
                <option value="circle">圆形</option>
                <option value="ring">环形</option>
                <option value="sector">扇形</option>
                <option value="line">线段</option>
                <option value="label">文字</option>
              </select>
            </label>
            <label class="field">
              显示名称（可选，最多 16 字）
              <input v-model="newLabel" class="input" maxlength="16" placeholder="例如 MT" />
            </label>
            <label class="field">
              颜色语义
              <select v-model="newTone" class="input">
                <option value="">默认</option>
                <option v-for="tone in TONES" :key="tone" :value="tone">{{ tone }}</option>
              </select>
            </label>
            <p class="muted">新对象会出现在当前选中的关键帧。如果当前不是第一帧，它在更早的帧里是隐藏的。</p>
            <button class="btn primary small" type="button" @click="addObjectFromForm">添加到当前关键帧</button>
          </div>

          <div class="object-list">
            <button
              v-for="object in objects"
              :key="object.id"
              type="button"
              class="object-item"
              :class="{ selected: object.id === selectedObjectId }"
              @click="selectObject(object.id)"
            >
              <span class="tag">{{ objectKindLabel(object) }}</span>
              <span class="grow object-name">{{ objectDisplay(object) }}</span>
              <span class="muted mono object-id">{{ object.id }}</span>
            </button>
          </div>

          <div v-if="selectedObject" :key="`props-${selectedObject.id}`" class="details-box">
            <div class="panel-head">
              <h3>对象属性</h3>
              <button class="btn small danger" type="button" :disabled="objects.length <= 1" @click="removeSelectedObject">删除对象</button>
            </div>
            <label class="field">
              显示名称（留空则显示 ID）
              <input class="input" maxlength="16" :value="selectedObject.label ?? ''" placeholder="可选" @change="onLabelChange" />
            </label>
            <div class="two-col">
              <label class="field">
                颜色语义
                <select class="input" :value="selectedObject.tone ?? ''" @change="onToneChange">
                  <option value="">默认</option>
                  <option v-for="tone in TONES" :key="tone" :value="tone">{{ tone }}</option>
                </select>
              </label>
              <label class="field">
                层级（-999…999）
                <input class="input" type="number" step="1" :value="selectedObject.layer ?? ''" @change="onLayerChange" />
              </label>
            </div>

            <template v-if="actorObject">
              <label class="field">
                角色
                <select class="input" :value="actorObject.role" @change="onRoleChange">
                  <option value="player">玩家</option>
                  <option value="boss">首领</option>
                  <option value="waymark">标点</option>
                  <option value="marker">标记</option>
                </select>
              </label>
              <label class="field">
                尺寸（可选，大于 0）
                <input class="input" type="number" min="0" step="1" :value="actorObject.size ?? ''" placeholder="使用默认尺寸" @change="onSizeChange" />
              </label>
            </template>

            <template v-if="labelObject">
              <label class="field">
                文字内容（1–80 字）
                <textarea class="input" rows="2" maxlength="80" :value="labelObject.text" @change="onLabelTextChange"></textarea>
              </label>
            </template>

            <template v-if="shapeObject">
              <template v-if="shapeObject.shape === 'circle'">
                <label class="field">
                  半径（> 0）
                  <input class="input" type="number" min="1" step="1" :value="shapeNumber('radius') ?? ''" @change="onShapeNumberChange($event, 'radius')" />
                </label>
              </template>
              <template v-else-if="shapeObject.shape === 'ring'">
                <div class="two-col">
                  <label class="field">
                    内半径
                    <input class="input" type="number" min="1" step="1" :value="shapeNumber('innerRadius') ?? ''" @change="onShapeNumberChange($event, 'innerRadius')" />
                  </label>
                  <label class="field">
                    外半径
                    <input class="input" type="number" min="1" step="1" :value="shapeNumber('outerRadius') ?? ''" @change="onShapeNumberChange($event, 'outerRadius')" />
                  </label>
                </div>
              </template>
              <template v-else-if="shapeObject.shape === 'sector'">
                <div class="two-col">
                  <label class="field">
                    半径
                    <input class="input" type="number" min="1" step="1" :value="shapeNumber('radius') ?? ''" @change="onShapeNumberChange($event, 'radius')" />
                  </label>
                  <label class="field">
                    角度（0–360）
                    <input class="input" type="number" min="1" max="360" step="1" :value="shapeNumber('angle') ?? ''" @change="onShapeNumberChange($event, 'angle')" />
                  </label>
                </div>
              </template>
              <template v-else-if="shapeObject.shape === 'line'">
                <div class="two-col">
                  <label class="field">
                    长度
                    <input class="input" type="number" min="1" step="1" :value="shapeNumber('length') ?? ''" @change="onShapeNumberChange($event, 'length')" />
                  </label>
                  <label class="field">
                    线宽
                    <input class="input" type="number" min="1" step="1" :value="shapeNumber('width') ?? ''" @change="onShapeNumberChange($event, 'width')" />
                  </label>
                </div>
                <label class="field-row">
                  <input type="checkbox" :checked="shapeObject.arrow ?? false" @change="onLineArrowChange" />
                  <span>末端带箭头</span>
                </label>
              </template>
            </template>

            <div v-if="selectedKeyframe && activePose" class="pose-box">
              <div class="panel-head">
                <h3>当前帧姿态</h3>
                <span class="muted">关键帧 {{ Math.round(selectedKeyframe.atMs) }} ms</span>
              </div>
              <div class="pose-grid">
                <label class="field">
                  x（0–{{ scene.arena.width }}）
                  <input class="input" type="number" step="0.1" :value="round1(activePose.x)" @change="onPoseXChange" />
                </label>
                <label class="field">
                  y（0–{{ scene.arena.height }}）
                  <input class="input" type="number" step="0.1" :value="round1(activePose.y)" @change="onPoseYChange" />
                </label>
                <label class="field">
                  朝向（度）
                  <input class="input" type="number" step="1" :value="round1(activePose.rotation)" @change="onPoseRotationChange" />
                </label>
                <label class="field-row" style="align-self: end; padding-bottom: 6px;">
                  <input type="checkbox" :checked="activePose.visible" @change="onVisibleChange" />
                  <span>在这一帧显示</span>
                </label>
              </div>

              <label class="field">
                从上一帧进入本帧的过渡
                <select class="input" :value="transitionMode" :disabled="!canEditTransition" @change="onTransitionChange">
                  <option value="hold">hold（保持到上一帧结束，再跳到本帧）</option>
                  <option value="cut">cut（在帧边界瞬间切换）</option>
                  <option value="linear">linear（在上一帧到本帧之间匀速移动）</option>
                  <option v-if="activeTransition?.mode === 'via'" value="via">via（保留原有途经点；改成其他模式会丢失途经点）</option>
                </select>
              </label>
              <p v-if="isFirstKeyframe" class="muted">第一帧没有“进入本帧”的过渡。</p>
              <p v-else-if="!activeExplicitState" class="muted">这个对象在本帧没有独立姿态，沿用了上一帧。修改位置、朝向或显隐后会写入本帧，之后才能设置过渡。</p>
              <p v-else class="muted">修改上述姿态会写在本帧上；对象在本帧没有独立姿态时，播放时沿用上一帧。</p>
            </div>
          </div>
        </aside>

        <!-- 中间：画布 -->
        <section class="canvas-column">
          <div class="card canvas-card">
            <div class="canvas-bar">
              <div class="row">
                <strong>关键帧 {{ selectedKeyframe ? Math.round(selectedKeyframe.atMs) + " ms" : "—" }}</strong>
                <span class="muted">画布展示这一帧的姿态</span>
              </div>
              <span class="muted">先选对象，再在画布上拖动；拖动只改这一帧的位置</span>
            </div>
            <div
              class="stage-wrap editor-stage"
              :class="{ dragging, 'no-drag': !canDrag }"
              v-html="canvasSvg"
              @pointerdown="onCanvasPointerDown"
              @pointermove="onCanvasPointerMove"
              @pointerup="onCanvasPointerUp"
              @pointercancel="onCanvasPointerUp"
              @lostpointercapture="onCanvasPointerUp"
            ></div>
            <p class="muted canvas-note">
              提示：对象位置通常改选中帧；要让它“从上一帧移动到这一帧”，请把本帧的过渡设为 linear。拖动和数值修改都会实时同步给其他在线成员。
            </p>
          </div>
        </section>

        <!-- 右侧：时间轴、关键帧与步骤 -->
        <aside class="card side-panel right-panel">
          <section>
            <div class="panel-head">
              <h2>关键帧（{{ sortedKeyframes.length }}）</h2>
              <div class="row" style="gap: 6px;">
                <button class="btn small" type="button" :disabled="structureBusy" @click="addNewKeyframe">+ 关键帧</button>
                <button class="btn small danger" type="button" :disabled="structureBusy || isFirstKeyframe || sortedKeyframes.length <= 1" @click="removeCurrentKeyframe">删除</button>
              </div>
            </div>
            <div class="keyframe-list">
              <button
                v-for="keyframe in sortedKeyframes"
                :key="keyframe.id"
                type="button"
                class="keyframe-chip"
                :class="{ active: keyframe.id === selectedKeyframeId }"
                @click="selectKeyframe(keyframe.id)"
              >
                <span>{{ Math.round(keyframe.atMs) }} ms</span>
                <span class="muted mono">{{ keyframe.id }}</span>
              </button>
            </div>
            <label v-if="selectedKeyframe" class="field" style="margin-top: 10px;">
              当前关键帧时间（毫秒，仅非首帧可改）
              <input
                class="input"
                type="number"
                min="0"
                step="100"
                :disabled="structureBusy || isFirstKeyframe"
                :value="selectedKeyframe.atMs"
                @change="onKeyframeTimeChange"
              />
            </label>
            <p class="muted">新增的关键帧会接在最后一帧后 1 秒。首帧固定为 0。</p>
          </section>

          <section class="steps-section">
            <div class="panel-head">
              <h2>步骤（{{ steps.length }}）</h2>
              <button class="btn small" type="button" @click="addNewStep">+ 步骤</button>
            </div>
            <p v-if="steps.length === 0" class="muted">还没有步骤。步骤是给观众看的阅读顺序，可以落到任意时间点，不必和关键帧一一对应。</p>
            <div v-for="(step, index) in steps" :key="step.id" class="step-editor">
              <div class="row">
                <span class="tag">#{{ index + 1 }}</span>
                <input
                  class="input small grow"
                  maxlength="40"
                  :value="step.title"
                  aria-label="步骤标题"
                  @change="onStepTitleChange($event, step.id, step.title)"
                />
                <input
                  class="input small time-input"
                  type="number"
                  min="0"
                  step="100"
                  :value="step.atMs"
                  aria-label="步骤时间"
                  @change="onStepTimeChange($event, step.id, index, step.atMs)"
                />
                <span class="muted">ms</span>
                <button class="btn small danger" type="button" @click="removeStepById(step.id)">删除</button>
              </div>
              <textarea
                class="input"
                rows="2"
                maxlength="240"
                placeholder="步骤说明（最多 240 字，可选）"
                :value="step.description ?? ''"
                @change="onStepDescriptionChange($event, step.id)"
              ></textarea>
            </div>
          </section>
        </aside>
      </div>
    </template>
  </main>
</template>

<style scoped>
.panel { padding: 20px 22px; }
.error-card, .loading-card { max-width: 620px; margin: 30px auto; }
.editor-head { padding: 12px 14px; margin-bottom: 10px; position: sticky; top: 45px; z-index: 20; }
.head-row { gap: 8px; }
.title-input { flex: 1 1 220px; max-width: 420px; font-size: 15px; font-weight: 600; }
.spacer { flex: 1; }
.share { margin-top: 8px; }
.share summary { cursor: pointer; font-size: 13px; color: var(--accent); user-select: none; }
.share-body { display: flex; flex-direction: column; gap: 10px; padding: 12px 0 2px; }
.link-row .field { width: 100%; }
.members-row { align-items: flex-end; }
.member-chips { display: flex; gap: 6px; flex-wrap: wrap; padding-bottom: 4px; }
.member-chip { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--border); border-radius: 999px; padding: 2px 9px; font-size: 12px; }
.editor-grid { display: grid; grid-template-columns: 270px minmax(0, 1fr) 320px; gap: 12px; align-items: start; }
.side-panel { padding: 12px; max-height: calc(100vh - 70px); overflow: auto; position: sticky; top: 128px; }
.panel-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.panel-head h2, .panel-head h3 { margin: 0; }
.add-box { border: 1px dashed var(--border); border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; background: var(--surface-soft); }
.object-list { display: flex; flex-direction: column; gap: 4px; max-height: 250px; overflow: auto; }
.object-item { display: flex; align-items: center; gap: 6px; width: 100%; text-align: left; border: 1px solid transparent; background: transparent; border-radius: 7px; padding: 5px 6px; cursor: pointer; font-size: 13px; }
.object-item:hover { background: var(--surface-soft); }
.object-item.selected { background: #eef4ff; border-color: #9db4d6; }
.object-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.object-id { font-size: 10px; flex-shrink: 0; max-width: 72px; overflow: hidden; text-overflow: ellipsis; }
.details-box, .pose-box { border-top: 1px solid var(--border); margin-top: 10px; padding-top: 10px; display: flex; flex-direction: column; gap: 8px; }
.pose-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.canvas-column { min-width: 0; position: sticky; top: 128px; }
.canvas-card { padding: 12px; }
.canvas-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; font-size: 13px; }
.editor-stage { cursor: grab; touch-action: none; user-select: none; }
.editor-stage.dragging { cursor: grabbing; }
.editor-stage.no-drag { cursor: default; }
.canvas-note { margin-top: 8px; }
.right-panel { display: flex; flex-direction: column; gap: 14px; }
.keyframe-list { display: flex; flex-direction: column; gap: 4px; max-height: 180px; overflow: auto; }
.keyframe-chip { display: flex; justify-content: space-between; gap: 8px; border: 1px solid var(--border); background: var(--surface); border-radius: 7px; padding: 5px 8px; font-size: 12px; cursor: pointer; text-align: left; }
.keyframe-chip:hover { border-color: #9db4d6; }
.keyframe-chip.active { border-color: var(--accent); background: #eef4ff; color: #174ea6; }
.steps-section { border-top: 1px solid var(--border); padding-top: 10px; }
.step-editor { border: 1px solid var(--border); border-radius: 8px; padding: 8px; margin-top: 8px; display: flex; flex-direction: column; gap: 6px; }
.step-editor .row { flex-wrap: nowrap; gap: 5px; }
.step-editor .input.small { padding: 3px 5px; font-size: 12px; }
.time-input { width: 72px; flex-shrink: 0; }
@media (max-width: 1250px) {
  .editor-grid { grid-template-columns: 250px minmax(0, 1fr); }
  .right-panel { grid-column: 1 / -1; position: static; max-height: none; }
}
@media (max-width: 820px) {
  .editor-grid { grid-template-columns: 1fr; }
  .side-panel, .canvas-column { position: static; max-height: none; }
  .editor-head { position: static; }
}
</style>
