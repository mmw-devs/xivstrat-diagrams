import assert from "node:assert/strict";
import test from "node:test";
import { computeShapeResize, polarOffset, rotationFromPoint } from "../src/transformGeometry.ts";

test("rotationFromPoint 以正上方为 0°、顺时针为正，支持 Shift 15° 吸附", () => {
  assert.equal(rotationFromPoint([100, 100], [100, 50]), 0);
  assert.equal(rotationFromPoint([100, 100], [150, 100]), 90);
  assert.equal(rotationFromPoint([100, 100], [100, 150]), 180);
  assert.equal(rotationFromPoint([100, 100], [50, 100]), -90);

  // 未吸附与吸附 15°
  const raw = rotationFromPoint([0, 0], [10, -20], false);
  assert.ok(raw > 20 && raw < 30);
  assert.equal(rotationFromPoint([0, 0], [10, -20], true), 30);
});

test("polarOffset 计算手柄坐标与旋转语义一致", () => {
  const [x0, y0] = polarOffset([100, 100], 50, 0);
  assert.ok(Math.abs(x0 - 100) < 1e-6 && Math.abs(y0 - 50) < 1e-6);

  const [x90, y90] = polarOffset([100, 100], 50, 90);
  assert.ok(Math.abs(x90 - 150) < 1e-6 && Math.abs(y90 - 100) < 1e-6);
});

test("computeShapeResize 保护最小尺寸与环形内外半径顺序", () => {
  assert.deepEqual(
    computeShapeResize({ id: "c", kind: "shape", shape: "circle", radius: 40 }, "radius", [0, 0], [1, 0]),
    { radius: 5 },
  );
  assert.deepEqual(
    computeShapeResize({ id: "c", kind: "shape", shape: "circle", radius: 40 }, "radius", [0, 0], [60, 0]),
    { radius: 60 },
  );

  const ring = { id: "r", kind: "shape" as const, shape: "ring" as const, innerRadius: 30, outerRadius: 70 };
  // 外半径不得小于内半径 + 2
  assert.deepEqual(computeShapeResize(ring, "outerRadius", [0, 0], [10, 0]), { outerRadius: 32 });
  // 内半径不得大于外半径 - 2，且不得小于 2
  assert.deepEqual(computeShapeResize(ring, "innerRadius", [0, 0], [90, 0]), { innerRadius: 68 });
  assert.deepEqual(computeShapeResize(ring, "innerRadius", [0, 0], [0.5, 0]), { innerRadius: 2 });

  const line = { id: "l", kind: "shape" as const, shape: "line" as const, length: 100, width: 8 };
  assert.deepEqual(computeShapeResize(line, "length", [0, 0], [70, 0]), { length: 140 });
  assert.deepEqual(computeShapeResize(line, "length", [0, 0], [1, 0]), { length: 10 });
  assert.equal(computeShapeResize(line, "radius", [0, 0], [50, 0]), null);
});
