import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { GRID_DIVISIONS, moveOffset, snapPoint, snapStroke } from "../src/gridSnap.ts";

const arena = { width: 600, height: 600 };

test("吸附交点与实际场地底图的网格匹配，矩形场地宽高独立换算", () => {
  const svg = readFileSync(new URL("../src/arena.svg", import.meta.url), "utf8");
  const [, width, height] = svg.match(/viewBox="0 0 (\d+) (\d+)"/)!;
  const [, dx, dy] = svg.match(/<pattern id="grid" width="(\d+)" height="(\d+)"/)!;
  assert.equal(Number(width) / Number(dx), GRID_DIVISIONS);
  assert.equal(Number(height) / Number(dy), GRID_DIVISIONS);
  assert.deepEqual(snapPoint([277, 324], arena), [300, 300]);
  assert.deepEqual(snapPoint([181, 59], { width: 960, height: 480 }), [160, 40]);
  assert.deepEqual(snapPoint([-10, 810], arena), [0, 600]);
  assert.deepEqual(snapPoint([100, 70], { width: 400, height: 200 }), [100, 66.7]);
});

test("多选由按下的对象吸附，保持间距，整组只能移动到不越界的交点", () => {
  const group = [{ id: "A", startX: 107, startY: 260 }, { id: "B", startX: 382, startY: 340 }];
  assert.deepEqual(moveOffset(group, "A", [34, 29], arena, true), [43, 40]);
  assert.deepEqual(moveOffset(group, "B", [34, 29], arena, true), [18, 10]);
  assert.deepEqual(moveOffset(group, "B", [34, 29], arena, false), [34, 29]);
  assert.deepEqual(moveOffset(group, "A", [520, -300], arena, true), [193, -260]);
  assert.deepEqual(moveOffset(group, "B", [-500, 390], arena, true), [-82, 260]);
  assert.deepEqual(moveOffset(group, "B", [-500, 390], arena, false), [-107, 260]);
});

test("无可用网格线时按轴保留可移动范围，已对齐的对象小幅拖动保持原位", () => {
  const group = [
    { id: "L", startX: 0, startY: 260 }, { id: "A", startX: 134, startY: 300 },
    { id: "R", startX: 598, startY: 320 },
  ];
  assert.deepEqual(moveOffset(group, "A", [30, 48], arena, true), [2, 50]);
  assert.deepEqual(moveOffset([{ id: "A", startX: 100, startY: 200 }], "A", [10, -4], arena, true), [0, 0]);
});

test("手绘只对齐折点和终点，保留离网起点，直线不产生阶梯，回环仍可折返", () => {
  assert.deepEqual(snapStroke([[17, 20], [98, 95], [104, 96], [214, 102], [209, 106]], arena),
    { via: [[100, 100]], end: [200, 100] });
  assert.deepEqual(snapStroke([[0, 0], [46, 52], [99, 105], [142, 151]], arena),
    { via: [], end: [150, 150] });
  assert.deepEqual(snapStroke([[50, 50], [51, 53], [151, 53], [53, 50]], arena),
    { via: [[150, 50]], end: [50, 50] });
});
