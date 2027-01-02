import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createRenderer, nextTick } from "vue";
import { useEditor, type EditorContext } from "../src/composables/useEditor.ts";
import type { EditorHost, RecoveryDraft } from "../src/platform/host.ts";
import { useLiteSession } from "../src/platform/useLiteSession.ts";
import { createStarterScene } from "../src/starter.ts";

const { createApp } = createRenderer({
  insert() {},
  remove() {},
  patchProp() {},
  setText() {},
  setElementText() {},
  createElement: () => ({}),
  createComment: () => ({}),
  createText: () => ({}),
  parentNode: () => null,
  nextSibling: () => null,
});

function mockBrowser(t: TestContext) {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const browser = Object.assign(new EventTarget(), {
    location: { hash: "" },
    clearTimeout,
    clearInterval,
  });
  Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
  t.after(() => {
    if (prevWindow === undefined) Reflect.deleteProperty(globalThis, "window");
    else Object.defineProperty(globalThis, "window", { configurable: true, value: prevWindow });
  });
}

function createMockHost(initialRecovery: RecoveryDraft | null = null) {
  const savedRecoveries: Array<RecoveryDraft | null> = [];
  const titles: string[] = [];
  const host: EditorHost = {
    edition: "desktop-lite",
    nativeFileSystem: true,
    async saveBlob(_blob, suggestedName) {
      return { saved: true, fileName: suggestedName };
    },
    async loadRecoveryDraft() {
      return initialRecovery;
    },
    async saveRecoveryDraft(payload) {
      savedRecoveries.push(payload);
    },
    setWindowTitle(title) {
      titles.push(title);
    },
  };
  return { host, savedRecoveries, titles };
}

async function mountLite(host: EditorHost, recoveryDebounceMs = 15) {
  let editor!: EditorContext;
  const app = createApp({
    setup() {
      editor = useEditor("", {
        sessionFactory: () => useLiteSession(host, { recoveryDebounceMs }),
      });
      return () => null;
    },
  });
  app.mount({});
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 10));
  return { editor, unmount: () => app.unmount() };
}

test("Lite 会话支持全操作 Undo/Redo（增删对象、关键帧、步骤）", async (t) => {
  mockBrowser(t);
  const { host } = createMockHost();
  const { editor, unmount } = await mountLite(host);

  assert.equal(editor.isLite, true);
  assert.equal(editor.structuralUndoable, true);
  assert.equal(editor.isDirty.value, false);
  // Lite 启动默认打开 0 对象空白场景
  assert.equal(editor.objects.value.length, 0);
  assert.equal(editor.sortedKeyframes.value.length, 1);

  const initialObjectCount = editor.objects.value.length;
  const initialKeyframeCount = editor.sortedKeyframes.value.length;
  const initialStepCount = editor.steps.value.length;

  // 新增对象 -> 撤销 -> 重做
  assert.ok(await editor.addObjectAt("circle", 120, 140));
  assert.equal(editor.objects.value.length, initialObjectCount + 1);
  const addedId = editor.selectedObjectId.value;
  assert.ok(addedId);
  assert.equal(editor.canUndo.value, true);

  editor.doUndo();
  assert.equal(editor.objects.value.length, initialObjectCount);
  assert.equal(editor.objects.value.some((o) => o.id === addedId), false);
  assert.equal(editor.canRedo.value, true);

  editor.doRedo();
  assert.equal(editor.objects.value.length, initialObjectCount + 1);
  assert.equal(editor.objects.value.some((o) => o.id === addedId), true);

  // 删除对象 -> 撤销恢复 -> 重做
  editor.selectObject(addedId);
  editor.removeSelectedObject();
  await editor.confirmDelete();
  assert.equal(editor.objects.value.length, initialObjectCount);
  editor.doUndo();
  assert.equal(editor.objects.value.length, initialObjectCount + 1);
  assert.equal(editor.objects.value.some((o) => o.id === addedId), true);
  editor.doRedo();
  assert.equal(editor.objects.value.length, initialObjectCount);

  // 新增关键帧 -> 撤销 -> 重做
  await editor.addNewKeyframe();
  assert.equal(editor.sortedKeyframes.value.length, initialKeyframeCount + 1);
  const addedKf = editor.sortedKeyframes.value.at(-1)!;
  editor.doUndo();
  assert.equal(editor.sortedKeyframes.value.length, initialKeyframeCount);
  editor.doRedo();
  assert.equal(editor.sortedKeyframes.value.length, initialKeyframeCount + 1);

  // 删除关键帧 -> 撤销 -> 重做
  editor.selectKeyframe(addedKf.id);
  editor.removeCurrentKeyframe();
  await editor.confirmDelete();
  assert.equal(editor.sortedKeyframes.value.length, initialKeyframeCount);
  editor.doUndo();
  assert.equal(editor.sortedKeyframes.value.length, initialKeyframeCount + 1);
  editor.doRedo();
  assert.equal(editor.sortedKeyframes.value.length, initialKeyframeCount);

  // 新增/删除步骤 -> 撤销 -> 重做
  await editor.addNewStep();
  assert.equal(editor.steps.value.length, initialStepCount + 1);
  const addedStep = editor.steps.value.at(-1)!;
  editor.removeStepById(addedStep.id);
  await editor.confirmDelete();
  assert.equal(editor.steps.value.length, initialStepCount);
  editor.doUndo();
  assert.equal(editor.steps.value.length, initialStepCount + 1);
  editor.doRedo();
  assert.equal(editor.steps.value.length, initialStepCount);
  unmount();
});

test("Lite 会话为结构性操作切分独立撤销边界", async (t) => {
  mockBrowser(t);
  const { host } = createMockHost();
  const { editor, unmount } = await mountLite(host);
  editor.newBlankScene({ template: "starter" });

  const firstId = editor.objects.value[0]!.id;
  const secondId = editor.objects.value[1]!.id;
  editor.selectObject(firstId);
  const originalX = editor.activePose.value!.x;

  // 在 350ms 合并窗口内先修改坐标，再立即删除另一个对象。
  editor.setPoseX(String(originalX + 25));
  assert.equal(editor.activePose.value?.x, originalX + 25);

  editor.selectObject(secondId);
  editor.removeSelectedObject();
  await editor.confirmDelete();
  assert.equal(editor.objects.value.some((o) => o.id === secondId), false);

  // 第一次撤销：只恢复被删除对象，保留坐标修改。
  editor.doUndo();
  assert.equal(editor.objects.value.some((o) => o.id === secondId), true);
  editor.selectObject(firstId);
  assert.equal(editor.activePose.value?.x, originalX + 25);

  // 第二次撤销：还原坐标修改。
  editor.doUndo();
  assert.equal(editor.activePose.value?.x, originalX);
  unmount();
});

test("Lite 会话维护脏状态、文件路径与文档生命周期", async (t) => {
  mockBrowser(t);
  const { host, savedRecoveries, titles } = createMockHost();
  const { editor, unmount } = await mountLite(host, 15);

  const originalTitle = editor.scene.value?.title;
  assert.equal(editor.isDirty.value, false);
  assert.equal(editor.filePath.value, null);

  // 修改标题 -> 变为 dirty 并触发防抖恢复稿写入
  editor.setSceneTitle("新标题");
  assert.equal(editor.isDirty.value, true);
  assert.ok(titles.at(-1)?.includes("未保存"));

  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.ok(savedRecoveries.some((item) => item !== null && item.scene.title === "新标题"));

  // 撤销回到已保存快照 -> dirty 变回 false 并清理恢复稿
  editor.doUndo();
  assert.equal(editor.isDirty.value, false);
  assert.equal(editor.scene.value?.title, originalTitle);
  assert.equal(savedRecoveries.at(-1), null);

  // 再次修改并标记保存
  editor.setSceneTitle("已保存场景");
  assert.equal(editor.isDirty.value, true);
  editor.markSaved("/tmp/demo.xivstrat.json");
  assert.equal(editor.isDirty.value, false);
  assert.equal(editor.filePath.value, "/tmp/demo.xivstrat.json");
  assert.equal(savedRecoveries.at(-1), null);

  // loadScene 清空撤销栈并重置脏状态
  const another = createStarterScene();
  another.title = "载入的新场景";
  assert.equal(editor.loadScene(another, { filePath: "/tmp/other.xivstrat.json", markClean: true }), true);
  assert.equal(editor.scene.value?.title, "载入的新场景");
  assert.equal(editor.filePath.value, "/tmp/other.xivstrat.json");
  assert.equal(editor.isDirty.value, false);
  assert.equal(editor.canUndo.value, false);

  // newBlankScene 默认重置为 0 对象空白场景，也可显式选择示例模板
  editor.newBlankScene({ title: "P4 空白图", template: "blank" });
  assert.equal(editor.filePath.value, null);
  assert.equal(editor.isDirty.value, false);
  assert.equal(editor.canUndo.value, false);
  assert.equal(editor.scene.value?.title, "P4 空白图");
  assert.equal(editor.objects.value.length, 0);
  assert.equal(editor.sortedKeyframes.value.length, 1);

  editor.newBlankScene({ title: "示例模板", template: "starter" });
  assert.equal(editor.isDirty.value, false);
  assert.equal(editor.scene.value?.title, "示例模板");
  assert.ok(editor.objects.value.length > 0);
  unmount();
});

test("Lite 会话支持检测、恢复与忽略崩溃恢复草稿", async (t) => {
  mockBrowser(t);
  const recoveredScene = createStarterScene();
  recoveredScene.title = "崩溃前草稿";
  const draft: RecoveryDraft = {
    scene: recoveredScene,
    filePath: "/tmp/recovered.xivstrat.json",
    savedAt: "2027-01-02T10:00:00.000Z",
  };
  const { host, savedRecoveries } = createMockHost(draft);
  const { editor, unmount } = await mountLite(host, 15);

  assert.ok(editor.pendingRecovery.value);
  assert.equal(editor.pendingRecovery.value?.scene.title, "崩溃前草稿");

  editor.restoreRecovery();
  assert.equal(editor.pendingRecovery.value, null);
  assert.equal(editor.scene.value?.title, "崩溃前草稿");
  assert.equal(editor.filePath.value, "/tmp/recovered.xivstrat.json");
  assert.equal(editor.isDirty.value, true);

  // 忽略恢复草稿时清理存储
  const second = createMockHost(draft);
  const mountedSecond = await mountLite(second.host, 15);
  assert.ok(mountedSecond.editor.pendingRecovery.value);
  mountedSecond.editor.dismissRecovery();
  assert.equal(mountedSecond.editor.pendingRecovery.value, null);
  assert.equal(second.savedRecoveries.at(-1), null);
  assert.ok(savedRecoveries.length >= 0);
  mountedSecond.unmount();
  unmount();
});

test("Lite 会话支持 saveCurrentScene、取消保存保护与文件快捷键", async (t) => {
  mockBrowser(t);
  const prevWindow = globalThis.window;
  const storage = new Map<string, string>();
  Object.defineProperty(prevWindow, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    },
  });

  const saveCalls: Array<{ path: string | null; saveAs?: boolean }> = [];
  let cancelNextSave = true;
  const host: EditorHost = {
    edition: "desktop-lite",
    nativeFileSystem: true,
    async saveBlob(_blob, suggestedName) {
      return { saved: true, fileName: suggestedName };
    },
    async saveSceneFile(_scene, currentPath, options) {
      saveCalls.push({ path: currentPath, saveAs: options?.saveAs });
      if (cancelNextSave) return { saved: false };
      const target = options?.saveAs
        ? "/tmp/saved-copy.xivstrat.json"
        : (currentPath ?? "/tmp/saved.xivstrat.json");
      return { saved: true, filePath: target };
    },
  };

  const { editor, unmount } = await mountLite(host, 15);
  editor.setSceneTitle("待保存");
  assert.equal(editor.isDirty.value, true);

  // 用户取消保存时保留 dirty 与原路径
  assert.equal(await editor.saveCurrentScene(), false);
  assert.equal(editor.isDirty.value, true);
  assert.equal(editor.filePath.value, null);

  // 正常保存后清理 dirty 并写入最近文件
  cancelNextSave = false;
  assert.equal(await editor.saveCurrentScene(), true);
  assert.equal(editor.isDirty.value, false);
  assert.equal(editor.filePath.value, "/tmp/saved.xivstrat.json");
  assert.equal(editor.recentFiles.value[0]?.filePath, "/tmp/saved.xivstrat.json");

  const dispatchKey = (key: string, shiftKey = false, targetTag?: string) => {
    const ev = Object.assign(new Event("keydown", { cancelable: true }), {
      key,
      code: "",
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey,
      repeat: false,
    });
    if (targetTag) {
      Object.defineProperty(ev, "target", { value: { tagName: targetTag } });
    }
    globalThis.window.dispatchEvent(ev);
    return ev;
  };

  // 输入框内不触发文件快捷键
  const inputEvent = dispatchKey("s", false, "INPUT");
  assert.equal(inputEvent.defaultPrevented, false);

  // Ctrl+Shift+S 触发另存为
  dispatchKey("S", true);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(saveCalls.at(-1)?.saveAs, true);
  assert.equal(editor.filePath.value, "/tmp/saved-copy.xivstrat.json");

  // Ctrl+O / Ctrl+N / Ctrl+E 触发对应 Lite 界面请求
  dispatchKey("o");
  assert.equal(editor.liteUiRequest.value?.kind, "open");
  dispatchKey("n");
  assert.equal(editor.liteUiRequest.value?.kind, "new");
  dispatchKey("e");
  assert.equal(editor.liteUiRequest.value?.kind, "export");

  unmount();
});
