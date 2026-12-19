import test from "node:test";
import assert from "node:assert/strict";
import { baseScene } from "../../diagram-core/test/fixtures.ts";
import type { Scene } from "@xivstrat/diagram-core";
import {
  createSceneDoc,
  readScene,
  sceneTypes,
  syncScene,
  validateSceneDoc,
} from "../src/index.ts";

test("syncScene 按字段同步合法场景并保留仍存在对象的 Yjs 标识", () => {
  const doc = createSceneDoc(baseScene());
  const objects = sceneTypes(doc)!.objects;
  const keptObject = objects.get("a");
  const keptKeyframe = sceneTypes(doc)!.keyframes.get("k1");
  const origins: unknown[] = [];
  doc.on("update", (_update: Uint8Array, origin: unknown) => origins.push(origin));

  const target: Scene = {
    version: "diagram/0.1",
    title: "改过的标题",
    arena: {
      width: 300,
      height: 300,
      metersPerUnit: 2,
      background: { assetId: "bg_1" },
    },
    objects: [
      { id: "a", kind: "actor", role: "boss", label: "A2", tone: "danger" },
      { id: "z", kind: "shape", shape: "circle", radius: 30, tone: "danger" },
      { id: "n", kind: "label", text: "新文字", layer: 3 },
    ],
    keyframes: [
      {
        id: "k0",
        atMs: 0,
        states: {
          a: { x: 30, y: 40 },
          z: { x: 100, y: 100, visible: false },
          n: { x: 20, y: 20, visible: false },
        },
      },
      {
        id: "k1",
        atMs: 1000,
        states: { z: { x: 120, y: 100, visible: true } },
      },
      {
        id: "k3",
        atMs: 2500,
        states: { a: { x: 200, y: 220, rotation: 90, visible: true } },
        transitions: { a: { mode: "via", via: [[60, 80], [140, 160]] } },
      },
    ],
    steps: [
      { id: "start", title: "开始", description: "新说明", atMs: 0 },
      { id: "later", title: "后面", atMs: 1200 },
    ],
  };

  syncScene(doc, target, { origin: "agent" });
  assert.deepEqual(readScene(doc), target);
  assert.equal(validateSceneDoc(doc).ok, true);
  assert.deepEqual(origins, ["agent"]);
  assert.equal(sceneTypes(doc)!.objects.get("a"), keptObject);
  assert.equal(sceneTypes(doc)!.keyframes.get("k1"), keptKeyframe);
  assert.equal(objects.has("b"), false);
  assert.equal(sceneTypes(doc)!.keyframes.has("k2"), false);
});

test("syncScene 重复写入相同场景不产生更新，删除可选字段后也能读回", () => {
  const doc = createSceneDoc(baseScene());
  const target: Scene = {
    version: "diagram/0.1",
    arena: { width: 200, height: 200 },
    objects: [
      { id: "a", kind: "actor", role: "player", label: "A" },
      { id: "z", kind: "shape", shape: "circle", radius: 30, tone: "danger" },
    ],
    keyframes: [
      {
        id: "k0",
        atMs: 0,
        states: { a: { x: 20, y: 20 }, z: { x: 100, y: 100, visible: false } },
      },
    ],
  };
  syncScene(doc, target, { origin: "agent" });
  assert.deepEqual(readScene(doc), target);
  assert.equal(validateSceneDoc(doc).ok, true);

  let updates = 0;
  doc.on("update", () => {
    updates += 1;
  });
  syncScene(doc, target, { origin: "agent" });
  assert.equal(updates, 0);
  assert.deepEqual(readScene(doc), target);
});
