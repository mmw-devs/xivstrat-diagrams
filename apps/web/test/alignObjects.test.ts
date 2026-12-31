import assert from "node:assert/strict";
import test from "node:test";
import { computeAlignPatches, computeDistributePatches } from "../src/alignObjects.ts";

test("computeAlignPatches 少于 2 个对象不产生修改，支持 6 种对齐方式", () => {
  assert.deepEqual(computeAlignPatches([{ id: "a", x: 10, y: 20 }], "left"), {});

  const items = [
    { id: "a", x: 10, y: 20 },
    { id: "b", x: 50, y: 100 },
    { id: "c", x: 30, y: 40 },
  ];

  assert.deepEqual(computeAlignPatches(items, "left"), {
    b: { x: 10 },
    c: { x: 10 },
  });
  assert.deepEqual(computeAlignPatches(items, "center-x"), {
    a: { x: 30 },
    b: { x: 30 },
  });
  assert.deepEqual(computeAlignPatches(items, "right"), {
    a: { x: 50 },
    c: { x: 50 },
  });
  assert.deepEqual(computeAlignPatches(items, "top"), {
    b: { y: 20 },
    c: { y: 20 },
  });
  assert.deepEqual(computeAlignPatches(items, "center-y"), {
    a: { y: 60 },
    b: { y: 60 },
    c: { y: 60 },
  });
  assert.deepEqual(computeAlignPatches(items, "bottom"), {
    a: { y: 100 },
    c: { y: 100 },
  });
});

test("computeDistributePatches 少于 3 个对象不产生修改，支持水平与垂直等距分布", () => {
  assert.deepEqual(
    computeDistributePatches(
      [
        { id: "a", x: 0, y: 0 },
        { id: "b", x: 100, y: 100 },
      ],
      "horizontal",
    ),
    {},
  );

  const items = [
    { id: "a", x: 0, y: 10 },
    { id: "b", x: 15, y: 20 },
    { id: "c", x: 30, y: 80 },
    { id: "d", x: 90, y: 100 },
  ];

  assert.deepEqual(computeDistributePatches(items, "horizontal"), {
    b: { x: 30 },
    c: { x: 60 },
  });
  assert.deepEqual(computeDistributePatches(items, "vertical"), {
    b: { y: 40 },
    c: { y: 70 },
  });
});
