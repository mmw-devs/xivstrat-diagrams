import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createRenderer, nextTick } from "vue";
import { useEditor, type EditorContext } from "../src/composables/useEditor.ts";
import { createStarterScene } from "../src/starter.ts";

// 挂载空组件，运行真实的 Vue 生命周期、响应式选区和 Yjs 命令，无需浏览器或模拟 DOM。
const { createApp } = createRenderer({
  insert() {}, remove() {}, patchProp() {}, setText() {}, setElementText() {},
  createElement: () => ({}), createComment: () => ({}), createText: () => ({}),
  parentNode: () => null, nextSibling: () => null,
});

function mockBrowser(t: TestContext) {
  const cache = new Map<string, string>();
  const sessionStorage = {
    getItem: (key: string) => cache.get(key) ?? null,
    setItem: (key: string, value: string) => cache.set(key, value),
  };
  const browser = Object.assign(new EventTarget(), {
    sessionStorage, location: { hash: "" }, clearTimeout, clearInterval,
  });
  Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
  t.after(() => { Reflect.deleteProperty(globalThis, "window"); });
  return sessionStorage;
}

async function mount(id = "") {
  let editor!: EditorContext;
  const app = createApp({
    setup() {
      editor = useEditor(id);
      return () => null;
    },
  });
  app.mount({});
  await nextTick();
  return { editor, unmount: () => app.unmount() };
}

test("首页可编辑、撤销并恢复同一标签的草稿，全程不连接服务端", async (t) => {
  mockBrowser(t);
  const http = t.mock.method(globalThis, "fetch", () => { throw new Error("首页不应发请求"); });
  const { editor, unmount } = await mount();
  assert.ok(editor.localMode && editor.localStored.value && editor.canDrag.value);
  assert.equal(editor.room.value?.provider, null);
  const before = editor.sortedKeyframes.value.length;
  await editor.addNewKeyframe();
  assert.equal(editor.sortedKeyframes.value.length, before + 1);
  assert.equal(editor.selectedKeyframeId.value, editor.sortedKeyframes.value.at(-1)?.id);
  assert.equal(editor.pendingSelectKeyframeId.value, "");
  assert.ok(await editor.addObjectAt("ring", 20, 30));
  editor.nudgeSelectedObjects(5, 0);
  assert.equal(editor.activePose.value?.x, 25);
  editor.doUndo();
  assert.equal(editor.activePose.value?.x, 20);
  editor.doRedo();
  assert.equal(editor.activePose.value?.x, 25);
  const stepsBefore = editor.steps.value.length;
  await editor.addNewStep();
  assert.equal(editor.steps.value.length, stepsBefore + 1);
  const expected = editor.scene.value;
  // 当前选中的环形对象产生了非法半径，刷新仍应恢复上一次有效草稿。
  editor.patchSelected({ innerRadius: 900 });
  assert.ok(editor.issues.value.length);
  unmount();
  const restored = await mount();
  assert.deepEqual(restored.editor.scene.value, expected);
  restored.unmount();
  assert.equal(http.mock.callCount(), 0);
});

test("暂存数据无效或无法写入时仍可编辑，已有协作地址不会回落到本地示例", async (t) => {
  const storage = mockBrowser(t);
  t.mock.method(storage, "getItem", () => '{"version":"bad"}');
  t.mock.method(storage, "setItem", () => { throw new Error("存储空间不足"); });
  const { editor, unmount } = await mount();
  assert.equal(editor.localStored.value, false);
  assert.equal(editor.objects.value.length, createStarterScene().objects.length);
  assert.ok(await editor.addObjectAt("label"));
  unmount();
  const online = await mount("existing-id");
  assert.equal(online.editor.localMode, false);
  assert.equal(online.editor.scene.value, null);
  assert.ok(online.editor.fatalError.value);
  online.unmount();
});

test("绘制路径只修改选中对象，保留时间，逐次撤销与重做", async (t) => {
  const storage = mockBrowser(t);
  const source = createStarterScene();
  source.keyframes[1]!.transitions!.MT = { mode: "linear", startAtMs: 100, endAtMs: 1600 };
  storage.setItem("xivstrat:local-draft", JSON.stringify(source));
  const { editor, unmount } = await mount();
  const path = editor.path;
  path.begin();
  assert.equal(editor.selectedKeyframeId.value, "k1");
  assert.equal(editor.canUndo.value, false);
  assert.deepEqual(path.segment?.start, [300, 420]);
  assert.deepEqual(path.segment?.end, [300, 180]);
  assert.ok(path.commit([[150, 300]], [320, 200]));
  assert.deepEqual(editor.activeTransition.value, {
    mode: "via", via: [[150, 300]], startAtMs: 100, endAtMs: 1600,
  });
  assert.deepEqual(editor.selectedKeyframe.value?.transitions?.ST, { mode: "linear" });
  assert.ok(path.commit([[100, 320], [150, 300]]));
  path.remove(1);
  assert.deepEqual(editor.activeTransition.value?.via, [[100, 320]]);
  path.remove(0);
  assert.deepEqual(editor.activeTransition.value, { mode: "linear", startAtMs: 100, endAtMs: 1600 });
  editor.doUndo();
  assert.deepEqual(editor.activeTransition.value?.via, [[100, 320]]);
  editor.doUndo();
  editor.doUndo();
  assert.deepEqual(editor.activeTransition.value?.via, [[150, 300]]);
  editor.doUndo();
  assert.deepEqual(editor.scene.value, source);
  editor.doRedo();
  assert.deepEqual(path.segment?.end, [320, 200]);
  assert.equal(editor.issues.value.length, 0);
  unmount();
});

test("稀疏目标帧补齐与路径可整体撤销，拒绝非法点和过期手势", async (t) => {
  const storage = mockBrowser(t);
  const source = createStarterScene();
  delete source.keyframes[1]!.states.boss;
  storage.setItem("xivstrat:local-draft", JSON.stringify(source));
  const { editor, unmount } = await mount();
  editor.selectObject("boss");
  const path = editor.path;
  path.begin();
  assert.ok(!editor.activeExplicitState.value);
  const initial = path.signature;
  assert.equal(path.commit([[NaN, 20]]), false);
  assert.equal(path.commit([[601, 0]]), false);
  assert.equal(path.commit(Array.from({ length: 17 }, () => [24, 12])), false);
  assert.equal(editor.canUndo.value, false);
  assert.ok(path.commit([[125, 175]]));
  assert.deepEqual(editor.activeExplicitState.value, { x: 300, y: 300 });
  assert.equal(path.commit([[70, 70]], undefined, initial), false);
  assert.deepEqual(editor.activeTransition.value?.via, [[125, 175]]);
  editor.doUndo();
  assert.ok(!editor.activeExplicitState.value);
  assert.equal(editor.activeTransition.value, null);
  editor.selectKeyframe("k0");
  assert.equal(path.editing, false);
  assert.equal(path.commit([[10, 10]]), false);
  unmount();
});

test("首帧无路径时不空写，选中对象变化和试播都不能误写过渡", async (t) => {
  const storage = mockBrowser(t);
  const source = createStarterScene();
  source.keyframes.splice(1);
  source.steps = [];
  storage.setItem("xivstrat:local-draft", JSON.stringify(source));
  const { editor, unmount } = await mount();
  const path = editor.path;
  path.begin();
  assert.equal(path.editing, false);
  assert.match(path.unavailable, /关键帧/);
  await editor.addNewKeyframe();
  path.begin();
  assert.ok(path.editing);
  editor.previewing.value = true;
  assert.equal(path.commit([[300, 100]]), false);
  editor.previewing.value = false;
  editor.selectObject("ST");
  assert.equal(path.editing, false);
  assert.equal(path.commit([[300, 200]]), false);
  editor.clearSelection();
  assert.match(path.unavailable, /选择/);
  unmount();
});

test("相邻瞬移不改变路径端点，微调受场地边界限制，属性切回直线保留移动时间", async (t) => {
  const storage = mockBrowser(t);
  const source = createStarterScene();
  source.keyframes[1]!.transitions!.MT = { mode: "via", via: [[599, 1]], startAtMs: 150, endAtMs: 1320 };
  source.keyframes.push({
    id: "k2", atMs: 3000, states: { MT: { x: 270, y: 230 } }, transitions: { MT: { mode: "cut" } },
  });
  storage.setItem("xivstrat:local-draft", JSON.stringify(source));
  const { editor, unmount } = await mount();
  const path = editor.path;
  path.begin();
  assert.deepEqual(path.segment?.end, [300, 180]);
  assert.equal(editor.activePose.value?.x, 270);
  path.selected = 0;
  path.nudge(10, -10);
  assert.deepEqual(path.segment?.via, [[600, 0]]);
  assert.equal(path.selected, 0);
  assert.equal(path.commit([[600, 0]]), false);
  path.finish();
  editor.onTransitionChange({ target: { value: "linear" } } as unknown as Event);
  assert.deepEqual(editor.activeTransition.value, { mode: "linear", startAtMs: 150, endAtMs: 1320 });
  assert.deepEqual(editor.selectedKeyframe.value?.states.MT, { x: 300, y: 180 });
  unmount();
});

test("路径编辑器切换平滑曲线与缓动支持撤销/重做，清空途经点时移除 curve", async (t) => {
  const storage = mockBrowser(t);
  const source = createStarterScene();
  source.keyframes[1]!.transitions!.MT = { mode: "via", via: [[150, 300]] };
  storage.setItem("xivstrat:local-draft", JSON.stringify(source));
  const { editor, unmount } = await mount();
  const path = editor.path;
  path.begin();
  assert.equal(path.curve, "polyline");
  assert.equal(path.easing, "linear");
  assert.ok(path.setCurve("smooth"));
  assert.equal(path.curve, "smooth");
  assert.ok(path.setEasing("ease-in-out"));
  assert.equal(path.easing, "ease-in-out");
  assert.equal(editor.issues.value.length, 0);
  // 清空途经点切回 linear 时必须移除 curve，同时保留 easing
  assert.ok(path.commit([]));
  assert.deepEqual(editor.activeTransition.value, { mode: "linear", easing: "ease-in-out" });
  assert.equal(editor.issues.value.length, 0);
  editor.doUndo();
  assert.deepEqual(editor.activeTransition.value, {
    mode: "via", via: [[150, 300]], curve: "smooth", easing: "ease-in-out",
  });
  editor.doUndo();
  assert.equal(path.easing, "linear");
  editor.doUndo();
  assert.equal(path.curve, "polyline");
  unmount();
});
