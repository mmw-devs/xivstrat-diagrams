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
