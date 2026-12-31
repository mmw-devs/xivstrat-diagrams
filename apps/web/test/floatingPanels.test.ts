import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
  clampAndSnapPanelOffset,
  FLOATING_PANELS_STORAGE_KEY,
  useFloatingPanels,
  type RectBox,
} from "../src/composables/useFloatingPanels.ts";

function makeBox(left: number, top: number, width: number, height: number): RectBox {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

function mockLocalStorage(t: TestContext) {
  const store = new Map<string, string>();
  const mock = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: mock });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "localStorage");
  });
  return { store, mock };
}

test("clampAndSnapPanelOffset 边界裁剪、磁吸与归位点吸附", () => {
  const bounds = makeBox(0, 0, 1000, 700);
  const base = makeBox(12, 12, 260, 400);

  // 裁剪越界
  assert.deepEqual(
    clampAndSnapPanelOffset({ x: -500, y: -500 }, base, bounds, { disableSnap: true }),
    { x: -4, y: -4 },
  );
  assert.deepEqual(
    clampAndSnapPanelOffset({ x: 9999, y: 9999 }, base, bounds, { disableSnap: true }),
    { x: 720, y: 280 },
  );

  // 靠近归位点 (0, 0) 自动归零
  assert.deepEqual(
    clampAndSnapPanelOffset({ x: 8, y: -6 }, base, bounds, { snapPx: 12 }),
    { x: 0, y: 0 },
  );

  // 靠近右/下边界自动磁吸
  assert.deepEqual(
    clampAndSnapPanelOffset({ x: 712, y: 274 }, base, bounds, { snapPx: 12 }),
    { x: 720, y: 280 },
  );

  // disableSnap 关闭磁吸
  assert.deepEqual(
    clampAndSnapPanelOffset({ x: 8, y: -2 }, base, bounds, { snapPx: 12, disableSnap: true }),
    { x: 8, y: -2 },
  );

  // 面板比工作区还大时安全退回 0
  const huge = makeBox(0, 0, 1200, 900);
  assert.deepEqual(
    clampAndSnapPanelOffset({ x: 100, y: 100 }, huge, bounds),
    { x: 0, y: 0 },
  );
});

test("useFloatingPanels 支持置顶、折叠、复位与 localStorage 记忆/容错", (t) => {
  const { store } = mockLocalStorage(t);
  const fp = useFloatingPanels();

  assert.equal(fp.hasCustomLayout.value, false);

  fp.bringToFront("assets");
  assert.ok(fp.zIndexOf("assets") > fp.zIndexOf("timeline"));
  assert.ok(fp.zIndexOf("assets") > fp.zIndexOf("inspector"));

  fp.setOffset("timeline", { x: 40, y: -120 });
  fp.toggleCollapsed("assets");
  assert.equal(fp.hasCustomLayout.value, true);
  assert.equal(fp.collapsed.value.assets, true);
  assert.equal(fp.panelStyle("timeline").transform, "translate3d(40px, -120px, 0)");
  assert.ok(store.has(FLOATING_PANELS_STORAGE_KEY));

  // 重新实例化可恢复保存的布局
  const restored = useFloatingPanels();
  assert.deepEqual(restored.offsets.value.timeline, { x: 40, y: -120 });
  assert.equal(restored.collapsed.value.assets, true);

  // 单窗复位
  restored.resetPanel("assets");
  assert.equal(restored.collapsed.value.assets, false);
  assert.equal(restored.hasCustomLayout.value, true);

  // 一键复位清空持久化记录
  restored.resetAllPanels();
  assert.equal(restored.hasCustomLayout.value, false);
  assert.equal(store.has(FLOATING_PANELS_STORAGE_KEY), false);

  // 损坏 JSON 不抛错
  store.set(FLOATING_PANELS_STORAGE_KEY, "{broken");
  const safe = useFloatingPanels();
  assert.equal(safe.hasCustomLayout.value, false);
});
