import assert from "node:assert/strict";
import test from "node:test";
import { computePopoverPosition } from "../src/popoverPosition.ts";

test("computePopoverPosition 默认放右侧，右侧不足时翻转到左侧，并裁剪在上下安全区间内", () => {
  const bounds = { left: 0, top: 0, right: 1200, bottom: 800 };
  const size = { width: 268, height: 360 };

  // 居中偏左对象：默认右侧展开
  const rightPos = computePopoverPosition({ x: 300, y: 300 }, size, bounds, {
    gap: 28,
    margin: 10,
    topSafe: 64,
    bottomSafe: 16,
    offsetY: -48,
  });
  assert.equal(rightPos.placement, "right");
  assert.equal(rightPos.left, 328);
  assert.equal(rightPos.top, 252);

  // 靠近右边缘对象：自动翻转至左侧
  const leftPos = computePopoverPosition({ x: 1050, y: 300 }, size, bounds, {
    gap: 28,
    margin: 10,
  });
  assert.equal(leftPos.placement, "left");
  assert.equal(leftPos.left, 1050 - 28 - 268);

  // 靠近顶部边缘：裁剪到 topSafe
  const topClamped = computePopoverPosition({ x: 300, y: 20 }, size, bounds, {
    topSafe: 64,
    offsetY: -48,
  });
  assert.equal(topClamped.top, 64);

  // 靠近底部边缘：裁剪到 bottom - height - bottomSafe
  const bottomClamped = computePopoverPosition({ x: 300, y: 780 }, size, bounds, {
    bottomSafe: 16,
  });
  assert.equal(bottomClamped.top, 800 - 360 - 16);
});
