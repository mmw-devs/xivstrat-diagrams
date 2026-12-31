import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import * as Y from "yjs";
import {
  addKeyframe,
  addObject,
  addStep,
  createSceneDoc,
  planAddKeyframe,
  planAddObject,
  planAddStep,
  planKeyframeTime,
  planRemoveKeyframe,
  planRemoveObject,
  planRemoveStep,
  planReorderSteps,
  planUpdateStep,
  readScene,
  removeKeyframe,
  removeObject,
  removeStep,
  reorderSteps,
  syncScene,
  updateKeyframeTime,
  updateStep,
} from "@xivstrat/diagram-editor";
import {
  renderSceneSvg,
  sampleScene,
  validateScene,
  type Scene,
  type SceneObject,
  type SceneState,
  type Step,
} from "@xivstrat/diagram-core";
import {
  AGENT_ENDPOINTS,
  AGENT_SKILL_PATH,
  agentEndpointsFor,
  readAgentSkill,
  sceneRevision,
} from "./agent.ts";
import { createSceneId, createToken, SceneStore } from "./db.ts";
import { RoomManager, SceneNotFoundError } from "./rooms.ts";
import { BODY_LIMIT_BYTES, BODY_LIMIT_LABEL } from "./limits.ts";
import {
  RATE_LIMIT_POLICIES,
  RateLimiter,
  type RateLimitOverrides,
  type RateLimitScope,
} from "./rateLimit.ts";

const DEFAULT_WEB_ROOT = fileURLToPath(new URL("../../web/dist/", import.meta.url));
const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
    readonly headers: Record<string, string> = {},
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
    ...headers,
  });
  response.end(payload);
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > BODY_LIMIT_BYTES) {
      throw new HttpError(413, "body_too_large", `请求体超过 ${BODY_LIMIT_LABEL}`);
    }
    chunks.push(buffer);
  }
  if (total === 0) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "invalid_json", "请求体不是合法的 JSON");
  }
}

function bearerToken(request: IncomingMessage): string | null {
  const header = request.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  return token.length > 0 ? token : null;
}

function rejectUpgrade(socket: import("node:stream").Duplex, status: number, reason: string): void {
  socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}

export interface AppOptions {
  dataDir: string;
  webRoot?: string;
  saveDelayMs?: number;
  maxWaitMs?: number;
  retryDelayMs?: number;
  roomIdleMs?: number;
  /** 覆盖默认令牌桶策略（仅用于测试或特殊部署）。 */
  rateLimits?: RateLimitOverrides;
  /** 令牌桶使用的时钟，默认 Date.now，测试可注入以验证补充令牌。 */
  clock?: () => number;
}

export interface App {
  server: Server;
  store: SceneStore;
  rooms: RoomManager;
  listen(port?: number, host?: string): Promise<number>;
  close(): Promise<void>;
}

export function createApp(options: AppOptions): App {
  const webRoot = resolve(options.webRoot ?? DEFAULT_WEB_ROOT);
  const store = new SceneStore(options.dataDir);
  const limiter = new RateLimiter(options.rateLimits, options.clock);
  const rooms = new RoomManager(store, {
    saveDelayMs: options.saveDelayMs,
    maxWaitMs: options.maxWaitMs,
    retryDelayMs: options.retryDelayMs,
    roomIdleMs: options.roomIdleMs,
  });
  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    try {
      await route(request, response);
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(
          response,
          error.status,
          {
            error: error.code,
            message: error.message,
            ...error.extra,
            ...(error.details === undefined ? {} : { issues: error.details }),
          },
          error.headers,
        );
      } else if (error instanceof SceneNotFoundError) {
        sendJson(response, 404, { error: "scene_not_found", message: error.message });
      } else {
        console.error("[server] request failed", error);
        if (!response.headersSent) {
          sendJson(response, 500, { error: "internal_error", message: "服务器内部错误" });
        } else {
          response.destroy();
        }
      }
    }
  };

  const server = createServer((request, response) => {
    void handle(request, response);
  });

  function authorizeEditor(id: string, request: IncomingMessage): void {
    const token = bearerToken(request);
    if (!token) throw new HttpError(401, "unauthorized", "需要编辑令牌");
    if (!store.getRow(id)) throw new HttpError(404, "scene_not_found", "场景不存在");
    if (!store.verifyEditToken(id, token)) {
      throw new HttpError(403, "forbidden", "编辑令牌无效");
    }
  }

  function enforceRateLimit(scope: RateLimitScope, key: string): void {
    const result = limiter.consume(scope, key);
    if (result.allowed) return;
    const policy = RATE_LIMIT_POLICIES[scope];
    throw new HttpError(
      429,
      "rate_limited",
      `${policy.label}请求过于频繁，请在 ${result.retryAfterSeconds} 秒后重试`,
      undefined,
      { "retry-after": String(result.retryAfterSeconds) },
      { retryAfterSeconds: result.retryAfterSeconds },
    );
  }

  function readRoomScene(id: string) {
    const room = rooms.open(id);
    const raw = readScene(room.doc);
    const validation = validateScene(raw);
    return { room, raw, validation, revision: sceneRevision(raw) };
  }

  async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", "http://localhost");
    const method = request.method ?? "GET";
    const pathname = decodeURIComponent(url.pathname);

    if (method === AGENT_ENDPOINTS.skill.method && pathname === AGENT_ENDPOINTS.skill.path) {
      enforceRateLimit("skill", request.socket.remoteAddress ?? "unknown");
      let text: string;
      try {
        text = await readAgentSkill();
      } catch {
        throw new HttpError(500, "skill_unavailable", `技能文档无法读取：${AGENT_SKILL_PATH}`);
      }
      response.writeHead(200, {
        "content-type": "text/markdown; charset=utf-8",
        "content-length": Buffer.byteLength(text),
        "cache-control": "no-store",
      });
      response.end(text);
      return;
    }

    if (method === "POST" && pathname === "/api/scenes") {
      const body = (await readJson(request)) as { scene?: unknown } | undefined;
      if (!body || typeof body !== "object" || !("scene" in body)) {
        throw new HttpError(400, "missing_scene", "请求体需要包含 scene 字段");
      }
      const validation = validateScene(body.scene);
      if (!validation.ok) {
        throw new HttpError(400, "invalid_scene", "场景校验未通过", validation.issues);
      }
      const scene = validation.scene;
      let id = createSceneId();
      while (store.getRow(id)) id = createSceneId();
      const editToken = createToken();
      const manageToken = createToken();
      const doc = createSceneDoc(scene);
      const state = Y.encodeStateAsUpdate(doc);
      doc.destroy();
      store.createScene(id, scene, editToken, manageToken, state);
      sendJson(response, 201, {
        id,
        editToken,
        manageToken,
        scene,
        version: 1,
        viewUrl: `/s/${id}`,
        editUrl: `/e/${id}#${editToken}`,
      });
      return;
    }

    const agentMatch = /^\/api\/scenes\/([A-Za-z0-9_-]+)\/agent(?:\/(sample|preview\.svg))?$/.exec(pathname);
    if (agentMatch) {
      const id = agentMatch[1]!;
      const action = agentMatch[2];
      if (action === undefined && method === "GET") {
        authorizeEditor(id, request);
        enforceRateLimit("read", id);
        const current = readRoomScene(id);
        sendJson(response, 200, {
          sceneId: id,
          revision: current.revision,
          valid: current.validation.ok,
          scene: current.validation.ok ? current.validation.scene : current.raw,
          issues: current.validation.ok ? [] : current.validation.issues,
          skillUrl: AGENT_ENDPOINTS.skill.path,
          endpoints: agentEndpointsFor(id),
        });
        return;
      }
      if (action === undefined && method === "PUT") {
        authorizeEditor(id, request);
        enforceRateLimit("write", id);
        const body = (await readJson(request)) as
          | { baseRevision?: unknown; scene?: unknown }
          | undefined;
        if (!body || typeof body !== "object" || !("scene" in body)) {
          throw new HttpError(400, "missing_scene", "请求体需要包含 scene 字段");
        }
        if (typeof body.baseRevision !== "string" || body.baseRevision.length === 0) {
          throw new HttpError(
            400,
            "missing_base_revision",
            "请求体需要包含 baseRevision（读取场景接口返回的 revision）",
          );
        }
        const current = readRoomScene(id);
        if (body.baseRevision !== current.revision) {
          sendJson(response, 409, {
            error: "conflict",
            message: "场景在读取后被修改，请重新读取最新场景并合并改动后再提交",
            currentRevision: current.revision,
          });
          return;
        }
        const validation = validateScene(body.scene);
        if (!validation.ok) {
          throw new HttpError(422, "invalid_scene", "场景校验未通过", validation.issues);
        }
        syncScene(current.room.doc, validation.scene, { origin: "agent" });
        const updated = readRoomScene(id);
        if (!updated.validation.ok) {
          throw new HttpError(500, "sync_failed", "写入后场景未通过校验", updated.validation.issues);
        }
        sendJson(response, 200, {
          ok: true,
          changed: updated.revision !== current.revision,
          revision: updated.revision,
          scene: updated.validation.scene,
        });
        return;
      }
      if ((action === "sample" || action === "preview.svg") && method === "GET") {
        authorizeEditor(id, request);
        enforceRateLimit("read", id);
        const room = rooms.open(id);
        const raw = readScene(room.doc);
        if (raw === null) throw new HttpError(404, "scene_not_found", "场景不存在");
        const validation = validateScene(raw);
        if (!validation.ok) {
          throw new HttpError(
            409,
            "invalid_draft",
            "当前草稿未通过校验，无法采样或渲染",
            validation.issues,
          );
        }
        const atMsText = url.searchParams.get("atMs");
        const atMs = atMsText === null || atMsText === "" ? 0 : Number(atMsText);
        if (!Number.isFinite(atMs)) {
          throw new HttpError(400, "invalid_at_ms", "atMs 必须是数字（毫秒）");
        }
        if (action === "sample") {
          sendJson(response, 200, {
            sceneId: id,
            revision: sceneRevision(raw),
            frame: sampleScene(validation.scene, atMs),
          });
          return;
        }
        const svg = renderSceneSvg(validation.scene, atMs);
        response.writeHead(200, {
          "content-type": "image/svg+xml; charset=utf-8",
          "content-length": Buffer.byteLength(svg),
          "cache-control": "no-store",
        });
        response.end(svg);
        return;
      }
      throw new HttpError(405, "method_not_allowed", "不支持的请求方法");
    }

    const structureMatch = /^\/api\/scenes\/([A-Za-z0-9_-]+)\/structure$/.exec(pathname);
    if (structureMatch && method === "POST") {
      const id = structureMatch[1]!;
      const token = bearerToken(request);
      if (!token) throw new HttpError(401, "unauthorized", "需要编辑令牌");
      if (!store.getRow(id)) throw new HttpError(404, "scene_not_found", "场景不存在");
      if (!store.verifyEditToken(id, token) && !store.verifyManageToken(id, token)) {
        throw new HttpError(403, "forbidden", "编辑令牌无效");
      }
      enforceRateLimit("structure", id);
      const body = (await readJson(request)) as { op?: Record<string, unknown> } | undefined;
      const op = body && typeof body === "object" ? body.op : undefined;
      if (!op || typeof op !== "object" || typeof op.type !== "string") {
        throw new HttpError(400, "missing_op", "请求体需要包含 op");
      }
      const room = rooms.open(id);
      const currentRaw = readScene(room.doc);
      const currentValidation = currentRaw === null ? null : validateScene(currentRaw);
      if (!currentValidation || !currentValidation.ok) {
        throw new HttpError(
          409,
          "invalid_draft",
          "当前草稿未通过校验，结构性修改需要先恢复为有效版本",
          currentValidation && !currentValidation.ok ? currentValidation.issues : undefined,
        );
      }
      const current = currentValidation.scene;
      const conflict = (): HttpError =>
        new HttpError(409, "conflict", "场景已被其他人修改，请刷新后重试");

      if (op.type === "add-keyframe") {
        const keyframe = op.keyframe as
          | { id?: unknown; atMs?: unknown; states?: unknown; transitions?: unknown }
          | undefined;
        if (
          !keyframe ||
          typeof keyframe.id !== "string" ||
          typeof keyframe.atMs !== "number" ||
          typeof keyframe.states !== "object" ||
          keyframe.states === null
        ) {
          throw new HttpError(400, "invalid_op", "新增关键帧的参数不完整");
        }
        const last = current.keyframes[current.keyframes.length - 1];
        if (
          !last ||
          op.expectedLastId !== last.id ||
          op.expectedLastAtMs !== last.atMs
        ) {
          throw conflict();
        }
        const step = op.step as Step | undefined;
        if (
          step !== undefined &&
          (!step || typeof step !== "object" || typeof step.id !== "string" || typeof step.title !== "string" || typeof step.atMs !== "number")
        ) {
          throw new HttpError(400, "invalid_op", "新增步骤的参数不完整");
        }
        const plan = planAddKeyframe(current, {
          id: keyframe.id,
          atMs: keyframe.atMs,
          states: keyframe.states as Parameters<typeof planAddKeyframe>[1]["states"],
          transitions: keyframe.transitions as Parameters<typeof planAddKeyframe>[1]["transitions"],
          ...(step ? { step } : {}),
        });
        if (!plan.ok) throw new HttpError(422, "invalid_edit", "新增关键帧后场景未通过校验", plan.issues);
        const isIntermediate = plan.keyframe.atMs < last.atMs;
        if (step || isIntermediate) {
          syncScene(room.doc, plan.scene, { origin: "server-structure" });
        } else {
          addKeyframe(room.doc, plan.keyframe, { origin: "server-structure" });
        }
        sendJson(response, 200, { ok: true, keyframeId: plan.keyframe.id });
        return;
      }

      if (op.type === "remove-keyframe") {
        const keyframeId = op.keyframeId;
        if (typeof keyframeId !== "string" || typeof op.expectedAtMs !== "number") {
          throw new HttpError(400, "invalid_op", "删除关键帧的参数不完整");
        }
        const removeBoundSteps = op.removeBoundSteps === true;
        const existing = current.keyframes.find((keyframe) => keyframe.id === keyframeId);
        if (!existing || existing.atMs !== op.expectedAtMs) throw conflict();
        const plan = planRemoveKeyframe(current, keyframeId, { removeBoundSteps });
        if (!plan.ok) throw new HttpError(422, "invalid_edit", "删除关键帧后场景未通过校验", plan.issues);
        if (removeBoundSteps) {
          syncScene(room.doc, plan.scene, { origin: "server-structure" });
        } else if (!removeKeyframe(room.doc, keyframeId, { origin: "server-structure" })) {
          throw conflict();
        }
        sendJson(response, 200, { ok: true });
        return;
      }

      if (op.type === "update-keyframe-time") {
        const keyframeId = op.keyframeId;
        const atMs = op.atMs;
        if (
          typeof keyframeId !== "string" ||
          typeof atMs !== "number" ||
          typeof op.expectedAtMs !== "number"
        ) {
          throw new HttpError(400, "invalid_op", "修改关键帧时间的参数不完整");
        }
        const syncSteps = op.syncSteps === true;
        const existing = current.keyframes.find((keyframe) => keyframe.id === keyframeId);
        if (!existing || existing.atMs !== op.expectedAtMs) throw conflict();
        const plan = planKeyframeTime(current, keyframeId, atMs, { syncSteps });
        if (!plan.ok) throw new HttpError(422, "invalid_edit", "修改关键帧时间后场景未通过校验", plan.issues);
        if (syncSteps) {
          syncScene(room.doc, plan.scene, { origin: "server-structure" });
        } else if (!updateKeyframeTime(room.doc, keyframeId, atMs, { origin: "server-structure" })) {
          throw conflict();
        }
        sendJson(response, 200, { ok: true });
        return;
      }

      if (op.type === "add-object") {
        const object = op.object as SceneObject | undefined;
        const pose = op.pose as SceneState | undefined;
        if (
          !object ||
          typeof object !== "object" ||
          typeof object.id !== "string" ||
          !pose ||
          typeof pose !== "object" ||
          typeof pose.x !== "number" ||
          typeof pose.y !== "number"
        ) {
          throw new HttpError(400, "invalid_op", "新增对象的参数不完整");
        }
        if (current.objects.some((item) => item.id === object.id)) throw conflict();
        if (op.keyframeId !== undefined) {
          if (typeof op.keyframeId !== "string") throw new HttpError(400, "invalid_op", "keyframeId 必须是字符串");
          if (!current.keyframes.some((item) => item.id === op.keyframeId)) throw conflict();
        }
        const normalizedPose: SceneState = { ...pose, visible: pose.visible ?? true };
        const plan = planAddObject(current, object, normalizedPose, { keyframeId: op.keyframeId as string | undefined });
        if (!plan.ok) throw new HttpError(422, "invalid_edit", "新增对象后场景未通过校验", plan.issues);
        const savedObject = plan.scene.objects.find((item) => item.id === object.id);
        if (!savedObject || !addObject(room.doc, savedObject, normalizedPose, {
          origin: "server-structure",
          keyframeId: op.keyframeId as string | undefined,
        })) {
          throw conflict();
        }
        sendJson(response, 200, { ok: true, objectId: object.id });
        return;
      }

      if (op.type === "remove-object") {
        if (typeof op.objectId !== "string") throw new HttpError(400, "invalid_op", "删除对象的参数不完整");
        if (!current.objects.some((item) => item.id === op.objectId)) throw conflict();
        const plan = planRemoveObject(current, op.objectId);
        if (!plan.ok) throw new HttpError(422, "invalid_edit", "删除对象后场景未通过校验", plan.issues);
        if (!removeObject(room.doc, op.objectId, { origin: "server-structure" })) throw conflict();
        sendJson(response, 200, { ok: true });
        return;
      }

      if (op.type === "add-step") {
        const step = op.step as Step | undefined;
        if (!step || typeof step !== "object" || typeof step.id !== "string" || typeof step.title !== "string" || typeof step.atMs !== "number") {
          throw new HttpError(400, "invalid_op", "新增步骤的参数不完整");
        }
        if (current.steps?.some((item) => item.id === step.id)) throw conflict();
        const plan = planAddStep(current, step);
        if (!plan.ok) throw new HttpError(422, "invalid_edit", "新增步骤后场景未通过校验", plan.issues);
        syncScene(room.doc, plan.scene, { origin: "server-structure" });
        sendJson(response, 200, { ok: true, stepId: step.id });
        return;
      }

      if (op.type === "update-step") {
        const patch = op.patch as Partial<Omit<Step, "id">> | undefined;
        if (typeof op.stepId !== "string" || !patch || typeof patch !== "object") {
          throw new HttpError(400, "invalid_op", "修改步骤的参数不完整");
        }
        const existingStep = current.steps?.find((item) => item.id === op.stepId);
        if (!existingStep) throw conflict();
        if (patch.atMs !== undefined && typeof op.expectedAtMs === "number" && existingStep.atMs !== op.expectedAtMs) {
          throw conflict();
        }
        const plan = planUpdateStep(current, op.stepId, patch);
        if (!plan.ok) throw new HttpError(422, "invalid_edit", "修改步骤后场景未通过校验", plan.issues);
        if (!updateStep(room.doc, op.stepId, patch, { origin: "server-structure" })) throw conflict();
        sendJson(response, 200, { ok: true });
        return;
      }

      if (op.type === "reorder-steps") {
        const stepIds = op.stepIds;
        if (!Array.isArray(stepIds) || stepIds.some((item) => typeof item !== "string")) {
          throw new HttpError(400, "invalid_op", "重排步骤的参数不完整");
        }
        const plan = planReorderSteps(current, stepIds as string[]);
        if (!plan.ok) throw new HttpError(422, "invalid_edit", "重排步骤后场景未通过校验", plan.issues);
        if (!reorderSteps(room.doc, stepIds as string[], { origin: "server-structure" })) throw conflict();
        sendJson(response, 200, { ok: true });
        return;
      }

      if (op.type === "remove-step") {
        if (typeof op.stepId !== "string") throw new HttpError(400, "invalid_op", "删除步骤的参数不完整");
        if (!current.steps?.some((item) => item.id === op.stepId)) throw conflict();
        const plan = planRemoveStep(current, op.stepId);
        if (!plan.ok) throw new HttpError(422, "invalid_edit", "删除步骤后场景未通过校验", plan.issues);
        if (!removeStep(room.doc, op.stepId, { origin: "server-structure" })) throw conflict();
        sendJson(response, 200, { ok: true });
        return;
      }

      throw new HttpError(400, "invalid_op", "不支持的结构性修改");
    }

    const sceneMatch = /^\/api\/scenes\/([A-Za-z0-9_-]+)$/.exec(pathname);
    if (sceneMatch) {
      const id = sceneMatch[1]!;
      if (method === "GET") {
        const scene = store.getScene(id);
        if (!scene) throw new HttpError(404, "scene_not_found", "场景不存在");
        sendJson(response, 200, scene);
        return;
      }
      if (method === "DELETE") {
        const token = bearerToken(request);
        if (!token) throw new HttpError(401, "unauthorized", "需要管理链接里的令牌");
        if (!store.verifyManageToken(id, token)) {
          throw new HttpError(403, "forbidden", "管理令牌无效");
        }
        if (!store.deleteScene(id)) throw new HttpError(404, "scene_not_found", "场景不存在");
        rooms.closeRoom(id);
        sendJson(response, 200, { ok: true });
        return;
      }
      throw new HttpError(405, "method_not_allowed", "不支持的请求方法");
    }

    const verifyMatch = /^\/api\/scenes\/([A-Za-z0-9_-]+)\/edit-token\/verify$/.exec(pathname);
    if (verifyMatch && method === "POST") {
      const id = verifyMatch[1]!;
      if (!store.getRow(id)) throw new HttpError(404, "scene_not_found", "场景不存在");
      const body = (await readJson(request)) as { token?: unknown } | undefined;
      const token = body && typeof body === "object" && typeof body.token === "string" ? body.token : "";
      const valid = token.length > 0 && store.verifyEditToken(id, token);
      sendJson(response, 200, { valid });
      return;
    }

    const rotateMatch = /^\/api\/scenes\/([A-Za-z0-9_-]+)\/edit-token\/rotate$/.exec(pathname);
    if (rotateMatch && method === "POST") {
      const id = rotateMatch[1]!;
      const token = bearerToken(request);
      if (!token) throw new HttpError(401, "unauthorized", "需要管理链接里的令牌");
      if (!store.verifyManageToken(id, token)) {
        throw new HttpError(403, "forbidden", "管理令牌无效");
      }
      if (!store.getRow(id)) throw new HttpError(404, "scene_not_found", "场景不存在");
      const editToken = createToken();
      store.rotateEditToken(id, editToken);
      rooms.disconnectEditors(id);
      sendJson(response, 200, { editToken });
      return;
    }

    const versionsMatch = /^\/api\/scenes\/([A-Za-z0-9_-]+)\/versions(?:\/(\d+))?$/.exec(pathname);
    if (versionsMatch && method === "GET") {
      const id = versionsMatch[1]!;
      if (!store.getRow(id)) throw new HttpError(404, "scene_not_found", "场景不存在");
      const versionText = versionsMatch[2];
      if (versionText === undefined) {
        sendJson(response, 200, { versions: store.listVersions(id) });
        return;
      }
      const version = Number(versionText);
      const found = store.getVersion(id, version);
      if (!found) throw new HttpError(404, "version_not_found", "版本不存在");
      sendJson(response, 200, found);
      return;
    }

    if (pathname.startsWith("/api/")) {
      throw new HttpError(404, "not_found", "接口不存在");
    }

    if (method !== "GET" && method !== "HEAD") {
      throw new HttpError(405, "method_not_allowed", "不支持的请求方法");
    }
    await serveStatic(pathname, method === "HEAD", response);
  }

  async function serveStatic(pathname: string, headOnly: boolean, response: ServerResponse): Promise<void> {
    const relative = normalize(pathname).replace(/^([/\\])+/, "");
    if (relative.startsWith("..") || relative.includes(`..${sep}`)) {
      throw new HttpError(404, "not_found", "文件不存在");
    }
    const candidate = resolve(webRoot, relative);
    if (candidate !== webRoot && !candidate.startsWith(webRoot + sep)) {
      throw new HttpError(404, "not_found", "文件不存在");
    }
    let file = candidate;
    let fileStat = await stat(file).catch(() => null);
    if (!fileStat || !fileStat.isFile()) {
      if (extname(relative) !== "") {
        throw new HttpError(404, "not_found", "文件不存在");
      }
      file = join(webRoot, "index.html");
      fileStat = await stat(file).catch(() => null);
      if (!fileStat || !fileStat.isFile()) {
        sendJson(response, 404, {
          error: "web_not_built",
          message: "前端尚未构建，请先运行 npm run build",
        });
        return;
      }
    }
    const content = await readFile(file);
    response.writeHead(200, {
      "content-type": MIME_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
      "content-length": content.length,
      "cache-control": file.endsWith("index.html") ? "no-cache" : "public, max-age=3600",
    });
    response.end(headOnly ? undefined : content);
  }

  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const match = /^\/ws\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (!match) {
      rejectUpgrade(socket, 404, "Not Found");
      return;
    }
    const id = match[1]!;
    if (!store.getRow(id)) {
      rejectUpgrade(socket, 404, "Not Found");
      return;
    }
    const edit = url.searchParams.get("edit");
    let canEdit = false;
    if (edit !== null) {
      if (store.verifyEditToken(id, edit) || store.verifyManageToken(id, edit)) {
        canEdit = true;
      } else {
        rejectUpgrade(socket, 403, "Forbidden");
        return;
      }
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      rooms.handleConnection(ws, id, canEdit);
    });
  });

  return {
    server,
    store,
    rooms,
    listen(port = 0, host = "127.0.0.1"): Promise<number> {
      return new Promise((resolvePort, reject) => {
        const onError = (error: Error) => reject(error);
        server.once("error", onError);
        server.listen(port, host, () => {
          server.off("error", onError);
          const address = server.address();
          if (address && typeof address === "object") resolvePort(address.port);
          else reject(new Error("服务器未能取得监听端口"));
        });
      });
    },
    close(): Promise<void> {
      return new Promise((resolveClose) => {
        rooms.closeAll();
        for (const client of wss.clients) client.terminate();
        wss.close();
        server.close(() => {
          store.close();
          resolveClose();
        });
        server.closeAllConnections?.();
      });
    },
  };
}
