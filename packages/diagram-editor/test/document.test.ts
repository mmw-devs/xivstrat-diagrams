import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { baseScene } from "../../diagram-core/test/fixtures.ts";
import {
  addKeyframe,
  addObject,
  createSceneDoc,
  createUndoManager,
  readScene,
  removeObject,
  sceneTypes,
  setObjectState,
  setSceneTitle,
  setTransition,
  validateSceneDoc,
} from "../src/index.ts";

test("场景写入实时文档后能完整读回", () => {
  const scene = baseScene();
  const doc = createSceneDoc(scene);
  assert.deepEqual(readScene(doc), scene);
  assert.equal(validateSceneDoc(doc).ok, true);
});

test("两个文档之间的增量同步与按来源撤销互不干扰", () => {
  const docA = createSceneDoc(baseScene());
  const docB = new Y.Doc();
  const sync = (from: Y.Doc, to: Y.Doc) => {
    from.on("update", (update, origin) => {
      if (origin !== "net") Y.applyUpdate(to, update, "net");
    });
  };
  sync(docA, docB);
  sync(docB, docA);
  Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA), "net");

  const undoA = createUndoManager(docA, "user-a");
  const undoB = createUndoManager(docB, "user-b");

  const object = readScene(docA) as { objects: Array<{ id: string }> };
  assert.ok(object.objects.some((item) => item.id === "a"));

  assert.equal(
    setObjectState(docA, "k2", "a", { x: 150, y: 170 }, { origin: "user-a" }),
    true,
  );
  assert.equal(
    setObjectState(docB, "k2", "b", { x: 40, y: 190, rotation: 0, visible: true }, { origin: "user-b" }),
    true,
  );

  const afterSync = readScene(docA) as {
    keyframes: Array<{ id: string; states: Record<string, { x: number; y: number }> }>;
  };
  assert.deepEqual(afterSync.keyframes.find((item) => item.id === "k2")?.states.a, {
    x: 150,
    y: 170,
  });
  assert.deepEqual(afterSync.keyframes.find((item) => item.id === "k2")?.states.b, {
    x: 40,
    y: 190,
    rotation: 0,
    visible: true,
  });

  undoA.undo();
  const afterUndoA = readScene(docA) as {
    keyframes: Array<{ id: string; states: Record<string, { x: number; y: number }> }>;
  };
  const k2 = afterUndoA.keyframes.find((item) => item.id === "k2")!;
  assert.deepEqual(k2.states.a, { x: 180, y: 180 });
  assert.deepEqual(k2.states.b, { x: 40, y: 190, rotation: 0, visible: true });

  undoA.redo();
  const afterRedo = readScene(docA) as {
    keyframes: Array<{ id: string; states: Record<string, { x: number; y: number }> }>;
  };
  assert.deepEqual(afterRedo.keyframes.find((item) => item.id === "k2")?.states.a, {
    x: 150,
    y: 170,
  });
  assert.equal(undoB.undoStack.length > 0, true);
});

test("在后续关键帧添加对象时首帧隐藏、目标帧出现", () => {
  const doc = createSceneDoc(baseScene());
  const added = addObject(
    doc,
    { id: "c", kind: "actor", role: "player", label: "C", tone: "team-a" },
    { x: 100, y: 60 },
    { keyframeId: "k2", origin: "user-a" },
  );
  assert.equal(added, true);
  const scene = readScene(doc) as {
    keyframes: Array<{ id: string; states: Record<string, { visible?: boolean; x: number }> }>;
  };
  assert.equal(scene.keyframes[0]!.states.c!.visible, false);
  assert.equal(scene.keyframes[0]!.states.c!.x, 100);
  assert.equal(scene.keyframes[2]!.states.c!.visible, true);
  assert.equal(validateSceneDoc(doc).ok, true);
});

test("删除对象会同时清理所有关键帧里的状态和过渡", () => {
  const doc = createSceneDoc(baseScene());
  assert.equal(removeObject(doc, "a", { origin: "user-a" }), true);
  const scene = readScene(doc) as {
    keyframes: Array<{ states: Record<string, unknown>; transitions?: Record<string, unknown> }>;
  };
  assert.ok(scene.keyframes.every((keyframe) => !("a" in keyframe.states)));
  assert.ok(scene.keyframes.every((keyframe) => !(keyframe.transitions && "a" in keyframe.transitions)));
  assert.equal(validateSceneDoc(doc).ok, true);
  assert.equal(removeObject(doc, "b", { origin: "user-a" }), true);
  assert.equal(removeObject(doc, "z", { origin: "user-a" }), false);
});

test("新增关键帧、修改标题和过渡后仍通过校验", () => {
  const doc = createSceneDoc(baseScene());
  assert.equal(setSceneTitle(doc, "  新标题  ", { origin: "user-a" }), true);
  const states = Object.fromEntries(
    ["a", "b", "z"].map((id) => [id, { x: 100, y: 100 }]),
  );
  assert.equal(
    addKeyframe(
      doc,
      { id: "k3", atMs: 3000, states, transitions: { a: { mode: "linear" } } },
      { origin: "user-a" },
    ),
    true,
  );
  assert.equal(
    setTransition(doc, "k3", "b", { mode: "hold" }, { origin: "user-a" }),
    true,
  );
  const scene = readScene(doc) as { title: string; keyframes: unknown[] };
  assert.equal(scene.title, "新标题");
  assert.equal(scene.keyframes.length, 4);
  assert.equal(validateSceneDoc(doc).ok, true);
});

test("客户端在收到服务端状态前不初始化文档", () => {
  const client = new Y.Doc();
  assert.equal(readScene(client), null);
  assert.equal(sceneTypes(client), null);
  const server = createSceneDoc(baseScene());
  Y.applyUpdate(client, Y.encodeStateAsUpdate(server));
  assert.equal(validateSceneDoc(client).ok, true);
});

test("在缺少显式状态的关键帧修改单个字段时会补齐继承的 x/y 并通过校验", () => {
  const doc = createSceneDoc(baseScene());
  // k1 原本没有 a 的显式状态，只写 x 时也必须带上继承后的 y。
  assert.equal(setObjectState(doc, "k1", "a", { x: 55 }), true);
  const result = validateSceneDoc(doc);
  assert.equal(result.ok, true);
  const scene = readScene(doc) as {
    keyframes: Array<{ id: string; states: Record<string, Record<string, unknown>> }>;
  };
  const k1a = scene.keyframes.find((item) => item.id === "k1")?.states.a;
  assert.equal(k1a?.x, 55);
  assert.equal(k1a?.y, 20);
});
