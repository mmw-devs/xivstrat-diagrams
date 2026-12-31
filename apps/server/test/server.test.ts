import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { baseScene } from "../../../packages/diagram-core/test/fixtures.ts";
import {
  SCENE_VERSION,
  renderSceneJsonSchema,
  renderSceneRulesMarkdown,
} from "../../../packages/diagram-core/src/index.ts";
import {
  planAddKeyframe,
  readScene,
  setObjectState,
  setTransition,
} from "../../../packages/diagram-editor/src/index.ts";
import { AGENT_ENDPOINTS, sceneRevision } from "../src/agent.ts";
import { createApp, type App, type AppOptions } from "../src/app.ts";
import { BODY_LIMIT_BYTES, BODY_LIMIT_LABEL } from "../src/limits.ts";
import {
  RATE_LIMIT_POLICIES,
  describeRateLimitPolicy,
  rateLimitKeyLabel,
} from "../src/rateLimit.ts";

interface ApiResult {
  status: number;
  body: any;
  headers: Headers;
}

function api(
  baseUrl: string,
  method: string,
  path: string,
  body?: unknown,
  token?: string,
): Promise<ApiResult> {
  return fetch(baseUrl + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(async (response) => ({
    status: response.status,
    body: await response.json().catch(() => null),
    headers: response.headers,
  }));
}

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 3000, label = "condition"): Promise<void> {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolveWait) => setTimeout(resolveWait, 20));
  }
}

class TestClient {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  readonly ws: WebSocket;
  private readonly send = (payload: Uint8Array) => {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(payload);
  };

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === "remote") return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, 0);
      syncProtocol.writeUpdate(encoder, update);
      this.send(encoding.toUint8Array(encoder));
    });
    this.awareness.on(
      "update",
      (
        changes: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        if (origin === "remote-aw") return;
        const changed = [...changes.added, ...changes.updated, ...changes.removed];
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, 1);
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed),
        );
        this.send(encoding.toUint8Array(encoder));
      },
    );
    this.ws.on("open", () => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, 0);
      syncProtocol.writeSyncStep1(encoder, this.doc);
      this.send(encoding.toUint8Array(encoder));
      const query = encoding.createEncoder();
      encoding.writeVarUint(query, 3);
      this.send(encoding.toUint8Array(query));
      if (this.awareness.getLocalState() !== null) {
        const awareness = encoding.createEncoder();
        encoding.writeVarUint(awareness, 1);
        encoding.writeVarUint8Array(
          awareness,
          awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID]),
        );
        this.send(encoding.toUint8Array(awareness));
      }
    });
    this.ws.on("message", (data) => this.onMessage(new Uint8Array(data as Buffer)));
  }

  private onMessage(payload: Uint8Array): void {
    const decoder = decoding.createDecoder(payload);
    const messageType = decoding.readVarUint(decoder);
    if (messageType === 0) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, 0);
      syncProtocol.readSyncMessage(decoder, encoder, this.doc, "remote");
      if (encoding.length(encoder) > 1) this.send(encoding.toUint8Array(encoder));
    } else if (messageType === 1) {
      const update = decoding.readVarUint8Array(decoder);
      awarenessProtocol.applyAwarenessUpdate(this.awareness, update, "remote-aw");
    }
  }

  setLocalAwareness(state: Record<string, unknown>): void {
    this.awareness.setLocalState(state);
  }

  close(): Promise<void> {
    this.doc.destroy();
    this.awareness.destroy();
    return new Promise((resolveClose) => {
      if (this.ws.readyState === WebSocket.CLOSED) return resolveClose();
      this.ws.once("close", () => resolveClose());
      this.ws.close();
    });
  }
}

async function setup(
  t: import("node:test").TestContext,
  options: Partial<Omit<AppOptions, "dataDir" | "webRoot">> = {},
): Promise<{ app: App; baseUrl: string }> {
  const dir = await mkdtemp(join(tmpdir(), "xivstrat-server-"));
  const app = createApp({ dataDir: dir, webRoot: join(dir, "missing-web"), saveDelayMs: 40, ...options });
  const port = await app.listen(0, "127.0.0.1");
  t.after(async () => {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });
  return { app, baseUrl: `http://127.0.0.1:${port}` };
}

test("创建场景、读取场景与非法场景校验", async (t) => {
  const { app, baseUrl } = await setup(t);
  const scene = baseScene();
  const created = await api(baseUrl, "POST", "/api/scenes", { scene });
  assert.equal(created.status, 201);
  assert.ok(created.body.id);
  assert.ok(created.body.editToken);
  assert.ok(created.body.manageToken);
  assert.equal(created.body.version, 1);
  assert.equal(created.body.viewUrl, `/s/${created.body.id}`);
  assert.match(created.body.editUrl, new RegExp(`^/e/${created.body.id}#`));

  const fetched = await api(baseUrl, "GET", `/api/scenes/${created.body.id}`);
  assert.equal(fetched.status, 200);
  assert.deepEqual(fetched.body.scene, scene);
  assert.equal(fetched.body.version, 1);

  const token = app.store.getRow(created.body.id)!;
  assert.notEqual(token.edit_hash, created.body.editToken);
  assert.notEqual(token.manage_hash, created.body.manageToken);

  const invalid = await api(baseUrl, "POST", "/api/scenes", { scene: { ...scene, keyframes: [] } });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error, "invalid_scene");
  assert.ok(invalid.body.issues.length > 0);

  const missing = await api(baseUrl, "GET", "/api/scenes/doesnotexist");
  assert.equal(missing.status, 404);
  assert.equal((await api(baseUrl, "POST", "/api/scenes", {})).status, 400);
  assert.equal((await api(baseUrl, "GET", "/api/unknown")).status, 404);
});

test("两个人同时编辑同一个场景，编辑实时同步并生成正式版本", async (t) => {
  const { app, baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const wsUrl = `ws://127.0.0.1:${new URL(baseUrl).port}/ws/${id}?edit=${editToken}`;

  const alice = new TestClient(wsUrl);
  const bob = new TestClient(wsUrl);
  t.after(async () => {
    await alice.close();
    await bob.close();
  });

  await waitFor(
    () => (readScene(alice.doc) as { objects?: unknown[] } | null)?.objects?.length === 3,
    3000,
    "alice initial sync",
  );
  await waitFor(
    () => (readScene(bob.doc) as { objects?: unknown[] } | null)?.objects?.length === 3,
    3000,
    "bob initial sync",
  );

  setObjectState(alice.doc, "k2", "a", { x: 150, y: 170 }, { origin: "alice" });
  setObjectState(bob.doc, "k2", "b", { x: 40, y: 190 }, { origin: "bob" });

  await waitFor(() => {
    const scene = readScene(alice.doc) as {
      keyframes?: Array<{ id: string; states: Record<string, { x: number; y: number }> }>;
    } | null;
    const k2 = scene?.keyframes?.find((item) => item.id === "k2");
    return k2?.states.a?.x === 150 && k2?.states.b?.x === 40;
  }, 3000, "edits propagated to alice");

  await waitFor(async () => {
    const result = await api(baseUrl, "GET", `/api/scenes/${id}`);
    return result.body?.version === 2;
  }, 3000, "official version 2");

  const current = await api(baseUrl, "GET", `/api/scenes/${id}`);
  assert.equal(current.body.version, 2);
  const k2 = current.body.scene.keyframes.find((item: { id: string }) => item.id === "k2");
  assert.deepEqual(k2.states.a, { x: 150, y: 170 });
  assert.deepEqual(k2.states.b, { x: 40, y: 190 });

  const versions = await api(baseUrl, "GET", `/api/scenes/${id}/versions`);
  assert.deepEqual(
    versions.body.versions.map((item: { version: number }) => item.version),
    [2, 1],
  );
  const first = await api(baseUrl, "GET", `/api/scenes/${id}/versions/1`);
  assert.equal(first.body.version, 1);
  assert.deepEqual(first.body.scene, baseScene());

  app.rooms.flush(id);
  const afterFlush = await api(baseUrl, "GET", `/api/scenes/${id}/versions`);
  assert.equal(afterFlush.body.versions.length, 2);
});

test("无编辑令牌的连接只能看不能改，编辑令牌可以轮换", async (t) => {
  const { app, baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken, manageToken } = created.body;
  const port = new URL(baseUrl).port;
  const viewer = new TestClient(`ws://127.0.0.1:${port}/ws/${id}`);
  t.after(async () => {
    await viewer.close();
  });

  await waitFor(
    () => (readScene(viewer.doc) as { objects?: unknown[] } | null)?.objects?.length === 3,
    3000,
    "viewer initial sync",
  );

  setObjectState(viewer.doc, "k2", "a", { x: 5, y: 5 }, { origin: "viewer" });
  await new Promise((resolveWait) => setTimeout(resolveWait, 150));
  app.rooms.flush(id);
  const unchanged = await api(baseUrl, "GET", `/api/scenes/${id}`);
  const unchangedK2 = unchanged.body.scene.keyframes.find((item: { id: string }) => item.id === "k2");
  assert.equal(unchangedK2.states.a.x, 180);

  const rejected = await new Promise<number>((resolveCode) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws/${id}?edit=wrong-token`);
    socket.on("unexpected-response", (_request, response) => resolveCode(response.statusCode ?? 0));
    socket.on("error", () => undefined);
  });
  assert.equal(rejected, 403);

  const rotateWithoutAuth = await api(baseUrl, "POST", `/api/scenes/${id}/edit-token/rotate`, {});
  assert.equal(rotateWithoutAuth.status, 401);
  const rotateWithEdit = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/edit-token/rotate`,
    {},
    editToken,
  );
  assert.equal(rotateWithEdit.status, 403);

  const rotated = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/edit-token/rotate`,
    {},
    manageToken,
  );
  assert.equal(rotated.status, 200);
  assert.ok(rotated.body.editToken);
  assert.notEqual(rotated.body.editToken, editToken);

  const oldRejected = await new Promise<number>((resolveCode) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws/${id}?edit=${editToken}`);
    socket.on("unexpected-response", (_request, response) => resolveCode(response.statusCode ?? 0));
    socket.on("error", () => undefined);
  });
  assert.equal(oldRejected, 403);

  const editor = new TestClient(`ws://127.0.0.1:${port}/ws/${id}?edit=${rotated.body.editToken}`);
  t.after(async () => {
    await editor.close();
  });
  await waitFor(
    () => (readScene(editor.doc) as { objects?: unknown[] } | null)?.objects?.length === 3,
    3000,
    "rotated editor sync",
  );
  setObjectState(editor.doc, "k2", "b", { x: 11, y: 11 }, { origin: "editor" });
  await waitFor(async () => {
    const result = await api(baseUrl, "GET", `/api/scenes/${id}`);
    return result.body?.version === 2;
  }, 3000, "rotated editor save");
});

test("在线状态在成员之间同步（含光标、选中对象与所在关键帧），断开后清理", async (t) => {
  const { baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const port = new URL(baseUrl).port;
  const url = `ws://127.0.0.1:${port}/ws/${id}?edit=${editToken}`;
  const alice = new TestClient(url);
  const bob = new TestClient(url);
  t.after(async () => {
    await alice.close();
    await bob.close();
  });

  alice.setLocalAwareness({
    user: { name: "Alice", color: "#1f8a70" },
    presence: { keyframeId: "k1", selectedObjectIds: ["a", "b"], cursor: { x: 400, y: 300 } },
  });
  bob.setLocalAwareness({ user: { name: "Bob", color: "#c97a2b" } });
  await waitFor(() => {
    const states = Array.from(bob.awareness.getStates().values());
    return states.some(
      (state) =>
        state.user?.name === "Alice" &&
        state.presence?.keyframeId === "k1" &&
        state.presence?.selectedObjectIds?.length === 2 &&
        state.presence?.cursor?.x === 400 &&
        state.presence?.cursor?.y === 300,
    );
  }, 3000, "alice awareness with presence visible to bob");

  const aliceId = alice.doc.clientID;
  await alice.close();
  await waitFor(() => !bob.awareness.getStates().has(aliceId), 3000, "alice awareness removed");
});

test("删除场景需要管理令牌，删除后房间关闭且无法再访问", async (t) => {
  const { app, baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken, manageToken } = created.body;

  assert.equal((await api(baseUrl, "DELETE", `/api/scenes/${id}`)).status, 401);
  assert.equal(
    (await api(baseUrl, "DELETE", `/api/scenes/${id}`, undefined, editToken)).status,
    403,
  );
  const removed = await api(baseUrl, "DELETE", `/api/scenes/${id}`, undefined, manageToken);
  assert.equal(removed.status, 200);
  assert.equal((await api(baseUrl, "GET", `/api/scenes/${id}`)).status, 404);
  assert.equal(app.rooms.rooms.has(id), false);
});

test("服务端收到无效场景更新时不生成正式版本", async (t) => {
  const { app, baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const port = new URL(baseUrl).port;
  const client = new TestClient(`ws://127.0.0.1:${port}/ws/${id}?edit=${editToken}`);
  t.after(async () => {
    await client.close();
  });
  await waitFor(
    () => (readScene(client.doc) as { objects?: unknown[] } | null)?.objects?.length === 3,
    3000,
    "client sync",
  );
  // 把对象坐标改到场地之外，制造一个通过结构但通不过语义校验的文档
  client.doc.transact(() => {
    const keyframes = client.doc.getMap<any>("scene").get("keyframes") as Y.Map<any>;
    const k2 = keyframes.get("k2") as Y.Map<any>;
    const stateA = (k2.get("states") as Y.Map<any>).get("a") as Y.Map<any>;
    stateA.set("x", 9999);
  }, "invalid-edit");
  await waitFor(() => {
    const scene = readScene(client.doc) as {
      keyframes?: Array<{ id: string; states: Record<string, { x: number }> }>;
    } | null;
    return scene?.keyframes?.find((item) => item.id === "k2")?.states.a?.x === 9999;
  }, 3000, "invalid edit applied locally");
  await new Promise((resolveWait) => setTimeout(resolveWait, 120));
  app.rooms.flush(id);
  const current = await api(baseUrl, "GET", `/api/scenes/${id}`);
  assert.equal(current.body.version, 1);
  const versions = await api(baseUrl, "GET", `/api/scenes/${id}/versions`);
  assert.equal(versions.body.versions.length, 1);
});

test("编辑令牌校验接口只回答是否有效", async (t) => {
  const { baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const good = await api(baseUrl, "POST", `/api/scenes/${id}/edit-token/verify`, { token: editToken });
  assert.equal(good.status, 200);
  assert.deepEqual(good.body, { valid: true });
  const bad = await api(baseUrl, "POST", `/api/scenes/${id}/edit-token/verify`, { token: "wrong" });
  assert.deepEqual(bad.body, { valid: false });
  const missingToken = await api(baseUrl, "POST", `/api/scenes/${id}/edit-token/verify`, {});
  assert.deepEqual(missingToken.body, { valid: false });
  const missingScene = await api(baseUrl, "POST", `/api/scenes/nope/edit-token/verify`, { token: "x" });
  assert.equal(missingScene.status, 404);
});

test("结构性修改由服务端串行校验，同时追加关键帧只有一个成功", async (t) => {
  const { app, baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const port = new URL(baseUrl).port;
  const url = `ws://127.0.0.1:${port}/ws/${id}?edit=${editToken}`;
  const alice = new TestClient(url);
  const bob = new TestClient(url);
  t.after(async () => {
    await alice.close();
    await bob.close();
  });
  await waitFor(
    () => (readScene(alice.doc) as { keyframes?: unknown[] } | null)?.keyframes?.length === 3,
    3000,
    "alice sync",
  );
  await waitFor(
    () => (readScene(bob.doc) as { keyframes?: unknown[] } | null)?.keyframes?.length === 3,
    3000,
    "bob sync",
  );
  const current = readScene(alice.doc) as Parameters<typeof planAddKeyframe>[0];
  const planA = planAddKeyframe(current, { id: "k-add-a" });
  const planB = planAddKeyframe(current, { id: "k-add-b" });
  assert.ok(planA.ok && planB.ok);
  const last = current.keyframes[current.keyframes.length - 1]!;
  const op = (keyframe: unknown) => ({
    type: "add-keyframe" as const,
    keyframe,
    expectedLastId: last.id,
    expectedLastAtMs: last.atMs,
  });
  const [resultA, resultB] = await Promise.all([
    api(baseUrl, "POST", `/api/scenes/${id}/structure`, { op: op(planA.keyframe) }, editToken),
    api(baseUrl, "POST", `/api/scenes/${id}/structure`, { op: op(planB.keyframe) }, editToken),
  ]);
  assert.deepEqual([resultA.status, resultB.status].sort(), [200, 409]);
  await waitFor(
    () => (readScene(alice.doc) as { keyframes?: unknown[] } | null)?.keyframes?.length === 4,
    3000,
    "single added keyframe synced",
  );
  await waitFor(
    () => (readScene(bob.doc) as { keyframes?: unknown[] } | null)?.keyframes?.length === 4,
    3000,
    "single added keyframe synced to bob",
  );
  await waitFor(async () => {
    const view = await api(baseUrl, "GET", `/api/scenes/${id}`);
    return view.body?.version === 2;
  }, 3000, "structure version saved");
  const saved = await api(baseUrl, "GET", `/api/scenes/${id}`);
  assert.equal(saved.body.scene.keyframes.length, 4);
  app.rooms.flush(id);
});

test("两人同时给不同对象首次设置过渡，合并后两张过渡都保留", async (t) => {
  const { app, baseUrl } = await setup(t);
  const scene = baseScene();
  delete scene.keyframes[2]!.transitions;
  const created = await api(baseUrl, "POST", "/api/scenes", { scene });
  const { id, editToken } = created.body;
  const port = new URL(baseUrl).port;
  const url = `ws://127.0.0.1:${port}/ws/${id}?edit=${editToken}`;
  const alice = new TestClient(url);
  const bob = new TestClient(url);
  t.after(async () => {
    await alice.close();
    await bob.close();
  });
  await waitFor(
    () => (readScene(alice.doc) as { keyframes?: unknown[] } | null)?.keyframes?.length === 3,
    3000,
    "alice sync",
  );
  await waitFor(
    () => (readScene(bob.doc) as { keyframes?: unknown[] } | null)?.keyframes?.length === 3,
    3000,
    "bob sync",
  );
  setTransition(alice.doc, "k2", "a", { mode: "cut" }, { origin: "alice" });
  setTransition(bob.doc, "k2", "b", { mode: "hold" }, { origin: "bob" });
  await waitFor(() => {
    const current = readScene(alice.doc) as {
      keyframes?: Array<{ id: string; transitions?: Record<string, { mode: string }> }>;
    } | null;
    const k2 = current?.keyframes?.find((item) => item.id === "k2");
    return k2?.transitions?.a?.mode === "cut" && k2?.transitions?.b?.mode === "hold";
  }, 3000, "both transitions merged");
  await waitFor(async () => {
    const view = await api(baseUrl, "GET", `/api/scenes/${id}`);
    const k2 = view.body?.scene?.keyframes?.find((item: { id: string }) => item.id === "k2");
    return k2?.transitions?.a?.mode === "cut" && k2?.transitions?.b?.mode === "hold";
  }, 3000, "both transitions saved");
  app.rooms.flush(id);
});

test("草稿未通过校验时拒绝结构性修改", async (t) => {
  const { app, baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const port = new URL(baseUrl).port;
  const client = new TestClient(`ws://127.0.0.1:${port}/ws/${id}?edit=${editToken}`);
  t.after(async () => {
    await client.close();
  });
  await waitFor(
    () => (readScene(client.doc) as { keyframes?: unknown[] } | null)?.keyframes?.length === 3,
    3000,
    "client sync",
  );
  client.doc.transact(() => {
    const keyframes = client.doc.getMap<any>("scene").get("keyframes") as Y.Map<any>;
    const k2 = keyframes.get("k2") as Y.Map<any>;
    const stateA = (k2.get("states") as Y.Map<any>).get("a") as Y.Map<any>;
    stateA.set("x", 9999);
  }, "invalid-edit");
  await waitFor(() => {
    const scene = readScene(client.doc) as {
      keyframes?: Array<{ id: string; states: Record<string, { x: number }> }>;
    } | null;
    return scene?.keyframes?.find((item) => item.id === "k2")?.states.a?.x === 9999;
  }, 3000, "invalid edit applied locally");
  await waitFor(() => {
    const room = app.rooms.rooms.get(id);
    if (!room) return false;
    const raw = readScene(room.doc) as {
      keyframes?: Array<{ id: string; states: Record<string, { x: number }> }>;
    } | null;
    return raw?.keyframes?.find((item) => item.id === "k2")?.states.a?.x === 9999;
  }, 3000, "invalid draft reached server");
  const rejected = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    { op: { type: "remove-keyframe", keyframeId: "k2", expectedAtMs: 2000 } },
    editToken,
  );
  assert.equal(rejected.status, 409);
  assert.equal(rejected.body.error, "invalid_draft");
});

test("落盘失败后保留修改并自动重试成功", async (t) => {
  const { app, baseUrl } = await setup(t, { retryDelayMs: 30, maxWaitMs: 120 });
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const port = new URL(baseUrl).port;
  const client = new TestClient(`ws://127.0.0.1:${port}/ws/${id}?edit=${editToken}`);
  t.after(async () => {
    await client.close();
  });
  await waitFor(
    () => (readScene(client.doc) as { keyframes?: unknown[] } | null)?.keyframes?.length === 3,
    3000,
    "client sync",
  );
  const original = app.store.saveSnapshot.bind(app.store);
  let failures = 1;
  let attempts = 0;
  app.store.saveSnapshot = (...args) => {
    attempts += 1;
    if (failures > 0) {
      failures -= 1;
      throw new Error("simulated disk failure");
    }
    return original(...args);
  };
  setObjectState(client.doc, "k2", "a", { x: 150, y: 170 }, { origin: "alice" });
  await waitFor(() => attempts >= 2, 3000, "persist retried");
  await waitFor(async () => {
    const view = await api(baseUrl, "GET", `/api/scenes/${id}`);
    const k2 = view.body?.scene?.keyframes?.find((item: { id: string }) => item.id === "k2");
    return view.body?.version === 2 && k2?.states?.a?.x === 150;
  }, 3000, "retried snapshot saved");
  app.rooms.flush(id);
});

test("房间没有连接且已落盘后会被回收", async (t) => {
  const { app, baseUrl } = await setup(t, { roomIdleMs: 80 });
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const port = new URL(baseUrl).port;
  const client = new TestClient(`ws://127.0.0.1:${port}/ws/${id}?edit=${editToken}`);
  await waitFor(
    () => (readScene(client.doc) as { keyframes?: unknown[] } | null)?.keyframes?.length === 3,
    3000,
    "client sync",
  );
  setObjectState(client.doc, "k2", "a", { x: 150, y: 170 }, { origin: "alice" });
  await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  await client.close();
  await waitFor(() => !app.rooms.rooms.has(id), 3000, "idle room closed");
  const view = await api(baseUrl, "GET", `/api/scenes/${id}`);
  assert.equal(view.body.version, 2);
  const k2 = view.body.scene.keyframes.find((item: { id: string }) => item.id === "k2");
  assert.equal(k2.states.a.x, 150);
});

test("两人同时拖动同一对象的 x 与 y，字段级修改都能保留", async (t) => {
  const { app, baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const port = new URL(baseUrl).port;
  const url = `ws://127.0.0.1:${port}/ws/${id}?edit=${editToken}`;
  const alice = new TestClient(url);
  const bob = new TestClient(url);
  t.after(async () => {
    await alice.close();
    await bob.close();
  });
  await waitFor(
    () => (readScene(alice.doc) as { keyframes?: unknown[] } | null)?.keyframes?.length === 3,
    3000,
    "alice sync",
  );
  await waitFor(
    () => (readScene(bob.doc) as { keyframes?: unknown[] } | null)?.keyframes?.length === 3,
    3000,
    "bob sync",
  );
  setObjectState(alice.doc, "k2", "a", { x: 150 }, { origin: "alice" });
  setObjectState(bob.doc, "k2", "a", { y: 170 }, { origin: "bob" });
  await waitFor(() => {
    const scene = readScene(alice.doc) as {
      keyframes?: Array<{ id: string; states: Record<string, { x: number; y: number }> }>;
    } | null;
    const a = scene?.keyframes?.find((item) => item.id === "k2")?.states.a;
    return a?.x === 150 && a?.y === 170;
  }, 3000, "x and y merged");
  await waitFor(async () => {
    const view = await api(baseUrl, "GET", `/api/scenes/${id}`);
    const a = view.body?.scene?.keyframes?.find((item: { id: string }) => item.id === "k2")?.states?.a;
    return view.body?.version === 2 && a?.x === 150 && a?.y === 170;
  }, 3000, "merged state saved");
  app.rooms.flush(id);
});

test("对象与步骤的结构性操作由服务端按最新文档应用", async (t) => {
  const { baseUrl } = await setup(t);
  const initialScene = baseScene();
  initialScene.steps = [{ id: "start", title: "开始", atMs: 0 }];
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: initialScene });
  const { id, editToken } = created.body;
  const addObject = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    {
      op: {
        type: "add-object",
        keyframeId: "k1",
        object: { id: "o_new", kind: "shape", shape: "circle", radius: 10 },
        pose: { x: 50, y: 50 },
      },
    },
    editToken,
  );
  assert.equal(addObject.status, 200);
  await waitFor(async () => (await api(baseUrl, "GET", `/api/scenes/${id}`)).body.version === 2, 3000, "object add saved");
  let scene = (await api(baseUrl, "GET", `/api/scenes/${id}`)).body.scene;
  assert.equal(scene.objects.some((item: { id: string }) => item.id === "o_new"), true);
  assert.equal(scene.keyframes.find((item: { id: string }) => item.id === "k0").states.o_new.visible, false);
  assert.equal(scene.keyframes.find((item: { id: string }) => item.id === "k1").states.o_new.visible, true);

  const addStep = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    { op: { type: "add-step", step: { id: "s_new", title: "新步骤", atMs: 1500 } } },
    editToken,
  );
  assert.equal(addStep.status, 200);
  await waitFor(async () => (await api(baseUrl, "GET", `/api/scenes/${id}`)).body.version === 3, 3000, "step add saved");
  const updateStep = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    { op: { type: "update-step", stepId: "s_new", patch: { atMs: 1800 }, expectedAtMs: 1500 } },
    editToken,
  );
  assert.equal(updateStep.status, 200);
  await waitFor(async () => (await api(baseUrl, "GET", `/api/scenes/${id}`)).body.version === 4, 3000, "step update saved");
  const staleUpdate = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    { op: { type: "update-step", stepId: "s_new", patch: { atMs: 1900 }, expectedAtMs: 1500 } },
    editToken,
  );
  assert.equal(staleUpdate.status, 409);
  scene = (await api(baseUrl, "GET", `/api/scenes/${id}`)).body.scene;
  assert.equal(scene.steps.find((item: { id: string }) => item.id === "s_new").atMs, 1800);

  const removeStep = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    { op: { type: "remove-step", stepId: "s_new" } },
    editToken,
  );
  assert.equal(removeStep.status, 200);
  await waitFor(async () => (await api(baseUrl, "GET", `/api/scenes/${id}`)).body.version === 5, 3000, "step remove saved");
  const removeObject = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    { op: { type: "remove-object", objectId: "o_new" } },
    editToken,
  );
  assert.equal(removeObject.status, 200);
  await waitFor(async () => (await api(baseUrl, "GET", `/api/scenes/${id}`)).body.version === 6, 3000, "object remove saved");
  scene = (await api(baseUrl, "GET", `/api/scenes/${id}`)).body.scene;
  assert.equal(scene.objects.some((item: { id: string }) => item.id === "o_new"), false);
  assert.equal(scene.keyframes.every((item: { objectId?: string }) => item.objectId === undefined), true);
  assert.equal(scene.steps.some((item: { id: string }) => item.id === "s_new"), false);
});

test("步骤重排由服务端分配时间槽并校验", async (t) => {
  const { baseUrl } = await setup(t);
  const initialScene = baseScene();
  initialScene.steps = [
    { id: "s1", title: "一", atMs: 0 },
    { id: "s2", title: "二", atMs: 500 },
    { id: "s3", title: "三", atMs: 2000 },
  ];
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: initialScene });
  const { id, editToken } = created.body;
  const reordered = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    { op: { type: "reorder-steps", stepIds: ["s3", "s1", "s2"] } },
    editToken,
  );
  assert.equal(reordered.status, 200);
  await waitFor(async () => (await api(baseUrl, "GET", `/api/scenes/${id}`)).body.version === 2, 3000, "step reorder saved");
  const scene = (await api(baseUrl, "GET", `/api/scenes/${id}`)).body.scene;
  assert.deepEqual(
    scene.steps.map((step: { id: string; atMs: number }) => [step.id, step.atMs]),
    [["s3", 0], ["s1", 500], ["s2", 2000]],
  );
  const invalid = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    { op: { type: "reorder-steps", stepIds: ["s1", "s2"] } },
    editToken,
  );
  assert.equal(invalid.status, 422);
});

test("服务端删除对象会清理所有关键帧中的状态与过渡", async (t) => {
  const { baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const removed = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    { op: { type: "remove-object", objectId: "a" } },
    editToken,
  );
  assert.equal(removed.status, 200);
  await waitFor(async () => (await api(baseUrl, "GET", `/api/scenes/${id}`)).body.version === 2, 3000, "object remove saved");
  const scene = (await api(baseUrl, "GET", `/api/scenes/${id}`)).body.scene;
  assert.equal(scene.objects.some((item: { id: string }) => item.id === "a"), false);
  assert.equal(scene.keyframes.every((item: { states: Record<string, unknown>; transitions?: Record<string, unknown> }) => !("a" in item.states) && !(item.transitions && "a" in item.transitions)), true);
});

test("Agent 接口：技能文档、读取草稿、带 revision 写入并实时同步给编辑者", async (t) => {
  const { baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken, manageToken } = created.body;
  const agentPath = `/api/scenes/${id}/agent`;

  const skillResponse = await fetch(`${baseUrl}/api/agent/skill`);
  assert.equal(skillResponse.status, 200);
  assert.match(skillResponse.headers.get("content-type") ?? "", /text\/markdown/);
  const skill = await skillResponse.text();
  assert.match(skill, /动态站位图编辑技能/);
  assert.match(skill, /baseRevision/);
  assert.doesNotMatch(skill, /\{\{[A-Z_]+\}\}/, "技能模板不应残留未替换的占位符");
  assert.ok(skill.includes(SCENE_VERSION));
  assert.ok(skill.includes(renderSceneJsonSchema()), "技能文档应包含由 Zod 生成的 JSON Schema");
  assert.ok(skill.includes(renderSceneRulesMarkdown()), "技能文档应包含 SCENE_RULES 生成的规则表");
  for (const endpoint of Object.values(AGENT_ENDPOINTS)) {
    const query = "query" in endpoint && endpoint.query ? `?${endpoint.query}` : "";
    assert.ok(
      skill.includes(`\`${endpoint.path}${query}\``),
      `技能文档缺少接口 ${endpoint.method} ${endpoint.path}`,
    );
  }
  for (const endpoint of Object.values(AGENT_ENDPOINTS)) {
    const policy = RATE_LIMIT_POLICIES[endpoint.rateLimit];
    assert.ok(
      skill.includes(describeRateLimitPolicy(policy)),
      `技能文档缺少接口 ${endpoint.method} ${endpoint.path} 的限流说明`,
    );
    assert.ok(skill.includes(rateLimitKeyLabel(policy)));
  }
  assert.ok(skill.includes(describeRateLimitPolicy(RATE_LIMIT_POLICIES.structure)));
  assert.ok(skill.includes("429 rate_limited"));
  assert.ok(skill.includes("Retry-After"));
  assert.ok(skill.includes("retryAfterSeconds"));
  assert.ok(skill.includes(BODY_LIMIT_LABEL));
  assert.ok(skill.includes("编辑令牌（不是管理令牌）"));
  assert.doesNotMatch(skill, /管理令牌也可以/);

  assert.equal((await api(baseUrl, "GET", agentPath)).status, 401);
  assert.equal((await api(baseUrl, "GET", agentPath, undefined, "wrong")).status, 403);
  assert.equal((await api(baseUrl, "GET", "/api/scenes/missing/agent", undefined, editToken)).status, 404);

  const read = await api(baseUrl, "GET", agentPath, undefined, editToken);
  assert.equal(read.status, 200);
  assert.equal(read.body.valid, true);
  assert.deepEqual(read.body.scene, baseScene());
  assert.match(read.body.revision, /^sha256:[0-9a-f]{64}$/);
  assert.equal(read.body.endpoints.write, agentPath);
  assert.equal((await api(baseUrl, "GET", agentPath, undefined, manageToken)).status, 403);

  const client = new TestClient(`ws://127.0.0.1:${new URL(baseUrl).port}/ws/${id}?edit=${editToken}`);
  t.after(() => client.close());
  await waitFor(
    () => (readScene(client.doc) as { objects?: unknown[] } | null)?.objects?.length === 3,
    3000,
    "editor sync",
  );

  const next = { ...baseScene(), title: "Agent 改过的标题" };
  next.keyframes[2]!.states.a = { x: 150, y: 170 };
  const stale = await api(baseUrl, "PUT", agentPath, { baseRevision: "sha256:stale", scene: next }, editToken);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, "conflict");
  assert.equal(stale.body.currentRevision, read.body.revision);

  const invalid = await api(
    baseUrl,
    "PUT",
    agentPath,
    { baseRevision: read.body.revision, scene: { ...next, version: "bad" } },
    editToken,
  );
  assert.equal(invalid.status, 422);
  assert.equal(invalid.body.error, "invalid_scene");
  assert.ok(invalid.body.issues.length > 0);

  const put = await api(baseUrl, "PUT", agentPath, { baseRevision: read.body.revision, scene: next }, editToken);
  assert.equal(put.status, 200);
  assert.equal(put.body.ok, true);
  assert.equal(put.body.changed, true);
  assert.notEqual(put.body.revision, read.body.revision);
  assert.deepEqual(put.body.scene, next);

  await waitFor(
    () => (readScene(client.doc) as { title?: string } | null)?.title === "Agent 改过的标题",
    3000,
    "agent write syncs to editor",
  );
  assert.deepEqual(readScene(client.doc), next);

  const sample = await api(baseUrl, "GET", `${agentPath}/sample?atMs=2000`, undefined, editToken);
  assert.equal(sample.status, 200);
  assert.equal(sample.body.frame.poses.a.x, 150);
  assert.equal(sample.body.frame.poses.a.y, 170);
  assert.equal(sample.body.revision, put.body.revision);

  const preview = await fetch(`${baseUrl}${agentPath}/preview.svg?atMs=2000`, {
    headers: { authorization: `Bearer ${editToken}` },
  });
  assert.equal(preview.status, 200);
  assert.match(preview.headers.get("content-type") ?? "", /image\/svg\+xml/);
  const svg = await preview.text();
  assert.match(svg, /^<svg/);
  assert.match(svg, /Agent 改过的标题/);

  assert.equal((await api(baseUrl, "GET", `${agentPath}/sample?atMs=abc`, undefined, editToken)).status, 400);

  await waitFor(async () => {
    const view = await api(baseUrl, "GET", `/api/scenes/${id}`);
    return view.body.version === 2 && view.body.scene.title === "Agent 改过的标题";
  }, 4000, "agent write persisted as version");
});

test("Agent 接口在草稿损坏时可读出问题，并在修复后恢复采样", async (t) => {
  const { baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const agentPath = `/api/scenes/${id}/agent`;

  const client = new TestClient(`ws://127.0.0.1:${new URL(baseUrl).port}/ws/${id}?edit=${editToken}`);
  t.after(() => client.close());
  await waitFor(
    () => (readScene(client.doc) as { objects?: unknown[] } | null)?.objects?.length === 3,
    3000,
    "editor sync",
  );
  setObjectState(client.doc, "k2", "a", { x: 9999, y: 9999 }, { origin: "test" });

  await waitFor(async () => {
    const current = await api(baseUrl, "GET", agentPath, undefined, editToken);
    return current.status === 200 && current.body.valid === false;
  }, 3000, "invalid draft visible to agent");

  const broken = await api(baseUrl, "GET", agentPath, undefined, editToken);
  assert.ok(broken.body.issues.length > 0);
  assert.equal(
    (await api(baseUrl, "GET", `${agentPath}/sample?atMs=0`, undefined, editToken)).status,
    409,
  );

  const repaired = baseScene();
  const put = await api(
    baseUrl,
    "PUT",
    agentPath,
    { baseRevision: broken.body.revision, scene: repaired },
    editToken,
  );
  assert.equal(put.status, 200);
  assert.equal(put.body.changed, true);
  assert.deepEqual(put.body.scene, repaired);

  const sample = await api(baseUrl, "GET", `${agentPath}/sample?atMs=0`, undefined, editToken);
  assert.equal(sample.status, 200);
  assert.equal(sample.body.frame.poses.a.x, 20);
});

test("sceneRevision 对对象键顺序不敏感、对数组顺序敏感", () => {
  const a = { version: SCENE_VERSION, arena: { width: 1, height: 1 }, objects: [], keyframes: [] };
  const b = { keyframes: [], objects: [], arena: { height: 1, width: 1 }, version: SCENE_VERSION };
  assert.equal(sceneRevision(a), sceneRevision(b));
  assert.notEqual(sceneRevision({ items: [1, 2] }), sceneRevision({ items: [2, 1] }));
});

test("多个 Agent 与人类同时修改同一场景：乐观锁阻止覆盖，重读合并后改动都保留", async (t) => {
  const { baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const agentPath = `/api/scenes/${id}/agent`;
  const client = new TestClient(`ws://127.0.0.1:${new URL(baseUrl).port}/ws/${id}?edit=${editToken}`);
  t.after(() => client.close());
  await waitFor(
    () => (readScene(client.doc) as { objects?: unknown[] } | null)?.objects?.length === 3,
    3000,
    "editor sync",
  );

  const initial = await api(baseUrl, "GET", agentPath, undefined, editToken);
  assert.equal(initial.status, 200);
  const sceneA = { ...baseScene(), title: "Agent A 的标题" };
  const sceneB = baseScene();
  sceneB.keyframes[2]!.states.a = { x: 150, y: 170 };

  const [resultA, resultB] = await Promise.all([
    api(baseUrl, "PUT", agentPath, { baseRevision: initial.body.revision, scene: sceneA }, editToken),
    api(baseUrl, "PUT", agentPath, { baseRevision: initial.body.revision, scene: sceneB }, editToken),
  ]);
  assert.deepEqual([resultA.status, resultB.status].sort(), [200, 409]);
  const winner = resultA.status === 200 ? resultA : resultB;
  const conflict = resultA.status === 409 ? resultA : resultB;
  assert.equal(conflict.body.error, "conflict");
  assert.equal(conflict.body.currentRevision, winner.body.revision);
  const loserIsA = resultA.status === 409;

  // 人类在浏览器里修改另一个字段，落在冲突之后、失败方合并之前。
  setObjectState(client.doc, "k2", "b", { x: 40, y: 190 }, { origin: "human" });
  await waitFor(async () => {
    const current = await api(baseUrl, "GET", agentPath, undefined, editToken);
    return current.status === 200 && current.body.revision !== winner.body.revision;
  }, 3000, "human edit visible to agent");

  const afterHuman = await api(baseUrl, "GET", agentPath, undefined, editToken);
  const stale = await api(
    baseUrl,
    "PUT",
    agentPath,
    { baseRevision: initial.body.revision, scene: loserIsA ? sceneA : sceneB },
    editToken,
  );
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, "conflict");
  assert.equal(stale.body.currentRevision, afterHuman.body.revision);

  const merged = structuredClone(afterHuman.body.scene) as any;
  if (loserIsA) merged.title = sceneA.title;
  else merged.keyframes[2].states.a = sceneB.keyframes[2]!.states.a;
  const retry = await api(
    baseUrl,
    "PUT",
    agentPath,
    { baseRevision: afterHuman.body.revision, scene: merged },
    editToken,
  );
  assert.equal(retry.status, 200);
  const finalScene = retry.body.scene;
  assert.equal(finalScene.title, "Agent A 的标题");
  const finalK2 = finalScene.keyframes.find((item: { id: string }) => item.id === "k2");
  assert.equal(finalK2.states.a.x, 150);
  assert.equal(finalK2.states.b.x, 40);

  await waitFor(() => {
    const scene = readScene(client.doc) as any;
    const k2 = scene?.keyframes?.find((item: { id: string }) => item.id === "k2");
    return (
      scene?.title === "Agent A 的标题" &&
      k2?.states?.a?.x === 150 &&
      k2?.states?.b?.x === 40
    );
  }, 3000, "editor sees merged result");

  const sample = await api(baseUrl, "GET", `${agentPath}/sample?atMs=2000`, undefined, editToken);
  assert.equal(sample.status, 200);
  assert.equal(sample.body.revision, retry.body.revision);

  await waitFor(async () => {
    const view = await api(baseUrl, "GET", `/api/scenes/${id}`);
    const k2 = view.body?.scene?.keyframes?.find((item: { id: string }) => item.id === "k2");
    return (
      view.body?.version >= 2 &&
      view.body.scene.title === "Agent A 的标题" &&
      k2?.states?.a?.x === 150 &&
      k2?.states?.b?.x === 40
    );
  }, 5000, "merged draft persisted");
});


test("Agent 写入按场景限流：超限返回 429 和 Retry-After，补充令牌后可重试", async (t) => {
  let now = 1_000_000;
  const { baseUrl } = await setup(t, { clock: () => now });
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const agentPath = `/api/scenes/${id}/agent`;
  const read = await api(baseUrl, "GET", agentPath, undefined, editToken);
  assert.equal(read.status, 200);
  const payload = { baseRevision: read.body.revision, scene: baseScene() };
  const capacity = RATE_LIMIT_POLICIES.write.capacity;
  for (let index = 0; index < capacity; index++) {
    const ok = await api(baseUrl, "PUT", agentPath, payload, editToken);
    assert.equal(ok.status, 200, `第 ${index + 1} 次写入应成功`);
  }

  const limited = await api(baseUrl, "PUT", agentPath, payload, editToken);
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error, "rate_limited");
  assert.equal(limited.body.retryAfterSeconds, 1);
  assert.equal(limited.headers.get("retry-after"), "1");
  assert.equal(limited.headers.get("cache-control"), "no-store");

  // 鉴权先于限流：没有令牌或令牌错误仍然是 401/403，而不是 429。
  assert.equal((await api(baseUrl, "PUT", agentPath, payload)).status, 401);
  assert.equal((await api(baseUrl, "PUT", agentPath, payload, "wrong")).status, 403);

  // 被限流的请求不会执行。
  const still = await api(baseUrl, "GET", agentPath, undefined, editToken);
  assert.equal(still.status, 200);
  assert.equal(still.body.revision, read.body.revision);
  assert.equal(still.body.scene.title, baseScene().title);

  // 另一个场景的写入桶独立计数。
  const other = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const otherPath = `/api/scenes/${other.body.id}/agent`;
  const otherRead = await api(baseUrl, "GET", otherPath, undefined, other.body.editToken);
  const otherWrite = await api(
    baseUrl,
    "PUT",
    otherPath,
    { baseRevision: otherRead.body.revision, scene: baseScene() },
    other.body.editToken,
  );
  assert.equal(otherWrite.status, 200);

  // 时钟前进 1 秒后写入桶补充 1 个令牌，可以重试成功。
  now += 1000;
  const retried = await api(baseUrl, "PUT", agentPath, payload, editToken);
  assert.equal(retried.status, 200);

  // 此时写入桶再次为空，结构性操作桶仍然独立可用。
  const structure = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    { op: { type: "add-step", step: { id: "s_limit", title: "限流测试", atMs: 2000 } } },
    editToken,
  );
  assert.equal(structure.status, 200);
});

test("技能文档按来源 IP 限流，超过突发容量后返回 429", async (t) => {
  let now = 2_000_000;
  const { baseUrl } = await setup(t, { clock: () => now });
  const capacity = RATE_LIMIT_POLICIES.skill.capacity;
  for (let index = 0; index < capacity; index++) {
    const response = await fetch(`${baseUrl}/api/agent/skill`);
    assert.equal(response.status, 200, `第 ${index + 1} 次读取技能文档应成功`);
  }
  const limited = await api(baseUrl, "GET", "/api/agent/skill");
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error, "rate_limited");
  assert.equal(limited.body.retryAfterSeconds, 1);
  assert.equal(limited.headers.get("retry-after"), "1");

  now += 1000;
  assert.equal((await fetch(`${baseUrl}/api/agent/skill`)).status, 200);
});

test("读取、采样与预览共用场景读取桶，补充令牌后恢复", async (t) => {
  let now = 3_000_000;
  const { baseUrl } = await setup(t, {
    clock: () => now,
    rateLimits: { read: { capacity: 2, refillPerSecond: 2 } },
  });
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;
  const agentPath = `/api/scenes/${id}/agent`;
  assert.equal((await api(baseUrl, "GET", agentPath, undefined, editToken)).status, 200);
  assert.equal((await api(baseUrl, "GET", `${agentPath}/sample?atMs=1000`, undefined, editToken)).status, 200);

  const previewLimited = await fetch(`${baseUrl}${agentPath}/preview.svg?atMs=1000`, {
    headers: { authorization: `Bearer ${editToken}` },
  });
  assert.equal(previewLimited.status, 429);
  assert.equal(previewLimited.headers.get("retry-after"), "1");
  const body = (await previewLimited.json()) as { error: string; retryAfterSeconds: number };
  assert.equal(body.error, "rate_limited");
  assert.equal(body.retryAfterSeconds, 1);

  now += 500;
  const preview = await fetch(`${baseUrl}${agentPath}/preview.svg?atMs=1000`, {
    headers: { authorization: `Bearer ${editToken}` },
  });
  assert.equal(preview.status, 200);
});

test("结构性操作接口按场景独立限流，并返回 Retry-After", async (t) => {
  let now = 4_000_000;
  const { baseUrl } = await setup(t, {
    clock: () => now,
    rateLimits: { structure: { capacity: 1, refillPerSecond: 2 } },
  });
  const initialScene = baseScene();
  initialScene.steps = [{ id: "start", title: "开始", atMs: 0 }];
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: initialScene });
  const { id, editToken } = created.body;
  const first = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    { op: { type: "add-step", step: { id: "s_1", title: "第一步", atMs: 1000 } } },
    editToken,
  );
  assert.equal(first.status, 200);
  const limited = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    { op: { type: "add-step", step: { id: "s_2", title: "第二步", atMs: 1500 } } },
    editToken,
  );
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error, "rate_limited");
  assert.equal(limited.body.retryAfterSeconds, 1);
  assert.equal(limited.headers.get("retry-after"), "1");

  now += 500;
  const second = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    { op: { type: "add-step", step: { id: "s_2", title: "第二步", atMs: 1500 } } },
    editToken,
  );
  assert.equal(second.status, 200);
});

test("请求体超过上限时返回 413", async (t) => {
  const { baseUrl } = await setup(t);
  const tooLarge = await api(baseUrl, "POST", "/api/scenes", {
    scene: "x".repeat(BODY_LIMIT_BYTES + 1),
  });
  assert.equal(tooLarge.status, 413);
  assert.equal(tooLarge.body.error, "body_too_large");
  assert.equal(tooLarge.body.message, `请求体超过 ${BODY_LIMIT_LABEL}`);

  // 上限之内的正常请求不受影响。
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  assert.equal(created.status, 201);
});

test("结构性操作支持关键帧与绑定步骤的原子创建、同步移动与删除", async (t) => {
  const { app, baseUrl } = await setup(t);
  const created = await api(baseUrl, "POST", "/api/scenes", { scene: baseScene() });
  const { id, editToken } = created.body;

  const added = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    {
      op: {
        type: "add-keyframe",
        keyframe: { id: "k3", atMs: 3000, states: { a: { x: 120, y: 120 } } },
        expectedLastId: "k2",
        expectedLastAtMs: 2000,
        step: { id: "s3", title: "集合", atMs: 3000 },
      },
    },
    editToken,
  );
  assert.equal(added.status, 200);

  const moved = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    {
      op: {
        type: "update-keyframe-time",
        keyframeId: "k3",
        atMs: 3500,
        expectedAtMs: 3000,
        syncSteps: true,
      },
    },
    editToken,
  );
  assert.equal(moved.status, 200);
  const room = app.rooms.rooms.get(id)!;
  const afterMove = readScene(room.doc) as { keyframes: Array<{ id: string; atMs: number }>; steps: Array<{ id: string; atMs: number }> };
  assert.equal(afterMove.keyframes.find((k) => k.id === "k3")?.atMs, 3500);
  assert.equal(afterMove.steps.find((s) => s.id === "s3")?.atMs, 3500);

  const removed = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    {
      op: {
        type: "remove-keyframe",
        keyframeId: "k3",
        expectedAtMs: 3500,
        removeBoundSteps: true,
      },
    },
    editToken,
  );
  assert.equal(removed.status, 200);
  const afterRemove = readScene(room.doc) as { keyframes: Array<{ id: string }>; steps: Array<{ id: string }> };
  assert.equal(afterRemove.keyframes.some((k) => k.id === "k3"), false);
  assert.equal(afterRemove.steps.some((s) => s.id === "s3"), false);
});

test("结构性操作 add-keyframe 支持中间时刻安全插帧并修正后帧过渡区间", async (t) => {
  const { app, baseUrl } = await setup(t);
  const scene = baseScene();
  scene.keyframes[2]!.transitions = {
    a: { mode: "linear", startAtMs: 1100, endAtMs: 1900 },
    b: { mode: "linear" },
  };
  const created = await api(baseUrl, "POST", "/api/scenes", { scene });
  assert.equal(created.status, 201);
  const { id, editToken } = created.body;

  const added = await api(
    baseUrl,
    "POST",
    `/api/scenes/${id}/structure`,
    {
      op: {
        type: "add-keyframe",
        keyframe: { id: "k-mid", atMs: 1500, states: { a: { x: 80, y: 80 } } },
        expectedLastId: "k2",
        expectedLastAtMs: 2000,
      },
    },
    editToken,
  );
  assert.equal(added.status, 200);
  const room = app.rooms.rooms.get(id)!;
  const after = readScene(room.doc) as {
    keyframes: Array<{
      id: string;
      atMs: number;
      transitions?: Record<string, { mode: string; startAtMs?: number; endAtMs?: number }>;
    }>;
  };
  assert.deepEqual(
    after.keyframes.map((k) => k.id),
    ["k0", "k1", "k-mid", "k2"],
  );
  assert.equal(after.keyframes[3]?.transitions?.a?.startAtMs, undefined);
  assert.equal(after.keyframes[3]?.transitions?.a?.endAtMs, 1900);
});
