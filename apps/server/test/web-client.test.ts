import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import { baseScene } from "../../../packages/diagram-core/test/fixtures.ts";
import { readScene, setObjectState } from "../../../packages/diagram-editor/src/index.ts";
import { createApp } from "../src/app.ts";

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 3000, label = "condition"): Promise<void> {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolveWait) => setTimeout(resolveWait, 20));
  }
}

test("真实 y-websocket 客户端可以记入编辑令牌、同步并写回正式版本", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "xivstrat-web-client-"));
  const app = createApp({ dataDir: dir, webRoot: join(dir, "missing-web"), saveDelayMs: 30 });
  const port = await app.listen(0, "127.0.0.1");
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(async () => {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });

  const created = await fetch(`${baseUrl}/api/scenes`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scene: baseScene() }),
  }).then((response) => response.json() as Promise<{ id: string; editToken: string }>);
  const { id, editToken } = created;

  const doc = new Y.Doc();
  const provider = new WebsocketProvider(`ws://127.0.0.1:${port}/ws`, id, doc, {
    params: { edit: editToken },
  });
  t.after(() => {
    provider.destroy();
    doc.destroy();
  });

  await waitFor(() => provider.synced && (readScene(doc) as { objects?: unknown[] } | null)?.objects?.length === 3, 3000, "provider sync");
  setObjectState(doc, "k2", "a", { x: 111, y: 120 }, { origin: "e2e" });

  await waitFor(async () => {
    const current = await fetch(`${baseUrl}/api/scenes/${id}`).then((response) => response.json() as Promise<{ version: number; scene: { keyframes: Array<{ id: string; states: Record<string, { x: number; y: number }> }> } }>);
    return current.version === 2 && current.scene.keyframes.find((item) => item.id === "k2")?.states.a?.x === 111;
  }, 4000, "official version with edit");

  const verify = await fetch(`${baseUrl}/api/scenes/${id}/edit-token/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: editToken }),
  }).then((response) => response.json() as Promise<{ valid: boolean }>);
  assert.deepEqual(verify, { valid: true });
});

test("轮换编辑令牌会立即断开已连接的编辑者，只读连接不受影响", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "xivstrat-kick-"));
  const app = createApp({ dataDir: dir, webRoot: join(dir, "missing-web"), saveDelayMs: 30 });
  const port = await app.listen(0, "127.0.0.1");
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(async () => {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });
  const created = await fetch(`${baseUrl}/api/scenes`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scene: baseScene() }),
  }).then((response) => response.json() as Promise<{ id: string; editToken: string; manageToken: string }>);
  const { id, editToken, manageToken } = created;

  const editorDoc = new Y.Doc();
  const editor = new WebsocketProvider(`ws://127.0.0.1:${port}/ws`, id, editorDoc, {
    params: { edit: editToken },
  });
  const viewerDoc = new Y.Doc();
  const viewer = new WebsocketProvider(`ws://127.0.0.1:${port}/ws`, id, viewerDoc);
  t.after(() => {
    editor.destroy();
    viewer.destroy();
    editorDoc.destroy();
    viewerDoc.destroy();
  });
  await waitFor(() => editor.synced && viewer.synced, 3000, "both clients sync");

  const editorClosed = new Promise<number>((resolve) => {
    editor.on("closed", (event: { code: number }) => resolve(event.code));
  });
  const rotated = await fetch(`${baseUrl}/api/scenes/${id}/edit-token/rotate`, {
    method: "POST",
    headers: { authorization: `Bearer ${manageToken}` },
  });
  assert.equal(rotated.status, 200);
  assert.equal(await editorClosed, 4403);
  await new Promise((resolveWait) => setTimeout(resolveWait, 120));
  assert.equal(viewer.synced, true);
});
