import { SCENE_VERSION, sceneSchema, type Scene } from "./schema.ts";

/**
 * 语义校验规则目录。校验实现只允许使用这里的规则代码，
 * 技能文档也由这份目录生成，避免“规则改了、文档没改”的漂移。
 */
export const SCENE_RULES = {
  "duplicate-object-id": "所有对象的 `id` 必须唯一。",
  "ring-radius": "环形（ring）与扇环（arc）对象的 `innerRadius` 必须小于 `outerRadius`。",
  "duplicate-keyframe-id": "所有关键帧的 `id` 必须唯一。",
  "first-keyframe-time": "第一个关键帧的 `atMs` 必须是 0。",
  "keyframe-time-order": "关键帧必须按 `atMs` 严格递增，不能出现相同或更早的时间。",
  "unknown-state-object": "关键帧的 `states` 只能引用 `objects` 中定义的对象。",
  "state-out-of-arena": "每个状态的坐标 `[x, y]` 必须是有限数字，且落在场地 `0..width`、`0..height` 范围内。",
  "first-keyframe-transition": "第一个关键帧不能声明 `transitions`。",
  "unknown-transition-object": "过渡只能引用 `objects` 中定义的对象。",
  "transition-without-state": "某帧为对象声明过渡时，该帧的 `states` 必须同时写出这个对象的目标状态。",
  "via-mode-mismatch": "只有 `mode: \"via\"` 的过渡可以携带 `via`。",
  "via-required": "`mode: \"via\"` 的过渡至少需要一个途经点。",
  "curve-mode-mismatch": "只有 `mode: \"via\"` 的过渡可以设置 `curve`。",
  "easing-not-supported": "`hold` 和 `cut` 过渡不能设置 `easing`。",
  "timing-not-supported": "`hold` 和 `cut` 过渡不能设置 `startAtMs` 或 `endAtMs`。",
  "transition-start-range": "`linear`/`via` 的起点必须在上一关键帧时间（含）到当前关键帧时间（不含）之间。",
  "transition-end-range": "`linear`/`via` 的终点必须在上一关键帧时间（不含）到当前关键帧时间（含）之间。",
  "transition-empty-range": "过渡的起点必须早于终点。",
  "via-out-of-arena": "每个途经点坐标都必须是有限数字，且落在场地范围内。",
  "first-keyframe-missing-state": "第一个关键帧的 `states` 必须包含 `objects` 中的全部对象。",
  "duplicate-step-id": "所有步骤的 `id` 必须唯一。",
  "step-out-of-range": "步骤时间 `atMs` 不能超过最后一个关键帧的时间（场景总时长）。",
  "step-order": "步骤必须按 `atMs` 非递减排列。",
} as const;

export type SceneRuleCode = keyof typeof SCENE_RULES;

export function renderSceneRulesMarkdown(): string {
  return Object.entries(SCENE_RULES)
    .map(([code, rule]) => `- \`${code}\`：${rule}`)
    .join("\n");
}

export interface Issue {
  severity: "error";
  code: string;
  message: string;
  path?: string;
}

export type ValidationResult =
  | { ok: true; scene: Scene }
  | { ok: false; issues: Issue[] };

export class SceneValidationError extends Error {
  readonly issues: Issue[];

  constructor(issues: Issue[]) {
    super(
      `场景校验失败（${issues.length} 项）：\n` +
        issues.map((issue) => `- ${issue.message}`).join("\n"),
    );
    this.name = "SceneValidationError";
    this.issues = issues;
  }
}

/**
 * 结构校验（Zod）加语义校验。任何错误都会让调用方拒绝加载场景，
 * 避免播放器在作者不知情的情况下播放一份含义不完整的图。
 */
export function validateScene(input: unknown): ValidationResult {
  const parsed = sceneSchema.safeParse(upgradeLegacyScene(input));
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => ({
        severity: "error" as const,
        code: "schema",
        message: `${formatPath(issue.path)}${formatPath(issue.path) ? ": " : ""}${issue.message}`,
        path: formatPath(issue.path),
      })),
    };
  }
  const issues = semanticIssues(parsed.data);
  return issues.length > 0 ? { ok: false, issues } : { ok: true, scene: parsed.data };
}

export function parseScene(input: unknown): Scene {
  const result = validateScene(input);
  if (!result.ok) throw new SceneValidationError(result.issues);
  return result.scene;
}

/** 读取旧版 diagram/0.1：把已移除的 player 角色映射为素材库的 any，并升级版本号。 */
function upgradeLegacyScene(input: unknown): unknown {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return input;
  const record = input as Record<string, unknown>;
  if (record.version !== "diagram/0.1") return input;
  const objects = Array.isArray(record.objects)
    ? record.objects.map((object) => {
        if (
          typeof object === "object" &&
          object !== null &&
          !Array.isArray(object) &&
          (object as Record<string, unknown>).kind === "actor" &&
          (object as Record<string, unknown>).role === "player"
        ) {
          return { ...(object as Record<string, unknown>), role: "any" };
        }
        return object;
      })
    : record.objects;
  return { ...record, version: SCENE_VERSION, objects };
}

function formatPath(path: readonly PropertyKey[]): string {
  return path.map((part) => String(part)).join(".");
}

function semanticIssues(scene: Scene): Issue[] {
  const issues: Issue[] = [];
  const fail = (code: SceneRuleCode, message: string, path?: string) => {
    issues.push({ severity: "error", code, message, path });
  };

  const objects = new Map<string, Scene["objects"][number]>();
  scene.objects.forEach((object, index) => {
    if (objects.has(object.id)) {
      fail("duplicate-object-id", `对象 ID 重复：${object.id}`, `objects.${index}.id`);
    }
    objects.set(object.id, object);
    if (
      object.kind === "shape" &&
      (object.shape === "ring" || object.shape === "arc") &&
      object.innerRadius >= object.outerRadius
    ) {
      fail(
        "ring-radius",
        `${object.shape === "arc" ? "扇环" : "环形"}对象 ${object.id} 的 innerRadius 必须小于 outerRadius`,
        `objects.${index}`,
      );
    }
  });

  const keyframes = scene.keyframes;
  const keyframeIds = new Set<string>();
  const duration = keyframes[keyframes.length - 1]!.atMs;

  keyframes.forEach((keyframe, index) => {
    const basePath = `keyframes.${index}`;
    if (keyframeIds.has(keyframe.id)) {
      fail("duplicate-keyframe-id", `关键帧 ID 重复：${keyframe.id}`, `${basePath}.id`);
    }
    keyframeIds.add(keyframe.id);

    if (index === 0 && keyframe.atMs !== 0) {
      fail("first-keyframe-time", "第一个关键帧的时间必须是 0", `${basePath}.atMs`);
    }
    if (index > 0 && keyframe.atMs <= keyframes[index - 1]!.atMs) {
      fail(
        "keyframe-time-order",
        `关键帧 ${keyframe.id} 的时间必须晚于上一关键帧`,
        `${basePath}.atMs`,
      );
    }

    for (const [objectId, state] of Object.entries(keyframe.states)) {
      if (!objects.has(objectId)) {
        fail("unknown-state-object", `关键帧 ${keyframe.id} 引用了未定义的对象 ${objectId}`, `${basePath}.states.${objectId}`);
      }
      checkInArena(scene, [state.x, state.y], (message) =>
        fail("state-out-of-arena", `关键帧 ${keyframe.id} 的对象 ${objectId}：${message}`, `${basePath}.states.${objectId}`),
      );
    }

    if (index === 0 && keyframe.transitions && Object.keys(keyframe.transitions).length > 0) {
      fail("first-keyframe-transition", "第一个关键帧不能声明过渡", `${basePath}.transitions`);
    }

    for (const [objectId, transition] of Object.entries(keyframe.transitions ?? {})) {
      const path = `${basePath}.transitions.${objectId}`;
      if (!objects.has(objectId)) {
        fail("unknown-transition-object", `关键帧 ${keyframe.id} 的过渡引用了未定义的对象 ${objectId}`, path);
        continue;
      }
      if (!(objectId in keyframe.states)) {
        fail(
          "transition-without-state",
          `关键帧 ${keyframe.id} 为对象 ${objectId} 声明了过渡，但没有给出该对象在此帧的目标状态`,
          path,
        );
      }
      if (transition.mode !== "via" && transition.via !== undefined) {
        fail("via-mode-mismatch", `对象 ${objectId} 的过渡只有 mode 为 via 时才能携带 via`, path);
      }
      if (transition.mode !== "via" && transition.curve !== undefined) {
        fail("curve-mode-mismatch", `对象 ${objectId} 的过渡只有 mode 为 via 时才能设置 curve`, path);
      }
      if (transition.mode === "via" && (!transition.via || transition.via.length === 0)) {
        fail("via-required", `对象 ${objectId} 的 via 过渡至少需要一个途经点`, path);
      }
      if (transition.mode !== "linear" && transition.mode !== "via") {
        if (transition.startAtMs !== undefined || transition.endAtMs !== undefined) {
          fail("timing-not-supported", `对象 ${objectId} 的 ${transition.mode} 过渡不支持设置起止时间`, path);
        }
        if (transition.easing !== undefined) {
          fail("easing-not-supported", `对象 ${objectId} 的 ${transition.mode} 过渡不支持设置 easing`, path);
        }
        continue;
      }

      const previousAt = index > 0 ? keyframes[index - 1]!.atMs : 0;
      const start = transition.startAtMs ?? previousAt;
      const end = transition.endAtMs ?? keyframe.atMs;
      if (start < previousAt || start >= keyframe.atMs) {
        fail(
          "transition-start-range",
          `对象 ${objectId} 的过渡起点必须在 (${previousAt}, ${keyframe.atMs}) 内`,
          path,
        );
      }
      if (end <= previousAt || end > keyframe.atMs) {
        fail(
          "transition-end-range",
          `对象 ${objectId} 的过渡终点必须在 (${previousAt}, ${keyframe.atMs}] 内`,
          path,
        );
      }
      if (start >= end) {
        fail("transition-empty-range", `对象 ${objectId} 的过渡起点必须早于终点`, path);
      }
      for (const [viaIndex, point] of (transition.via ?? []).entries()) {
        checkInArena(scene, point, (message) =>
          fail("via-out-of-arena", `对象 ${objectId} 的途经点 #${viaIndex + 1}：${message}`, `${path}.via.${viaIndex}`),
        );
      }
    }
  });

  const first = keyframes[0]!;
  for (const objectId of objects.keys()) {
    if (!(objectId in first.states)) {
      fail("first-keyframe-missing-state", `第一个关键帧缺少对象 ${objectId} 的状态`, "keyframes.0.states");
    }
  }

  const stepIds = new Set<string>();
  (scene.steps ?? []).forEach((step, index) => {
    if (stepIds.has(step.id)) {
      fail("duplicate-step-id", `步骤 ID 重复：${step.id}`, `steps.${index}.id`);
    }
    stepIds.add(step.id);
    if (step.atMs > duration) {
      fail("step-out-of-range", `步骤 ${step.id} 的时间超出了场景总时长 ${duration}ms`, `steps.${index}.atMs`);
    }
    if (index > 0 && step.atMs < scene.steps![index - 1]!.atMs) {
      fail("step-order", `步骤 ${step.id} 的时间不能早于上一步`, `steps.${index}.atMs`);
    }
  });

  return issues;
}

function checkInArena(scene: Scene, [x, y]: [number, number], report: (message: string) => void): void {
  const { width, height } = scene.arena;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    report("坐标必须是有限数字");
    return;
  }
  if (x < 0 || x > width || y < 0 || y > height) {
    report(`坐标 (${x}, ${y}) 超出了场地范围 ${width} × ${height}`);
  }
}
