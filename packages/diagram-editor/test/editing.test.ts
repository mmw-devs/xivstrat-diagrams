import assert from "node:assert/strict";
import test from "node:test";
import { parseScene } from "@xivstrat/diagram-core";
import {
  planAddKeyframe,
  planAddStep,
  planKeyframeTime,
  planRemoveKeyframe,
  planRemoveObject,
} from "../src/index.ts";

function sampleScene() {
  return parseScene({
    version: "diagram/0.2",
    arena: { width: 200, height: 200 },
    objects: [{ id: "MT", kind: "actor", role: "tank" }],
    keyframes: [
      { id: "k0", atMs: 0, states: { MT: { x: 50, y: 50 } } },
      { id: "k1", atMs: 1000, states: { MT: { x: 100, y: 50 } }, transitions: { MT: { mode: "linear" } } },
    ],
    steps: [
      { id: "s0", title: "开场", atMs: 0 },
      { id: "s1", title: "移动", atMs: 1000 },
    ],
  });
}

test("planAddKeyframe 支持原子创建绑定步骤", () => {
  const scene = sampleScene();
  const plan = planAddKeyframe(scene, {
    id: "k2",
    atMs: 2000,
    step: { id: "s2", title: "集合", atMs: 2000 },
  });
  assert.ok(plan.ok);
  if (!plan.ok) return;
  assert.equal(plan.scene.keyframes.length, 3);
  assert.equal(plan.scene.steps?.length, 3);
  assert.equal(plan.scene.steps?.[2]?.atMs, 2000);
});

test("planKeyframeTime 启用 syncSteps 时同步移动绑定步骤", () => {
  const scene = sampleScene();
  const plan = planKeyframeTime(scene, "k1", 1500, { syncSteps: true });
  assert.ok(plan.ok);
  if (!plan.ok) return;
  assert.equal(plan.scene.keyframes[1]?.atMs, 1500);
  assert.equal(plan.scene.steps?.[1]?.atMs, 1500);
});

test("planRemoveKeyframe 启用 removeBoundSteps 时同步移除绑定步骤", () => {
  const scene = sampleScene();
  const plan = planRemoveKeyframe(scene, "k1", { removeBoundSteps: true });
  assert.ok(plan.ok);
  if (!plan.ok) return;
  assert.equal(plan.scene.keyframes.length, 1);
  assert.equal(plan.scene.steps?.length, 1);
  assert.equal(plan.scene.steps?.[0]?.id, "s0");
});

test("planAddStep 在中间时刻插入时保持 steps 按时间递增", () => {
  const scene = parseScene({
    version: "diagram/0.2",
    arena: { width: 200, height: 200 },
    objects: [{ id: "MT", kind: "actor", role: "tank" }],
    keyframes: [
      { id: "k0", atMs: 0, states: { MT: { x: 50, y: 50 } } },
      { id: "k1", atMs: 1000, states: { MT: { x: 100, y: 50 } } },
      { id: "k2", atMs: 2000, states: { MT: { x: 150, y: 50 } } },
    ],
    steps: [
      { id: "s0", title: "开场", atMs: 0 },
      { id: "s2", title: "结束", atMs: 2000 },
    ],
  });
  const plan = planAddStep(scene, { id: "s1", title: "中间", atMs: 1000 });
  assert.ok(plan.ok);
  if (!plan.ok) return;
  assert.deepEqual(
    plan.scene.steps?.map((item) => item.id),
    ["s0", "s1", "s2"],
  );
});

test("planAddKeyframe 中间插帧使用 sampleScene 采样初始姿态", () => {
  const scene = sampleScene();
  const plan = planAddKeyframe(scene, { id: "k-mid", atMs: 500 });
  assert.ok(plan.ok);
  if (!plan.ok) return;
  assert.deepEqual(
    plan.scene.keyframes.map((k) => k.id),
    ["k0", "k-mid", "k1"],
  );
  assert.equal(plan.scene.keyframes[1]?.states.MT?.x, 75);
  assert.equal(plan.scene.keyframes[1]?.states.MT?.y, 50);
});

test("planAddKeyframe 中间插帧自动修正后帧跨越插入时刻的过渡区间", () => {
  // 情况 1：origStart < atMs < origEnd（清除后帧 startAtMs 避免越界）
  const sceneSpan = parseScene({
    version: "diagram/0.2",
    arena: { width: 200, height: 200 },
    objects: [{ id: "MT", kind: "actor", role: "tank" }],
    keyframes: [
      { id: "k0", atMs: 0, states: { MT: { x: 0, y: 50 } } },
      {
        id: "k1",
        atMs: 2000,
        states: { MT: { x: 200, y: 50 } },
        transitions: { MT: { mode: "linear", startAtMs: 200, endAtMs: 1800 } },
      },
    ],
  });
  const planSpan = planAddKeyframe(sceneSpan, { id: "k-mid-1", atMs: 1000 });
  assert.ok(planSpan.ok);
  if (!planSpan.ok) return;
  assert.equal(planSpan.scene.keyframes[2]?.transitions?.MT?.startAtMs, undefined);
  assert.equal(planSpan.scene.keyframes[2]?.transitions?.MT?.endAtMs, 1800);

  // 情况 2：origEnd <= atMs（将运动过渡迁移到新插入帧，后帧改为 hold）
  const sceneEnded = parseScene({
    version: "diagram/0.2",
    arena: { width: 200, height: 200 },
    objects: [{ id: "MT", kind: "actor", role: "tank" }],
    keyframes: [
      { id: "k0", atMs: 0, states: { MT: { x: 0, y: 50 } } },
      {
        id: "k1",
        atMs: 2000,
        states: { MT: { x: 200, y: 50 } },
        transitions: { MT: { mode: "linear", startAtMs: 100, endAtMs: 800 } },
      },
    ],
  });
  const planEnded = planAddKeyframe(sceneEnded, { id: "k-mid-2", atMs: 1200 });
  assert.ok(planEnded.ok);
  if (!planEnded.ok) return;
  assert.equal(planEnded.scene.keyframes[1]?.states.MT?.x, 200);
  assert.equal(planEnded.scene.keyframes[1]?.transitions?.MT?.mode, "linear");
  assert.equal(planEnded.scene.keyframes[1]?.transitions?.MT?.startAtMs, 100);
  assert.equal(planEnded.scene.keyframes[1]?.transitions?.MT?.endAtMs, 800);
  assert.equal(planEnded.scene.keyframes[2]?.transitions?.MT?.mode, "hold");
});

test("planRemoveObject 允许删除最后一个对象形成 0 对象空白场景", () => {
  const scene = sampleScene();
  assert.equal(scene.objects.length, 1);
  const plan = planRemoveObject(scene, "MT");
  assert.ok(plan.ok);
  if (!plan.ok) return;
  assert.equal(plan.scene.objects.length, 0);
  assert.deepEqual(plan.scene.keyframes[0]?.states, {});
  assert.deepEqual(plan.scene.keyframes[1]?.states, {});
  assert.deepEqual(plan.scene.keyframes[1]?.transitions ?? {}, {});
});
