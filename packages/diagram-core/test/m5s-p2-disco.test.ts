import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseScene, sampleScene } from "../src/index.ts";

const scene = parseScene(
  JSON.parse(readFileSync(new URL("../../../examples/m5s-p2-disco-infernal.scene.json", import.meta.url), "utf8")),
);

/** 旧站 DiscoInfernalP2 脚本中的聚光灯公式（米，场地中心为原点）。 */
function oldSiteSpotlights(t: number): Array<[number, number]> {
  const m = t % 20;
  const s = m < 5 ? -15 + 3 * (t % 10) : m < 10 ? 0 : m < 15 ? 3 * (t % 10) : 15;
  return [[s, -15], [-s, 15], [-15, -s], [15, s]];
}

const toUnits = ([x, y]: [number, number]): [number, number] => [200 + x * 10, 200 + y * 10];

test("聚光灯轨迹与旧站公式在一个周期内逐点一致", () => {
  for (let ms = 0; ms < 20000; ms += 250) {
    const frame = sampleScene(scene, ms);
    const expected = oldSiteSpotlights(ms / 1000);
    ["L1", "L2", "L3", "L4"].forEach((id, i) => {
      const pose = frame.poses[id]!;
      const [ex, ey] = toUnits(expected[i]!);
      assert.ok(Math.abs(pose.x - ex) < 1e-6 && Math.abs(pose.y - ey) < 1e-6, `${id} @${ms}ms`);
    });
  }
});

test("周期末尾的四个位置与起点集合相同（旧站回绕时灯编号互换）", () => {
  const key = (t: number) =>
    ["L1", "L2", "L3", "L4"]
      .map((id) => `${sampleScene(scene, t).poses[id]!.x},${sampleScene(scene, t).poses[id]!.y}`)
      .sort();
  assert.deepEqual(key(20000), key(0));
});

test("八个标点位置固定且在整个周期内可见", () => {
  const expected: Record<string, [number, number]> = {
    wmA: [0, -10], wmB: [10, 0], wmC: [0, 10], wmD: [-10, 0],
    wm1: [-12.5, -12.5], wm2: [12.5, -12.5], wm3: [12.5, 12.5], wm4: [-12.5, 12.5],
  };
  for (const ms of [0, 7500, 20000]) {
    const frame = sampleScene(scene, ms);
    for (const [id, pos] of Object.entries(expected)) {
      const [ex, ey] = toUnits(pos);
      const pose = frame.poses[id]!;
      assert.deepEqual([pose.x, pose.y, pose.visible], [ex, ey, true], `${id} @${ms}ms`);
    }
  }
});
