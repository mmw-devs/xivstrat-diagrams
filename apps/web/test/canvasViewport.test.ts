import assert from "node:assert/strict";
import test from "node:test";
import { MAX_ZOOM, MIN_ZOOM, useCanvasViewport } from "../src/composables/useCanvasViewport.ts";

test("画布缩放限幅在 [MIN_ZOOM, MAX_ZOOM] 并支持重置", () => {
  const vp = useCanvasViewport();
  assert.equal(vp.zoom.value, 1);
  assert.equal(vp.zoomPercent.value, 100);
  assert.ok(vp.isDefault.value);

  vp.setZoom(10);
  assert.equal(vp.zoom.value, MAX_ZOOM);
  vp.setZoom(0.1);
  assert.equal(vp.zoom.value, MIN_ZOOM);

  vp.zoomIn();
  assert.equal(vp.zoom.value, 0.75);
  vp.zoomOut();
  assert.equal(vp.zoom.value, 0.5);

  vp.panBy(50, -30);
  assert.equal(vp.isDefault.value, false);
  vp.resetViewport();
  assert.equal(vp.zoom.value, 1);
  assert.equal(vp.panX.value, 0);
  assert.equal(vp.panY.value, 0);
  assert.ok(vp.isDefault.value);
});

test("围绕指定中心偏移缩放会调整平移量，平移受限幅保护", () => {
  const vp = useCanvasViewport();
  vp.zoomAt(2, 100, -50);
  assert.equal(vp.zoom.value, 2);
  // 放大 2 倍后光标处偏移应反方向平移以尽量锚定内容。
  assert.equal(vp.panX.value, -100);
  assert.equal(vp.panY.value, 50);

  vp.panBy(99999, -99999);
  assert.ok(Math.abs(vp.panX.value) <= 720);
  assert.ok(Math.abs(vp.panY.value) <= 720);

  vp.setSpaceHeld(true);
  assert.equal(vp.spaceHeld.value, true);
  vp.setSpaceHeld(false);
  assert.equal(vp.spaceHeld.value, false);
});
