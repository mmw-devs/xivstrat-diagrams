import assert from "node:assert/strict";
import test from "node:test";
import type { Point } from "@xivstrat/diagram-core";
import { MAX_WAYPOINTS, movementTransition, simplifyStroke } from "../src/pathGeometry.ts";

test("没有中间点、重复采样或抖动未超出容差时，路径无需途经点", () => {
  assert.deepEqual(simplifyStroke([], 0), []);
  assert.deepEqual(simplifyStroke([[2, 1]], 0), []);
  assert.deepEqual(simplifyStroke([[2, 1], [6, 3]], 0), []);
  assert.deepEqual(simplifyStroke([[2, 1], [2, 1], [2, 1]], 0), []);
  assert.deepEqual(simplifyStroke([[0, 0], [5, 1], [10, 0]], 1), []);
  assert.deepEqual(simplifyStroke([[0, 0], [5, 1], [10, 0]], 0.9), [[5, 1]]);
});

test("保留拐角与原始顺序，重复落笔点不占用途经点名额", () => {
  const stroke: Point[] = [[0, 0], [0, 2], [0, 4], [0, 4], [5, 4], [10, 4], [10, 2], [10, 0]];
  assert.deepEqual(simplifyStroke(stroke, 0), [[0, 4], [10, 4]]);
  assert.deepEqual(simplifyStroke([[0, 0], [10, 0], [4, 0]], 1), [[10, 0]]);
});

test("首尾相同的回环保留折点", () => {
  const loop: Point[] = [[1, 1], [5, 1], [5, 5], [1, 5], [1, 1]];
  assert.deepEqual(simplifyStroke(loop, 0.5), loop.slice(1, -1));
});

test("长笔画最多保留 16 点，靠近末尾的大偏差仍优先保留", () => {
  const stroke = Array.from({ length: 20_001 }, (_, i): Point => [i, i % 2]);
  stroke[19_900] = [19_900, 500];
  const via = simplifyStroke(stroke, 0.1);
  assert.equal(MAX_WAYPOINTS, 16);
  assert.equal(via.length, MAX_WAYPOINTS);
  assert.ok(via.some(([x]) => x === 19_900));
  assert.ok(via.every(([x], i) => x > (i ? via[i - 1][0] : 0) && x < 20_000));
});

test("movementTransition 保留平滑曲线与缓动，清空途经点切回 linear 时移除 curve", () => {
  const smooth = movementTransition([[20, 30]], {
    mode: "via",
    via: [[10, 10]],
    curve: "smooth",
    easing: "ease-in-out",
    startAtMs: 100,
    endAtMs: 900,
  });
  assert.deepEqual(smooth, {
    mode: "via",
    via: [[20, 30]],
    curve: "smooth",
    easing: "ease-in-out",
    startAtMs: 100,
    endAtMs: 900,
  });

  const linear = movementTransition([], smooth);
  assert.deepEqual(linear, {
    mode: "linear",
    easing: "ease-in-out",
    startAtMs: 100,
    endAtMs: 900,
  });

  const defaultLinear = movementTransition([], { mode: "linear", easing: "linear" });
  assert.deepEqual(defaultLinear, { mode: "linear" });
});
