import { sceneSchema, type Scene } from "./schema.ts";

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
  const parsed = sceneSchema.safeParse(input);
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

function formatPath(path: readonly PropertyKey[]): string {
  return path.map((part) => String(part)).join(".");
}

function semanticIssues(scene: Scene): Issue[] {
  const issues: Issue[] = [];
  const fail = (code: string, message: string, path?: string) => {
    issues.push({ severity: "error", code, message, path });
  };

  const objects = new Map<string, Scene["objects"][number]>();
  scene.objects.forEach((object, index) => {
    if (objects.has(object.id)) {
      fail("duplicate-object-id", `对象 ID 重复：${object.id}`, `objects.${index}.id`);
    }
    objects.set(object.id, object);
    if (object.kind === "shape" && object.shape === "ring" && object.innerRadius >= object.outerRadius) {
      fail(
        "ring-radius",
        `环形对象 ${object.id} 的 innerRadius 必须小于 outerRadius`,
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
      if (transition.mode === "via" && (!transition.via || transition.via.length === 0)) {
        fail("via-required", `对象 ${objectId} 的 via 过渡至少需要一个途经点`, path);
      }
      if (transition.mode !== "linear" && transition.mode !== "via") {
        if (transition.startAtMs !== undefined || transition.endAtMs !== undefined) {
          fail("timing-not-supported", `对象 ${objectId} 的 ${transition.mode} 过渡不支持设置起止时间`, path);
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
