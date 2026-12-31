import type { Scene, SceneObject, SceneState, Step } from "@xivstrat/diagram-core";

export interface SceneView {
  id: string;
  title: string;
  scene: Scene;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSceneResponse {
  id: string;
  editToken: string;
  manageToken: string;
  scene: Scene;
  version: number;
  viewUrl: string;
  editUrl: string;
}

export interface VersionSummary {
  version: number;
  createdAt: string;
}

export type StructureOp =
  | {
      type: "add-keyframe";
      keyframe: {
        id: string;
        atMs: number;
        states: Record<string, { x: number; y: number; rotation?: number; visible?: boolean }>;
        transitions?: Record<string, unknown>;
      };
      expectedLastId: string;
      expectedLastAtMs: number;
      step?: Step;
    }
  | { type: "remove-keyframe"; keyframeId: string; expectedAtMs: number; removeBoundSteps?: boolean }
  | { type: "update-keyframe-time"; keyframeId: string; atMs: number; expectedAtMs: number; syncSteps?: boolean }
  | { type: "add-object"; object: SceneObject; pose: SceneState; keyframeId?: string }
  | { type: "remove-object"; objectId: string }
  | { type: "add-step"; step: Step }
  | {
      type: "update-step";
      stepId: string;
      patch: Partial<Omit<Step, "id">>;
      expectedAtMs?: number;
    }
  | { type: "remove-step"; stepId: string }
  | { type: "reorder-steps"; stepIds: string[] };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new ApiError(0, "network", "连不上服务端，请确认服务已启动");
  }
  let body: any = null;
  const text = await response.text();
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  if (!response.ok) {
    throw new ApiError(
      response.status,
      typeof body?.error === "string" ? body.error : "http_error",
      typeof body?.message === "string" ? body.message : `请求失败（${response.status}）`,
      body?.issues,
    );
  }
  return body as T;
}

function jsonInit(method: string, body?: unknown, token?: string): RequestInit {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  return {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export function createScene(scene: Scene): Promise<CreateSceneResponse> {
  return request<CreateSceneResponse>("/api/scenes", jsonInit("POST", { scene }));
}

export function getScene(id: string): Promise<SceneView> {
  return request<SceneView>(`/api/scenes/${encodeURIComponent(id)}`);
}

export function verifyEditToken(id: string, token: string): Promise<{ valid: boolean }> {
  return request<{ valid: boolean }>(
    `/api/scenes/${encodeURIComponent(id)}/edit-token/verify`,
    jsonInit("POST", { token }),
  );
}

export function rotateEditToken(id: string, manageToken: string): Promise<{ editToken: string }> {
  return request<{ editToken: string }>(
    `/api/scenes/${encodeURIComponent(id)}/edit-token/rotate`,
    jsonInit("POST", undefined, manageToken),
  );
}

export function deleteScene(id: string, manageToken: string): Promise<{ ok: true }> {
  return request<{ ok: true }>(
    `/api/scenes/${encodeURIComponent(id)}`,
    jsonInit("DELETE", undefined, manageToken),
  );
}

export function listVersions(id: string): Promise<{ versions: VersionSummary[] }> {
  return request<{ versions: VersionSummary[] }>(
    `/api/scenes/${encodeURIComponent(id)}/versions`,
  );
}

export function getVersion(id: string, version: number): Promise<{ version: number; scene: Scene; createdAt: string }> {
  return request<{ version: number; scene: Scene; createdAt: string }>(
    `/api/scenes/${encodeURIComponent(id)}/versions/${version}`,
  );
}

export function applyStructure(
  id: string,
  editToken: string,
  op: StructureOp,
): Promise<{ ok: true; keyframeId?: string }> {
  return request<{ ok: true; keyframeId?: string }>(
    `/api/scenes/${encodeURIComponent(id)}/structure`,
    jsonInit("POST", { op }, editToken),
  );
}
