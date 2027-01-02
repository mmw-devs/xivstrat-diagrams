import assert from "node:assert/strict";
import test from "node:test";
import { parseScene } from "@xivstrat/diagram-core";
import {
  buildSceneTrails,
  clipTrailPoints,
  selectVisibleTrails,
  trailColorForObject,
} from "../src/trails.ts";

function makeScene() {
  return parseScene({
    version: "diagram/0.2",
    arena: { width: 200, height: 200 },
    objects: [
      { id: "MT", kind: "actor", role: "tank", tone: "team-a" },
      { id: "ST", kind: "actor", role: "tank", tone: "team-b" },
      { id: "stay", kind: "actor", role: "marker" },
    ],
    keyframes: [
      { id: "k0", atMs: 0, states: { MT: { x: 0, y: 0 }, ST: { x: 0, y: 100 }, stay: { x: 50, y: 50 } } },
      {
        id: "k1",
        atMs: 1000,
        states: { MT: { x: 100, y: 0 }, ST: { x: 100, y: 100 } },
        transitions: { MT: { mode: "linear" }, ST: { mode: "linear" } },
      },
      {
        id: "k2",
        atMs: 2000,
        states: { MT: { x: 100, y: 100 } },
        transitions: { MT: { mode: "linear" } },
      },
    ],
  });
}

test("buildSceneTrails 只缓存有移动段的对象并分配可读尾迹颜色", () => {
  const scene = makeScene();
  const trails = buildSceneTrails(scene, 200);
  assert.deepEqual(trails.map((item) => item.objectId), ["MT", "ST"]);
  assert.equal(trails[0]!.segments.length, 2);
  assert.equal(trails[1]!.segments.length, 1);
  assert.equal(trailColorForObject(scene.objects[0]!), "#2dd4bf");
  assert.equal(trailColorForObject(scene.objects[1]!), "#fbbf24");
  assert.equal(trailColorForObject(scene.objects[0]!, "light"), "#0d9488");
  assert.equal(trailColorForObject(scene.objects[1]!, "light"), "#d97706");
});

test("clipTrailPoints 对落在采样点之间的边界时刻做线性插值", () => {
  const scene = makeScene();
  const seg = buildSceneTrails(scene, 500)[0]!.segments[0]!;
  const clipped = clipTrailPoints(seg, 250, 750);
  assert.equal(clipped[0]!.timeMs, 250);
  assert.equal(clipped[0]!.x, 25);
  assert.equal(clipped.at(-1)!.timeMs, 750);
  assert.equal(clipped.at(-1)!.x, 75);
});

test("selectVisibleTrails 支持 off / selected / active / all 四种策略", () => {
  const scene = makeScene();
  const trails = buildSceneTrails(scene, 200);

  // off
  assert.deepEqual(selectVisibleTrails(trails, { mode: "off", timeMs: 500, selectedIds: ["MT"] }), []);

  // selected：仅选中对象，当前段 emphasized=true，未来段 emphasized=false
  const selected = selectVisibleTrails(trails, { mode: "selected", timeMs: 500, selectedIds: ["MT"] });
  assert.equal(selected.length, 2);
  assert.ok(selected.every((item) => item.objectId === "MT" && !item.fadeTail));
  assert.equal(selected[0]!.emphasized, true);
  assert.equal(selected[0]!.completedPoints.at(-1)?.timeMs, 500);
  assert.equal(selected[0]!.remainingPoints[0]?.timeMs, 500);
  assert.equal(selected[1]!.emphasized, false);
  assert.equal(selected[1]!.completedPoints.length, 0);

  // active：短拖尾仅保留时间窗内已完成轨迹并标记 fadeTail=true
  const active = selectVisibleTrails(trails, {
    mode: "active",
    timeMs: 600,
    activeWindowMs: 300,
  });
  assert.equal(active.length, 2);
  for (const item of active) {
    assert.equal(item.fadeTail, true);
    assert.equal(item.fromMs, 300);
    assert.equal(item.toMs, 600);
    assert.equal(item.completedPoints[0]!.timeMs, 300);
    assert.equal(item.completedPoints.at(-1)!.timeMs, 600);
    assert.equal(item.remainingPoints.length, 0);
  }

  // all：全员全时段
  const all = selectVisibleTrails(trails, { mode: "all", timeMs: 1500 });
  assert.equal(all.length, 3);
  assert.equal(all[2]!.objectId, "ST");
  assert.equal(all[2]!.completedPoints.at(-1)?.x, 100);
  assert.equal(all[2]!.remainingPoints.length, 0);
});
