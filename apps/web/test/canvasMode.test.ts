import assert from "node:assert/strict";
import test from "node:test";
import { useCanvasMode } from "../src/composables/useCanvasMode.ts";

test("画布状态机初始为 idle，拖拽与框选仅允许从 idle 进入", () => {
  const sm = useCanvasMode();
  assert.equal(sm.mode.value.kind, "idle");
  assert.ok(sm.isIdle.value);
  assert.equal(sm.isDragging.value, false);
  assert.equal(sm.isPathEditing.value, false);
  assert.equal(sm.isPreviewing.value, false);

  assert.equal(sm.startObjectDrag(1, "MT"), true);
  assert.equal(sm.mode.value.kind, "dragging-objects");
  assert.ok(sm.isDragging.value && sm.isDraggingObjects.value);
  // 拖动期间禁止叠加框选或再次拖动。
  assert.equal(sm.startMarquee(2), false);
  assert.equal(sm.startObjectDrag(2, "ST"), false);

  sm.finishGesture();
  assert.ok(sm.isIdle.value);

  assert.equal(sm.startMarquee(3), true);
  assert.ok(sm.isDragging.value && sm.isMarquee.value);
  sm.finishGesture();
  assert.ok(sm.isIdle.value);
});

test("路径编辑支持工具切换与途经点选择，切到手绘时清空选中途经点", () => {
  const sm = useCanvasMode();
  assert.equal(sm.enterPathEdit("points"), true);
  assert.ok(sm.isPathEditing.value && sm.hasActivePathSession.value);
  assert.equal(sm.activePathState.value?.tool, "points");
  assert.equal(sm.activePathState.value?.selectedWaypoint, -1);

  // 路径编辑期间禁止触发画布对象拖拽和框选。
  assert.equal(sm.startObjectDrag(1, "MT"), false);
  assert.equal(sm.startMarquee(1), false);

  sm.setSelectedWaypoint(2);
  assert.equal(sm.activePathState.value?.selectedWaypoint, 2);

  sm.setPathTool("draw");
  assert.equal(sm.activePathState.value?.tool, "draw");
  assert.equal(sm.activePathState.value?.selectedWaypoint, -1);

  sm.exitPathEdit();
  assert.ok(sm.isIdle.value);
  assert.equal(sm.hasActivePathSession.value, false);
  assert.equal(sm.activePathState.value, null);
});

test("试播期间保留路径会话并在退出后恢复；若途中退出路径编辑则回到 idle", () => {
  const sm = useCanvasMode();

  // 从 idle 进入与退出试播。
  sm.previewing.value = true;
  assert.ok(sm.isPreviewing.value);
  assert.equal(sm.enterPathEdit("points"), false);
  assert.equal(sm.startObjectDrag(1, "MT"), false);
  sm.previewing.value = false;
  assert.ok(sm.isIdle.value);

  // 从 path-edit 进入试播，退出后恢复原工具和选中途经点。
  assert.equal(sm.enterPathEdit("points"), true);
  sm.setSelectedWaypoint(1);
  sm.enterPreview();
  assert.ok(sm.isPreviewing.value);
  assert.equal(sm.isPathEditing.value, false);
  assert.ok(sm.hasActivePathSession.value);
  sm.exitPreview();
  assert.ok(sm.isPathEditing.value);
  assert.equal(sm.activePathState.value?.tool, "points");
  assert.equal(sm.activePathState.value?.selectedWaypoint, 1);

  // 试播期间外部退出路径编辑，退出试播后回到 idle。
  sm.enterPreview();
  sm.exitPathEdit();
  assert.equal(sm.hasActivePathSession.value, false);
  sm.exitPreview();
  assert.ok(sm.isIdle.value);
});

test("resetToIdle 可从任意模式强制复位", () => {
  const sm = useCanvasMode();
  sm.enterPathEdit("draw");
  sm.enterPreview();
  sm.resetToIdle();
  assert.ok(sm.isIdle.value);
  assert.equal(sm.hasActivePathSession.value, false);
});

test("transforming 状态仅允许从 idle 进入且与拖拽/路径编辑互斥", () => {
  const sm = useCanvasMode();
  assert.equal(sm.startTransform(7, "circle1"), true);
  assert.ok(sm.isTransforming.value);
  assert.equal(sm.isIdle.value, false);
  assert.equal(sm.startObjectDrag(8, "MT"), false);
  assert.equal(sm.startMarquee(9), false);
  sm.finishGesture();
  assert.ok(sm.isIdle.value);
  assert.equal(sm.isTransforming.value, false);
});
