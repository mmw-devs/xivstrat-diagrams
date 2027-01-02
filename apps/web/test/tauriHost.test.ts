import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createRenderer, nextTick } from "vue";
import { useEditor, type EditorContext } from "../src/composables/useEditor.ts";
import { editorHostKey } from "../src/platform/host.ts";
import { createEditorSession as createLiteEditorSession } from "../src/platform/session.lite.ts";
import {
  createTauriHost,
  isTauriRuntime,
  type TauriBridge,
} from "../src/platform/tauriHost.ts";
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

function createMockBridge(options?: {
  invoke?: (cmd: string, args?: Record<string, unknown>) => unknown;
}) {
  const listeners = new Map<string, Array<(payload: unknown) => void>>();
  const closeHandlers: Array<() => boolean | Promise<boolean>> = [];
  const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
  const titles: string[] = [];
  let destroyed = 0;

  const bridge: TauriBridge = {
    async invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ cmd, args });
      if (options?.invoke) {
        return (await options.invoke(cmd, args)) as T;
      }
      return undefined as T;
    },
    async listen<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
      const list = listeners.get(event) ?? [];
      const wrapped = (payload: unknown) => handler(payload as T);
      list.push(wrapped);
      listeners.set(event, list);
      return () => {
        const current = listeners.get(event);
        if (!current) return;
        const idx = current.indexOf(wrapped);
        if (idx >= 0) current.splice(idx, 1);
      };
    },
    setWindowTitle(title: string): void {
      titles.push(title);
    },
    async onCloseRequested(handler: () => boolean | Promise<boolean>): Promise<() => void> {
      closeHandlers.push(handler);
      return () => {
        const idx = closeHandlers.indexOf(handler);
        if (idx >= 0) closeHandlers.splice(idx, 1);
      };
    },
    async destroyWindow(): Promise<void> {
      destroyed += 1;
    },
  };

  return {
    bridge,
    calls,
    titles,
    get destroyed() {
      return destroyed;
    },
    emit(event: string, payload: unknown) {
      for (const handler of listeners.get(event) ?? []) {
        handler(payload);
      }
    },
    async triggerClose(): Promise<boolean> {
      let allow = true;
      for (const handler of closeHandlers) {
        const res = await handler();
        if (!res) allow = false;
      }
      return allow;
    },
  };
}

function mockBrowser(t: TestContext) {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const storage = new Map<string, string>();
  const browser = Object.assign(new EventTarget(), {
    location: { hash: "" },
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
    },
    clearTimeout,
    clearInterval,
  });
  Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
  t.after(() => {
    if (prevWindow === undefined) Reflect.deleteProperty(globalThis, "window");
    else Object.defineProperty(globalThis, "window", { configurable: true, value: prevWindow });
  });
}

test("isTauriRuntime 根据 window.__TAURI__.core.invoke 识别运行环境", (t) => {
  mockBrowser(t);
  assert.equal(isTauriRuntime(), false);
  Object.defineProperty(globalThis.window, "__TAURI__", {
    configurable: true,
    value: { core: { invoke: async () => null } },
  });
  assert.equal(isTauriRuntime(), true);
});

test("createTauriHost 正确桥接文件读写、二进制导出、本地素材、远端背景与草稿", async (t) => {
  const starter = createStarterScene();
  starter.title = "桌面测试场景";
  const starterJson = JSON.stringify(starter);

  const prevCreateObjectUrl = URL.createObjectURL;
  let objUrlSeq = 0;
  URL.createObjectURL = () => `blob:tauri-test/${++objUrlSeq}`;
  t.after(() => {
    URL.createObjectURL = prevCreateObjectUrl;
  });

  const mock = createMockBridge({
    invoke(cmd, args) {
      switch (cmd) {
        case "open_scene_dialog":
          return { filePath: "/tmp/open.xivstrat.json", fileName: "open.xivstrat.json", content: starterJson };
        case "read_scene_file":
          if (args?.path === "/tmp/bad.json") {
            return { filePath: "/tmp/bad.json", fileName: "bad.json", content: "{bad" };
          }
          return { filePath: String(args?.path), fileName: "by-path.xivstrat.json", content: starterJson };
        case "save_scene_dialog":
          return args?.suggestedName === "取消保存.xivstrat.json" ? null : "/tmp/saved-as.xivstrat.json";
        case "write_scene_file":
          return undefined;
        case "save_binary_dialog":
          return "/tmp/out.png";
        case "pick_and_import_background":
          return "local:0123456789abcdef.png";
        case "import_background_bytes":
          return "local:abcdef0123456789.webp";
        case "read_local_asset":
          return { bytes: [137, 80, 78, 71], mime: "image/png" };
        case "fetch_remote_asset":
          return { bytes: [1, 2, 3, 4], mime: "image/webp" };
        case "load_recovery_draft":
          return JSON.stringify({
            scene: starter,
            filePath: "/tmp/rec.xivstrat.json",
            savedAt: "2027-01-02T12:00:00.000Z",
          });
        case "save_recovery_draft":
          return undefined;
        case "take_initial_open_files":
          return ["/tmp/startup.xivstrat.json"];
        default:
          return null;
      }
    },
  });

  const host = createTauriHost(mock.bridge);
  assert.equal(host.edition, "desktop-lite");
  assert.equal(host.nativeFileSystem, true);

  // 打开与校验
  const opened = await host.openSceneFile?.();
  assert.equal(opened?.filePath, "/tmp/open.xivstrat.json");
  assert.equal(opened?.scene.title, "桌面测试场景");
  await assert.rejects(() => host.openSceneByPath!("/tmp/bad.json"), /JSON/);

  // 保存 / 另存为 / 取消
  const wrote = await host.saveSceneFile!(starter, "/tmp/exist.xivstrat.json");
  assert.deepEqual(wrote, { saved: true, filePath: "/tmp/exist.xivstrat.json" });
  const savedAs = await host.saveSceneFile!(starter, "/tmp/exist.xivstrat.json", { saveAs: true });
  assert.equal(savedAs.saved, true);
  assert.equal(savedAs.filePath, "/tmp/saved-as.xivstrat.json");
  const cancelled = await host.saveSceneFile!({ ...starter, title: "取消保存" }, null);
  assert.deepEqual(cancelled, { saved: false });

  // 二进制导出
  const savedBin = await host.saveBlob(new Blob([new Uint8Array([9, 8, 7])]), "out.png", [
    { name: "PNG", extensions: ["png"] },
  ]);
  assert.equal(savedBin.saved, true);
  assert.equal(savedBin.filePath, "/tmp/out.png");

  // 本地背景图导入与路径穿越防护
  assert.equal(await host.pickLocalBackground?.(), "local:0123456789abcdef.png");
  const imported = await host.importLocalBackgroundFile!(
    new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" }),
    "bg.webp",
  );
  assert.equal(imported, "local:abcdef0123456789.webp");
  await assert.rejects(
    () => host.importLocalBackgroundFile!(new Blob([new Uint8Array([1])], { type: "image/gif" }), "bad.gif"),
    /PNG|WebP|JPEG/,
  );

  // resolveLocalAssetUrl 命中缓存且拒绝非法 ID
  assert.equal(await host.resolveLocalAssetUrl!("local:../escape.png"), null);
  const url1 = await host.resolveLocalAssetUrl!("local:0123456789abcdef.png");
  const url2 = await host.resolveLocalAssetUrl!("local:0123456789abcdef.png");
  assert.equal(url1, url2);
  assert.equal(mock.calls.filter((c) => c.cmd === "read_local_asset").length, 1);

  // loadBackgroundBlob 支持 local:* 与远程 URL 代理
  const localBlob = await host.loadBackgroundBlob!("local:0123456789abcdef.png");
  assert.equal(localBlob?.size, 4);
  const remoteBlob = await host.loadBackgroundBlob!("https://example.test/map.webp");
  assert.equal(remoteBlob?.size, 4);
  assert.equal(await host.loadBackgroundBlob!("local:../bad.png"), null);

  // 恢复草稿与窗口标题
  const draft = await host.loadRecoveryDraft?.();
  assert.equal(draft?.filePath, "/tmp/rec.xivstrat.json");
  await host.saveRecoveryDraft?.(null);
  host.setWindowTitle?.("Test Title");
  assert.deepEqual(mock.titles, ["Test Title"]);

  // 启动文件 + 运行时事件 + 原生菜单
  const receivedFiles: string[] = [];
  const unlistenOpen = await host.onOpenFilePath!((p) => receivedFiles.push(p));
  mock.emit("xivstrat://open-file", "/tmp/runtime.xivstrat.json");
  assert.deepEqual(receivedFiles, ["/tmp/startup.xivstrat.json", "/tmp/runtime.xivstrat.json"]);
  unlistenOpen();

  const receivedMenu: string[] = [];
  const unlistenMenu = await host.onNativeMenuCommand!((cmd) => receivedMenu.push(cmd));
  mock.emit("xivstrat://menu", "save-as");
  mock.emit("xivstrat://menu", "invalid-cmd");
  assert.deepEqual(receivedMenu, ["save-as"]);
  unlistenMenu();
});

test("useLiteSession 联动 Tauri 关闭拦截、原生菜单与外部打开确认", async (t) => {
  mockBrowser(t);
  const externalScene = createStarterScene();
  externalScene.title = "外部双击打开";

  const mock = createMockBridge({
    invoke(cmd, args) {
      if (cmd === "take_initial_open_files") return [];
      if (cmd === "load_recovery_draft") return null;
      if (cmd === "read_scene_file") {
        return {
          filePath: String(args?.path),
          fileName: "external.xivstrat.json",
          content: JSON.stringify(externalScene),
        };
      }
      if (cmd === "save_scene_dialog") return "/tmp/before-exit.xivstrat.json";
      if (cmd === "write_scene_file") return undefined;
      return null;
    },
  });

  const host = createTauriHost(mock.bridge);
  let editor!: EditorContext;
  const app = createApp({
    setup() {
      editor = useEditor("", {
        sessionFactory: () => useLiteSession(host, { recoveryDebounceMs: 20 }),
      });
      return () => null;
    },
  });
  app.mount({});
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 15));

  // 干净状态直接允许关闭
  assert.equal(await mock.triggerClose(), true);
  assert.equal(editor.pendingCloseConfirm.value, false);

  // 脏状态拦截关闭并弹出确认
  editor.setSceneTitle("有未保存修改");
  assert.equal(await mock.triggerClose(), false);
  assert.equal(editor.pendingCloseConfirm.value, true);

  // 取消关闭
  editor.cancelCloseConfirm();
  assert.equal(editor.pendingCloseConfirm.value, false);
  assert.equal(mock.destroyed, 0);

  // 原生菜单触发导出和撤销
  mock.emit("xivstrat://menu", "export");
  assert.equal(editor.liteUiRequest.value?.kind, "export");
  mock.emit("xivstrat://menu", "undo");
  assert.equal(editor.isDirty.value, false);

  // 脏状态下外部双击打开场景会挂起确认
  editor.setSceneTitle("等待替换");
  mock.emit("xivstrat://open-file", "/tmp/external.xivstrat.json");
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(editor.pendingExternalOpen.value?.fileName, "external.xivstrat.json");
  editor.replaceWithExternal();
  assert.equal(editor.pendingExternalOpen.value, null);
  assert.equal(editor.scene.value?.title, "外部双击打开");
  assert.equal(editor.isDirty.value, false);

  // 脏状态下保存并退出
  editor.setSceneTitle("退出前保存");
  assert.equal(await mock.triggerClose(), false);
  await editor.confirmCloseWithSave();
  assert.equal(editor.isDirty.value, false);
  assert.equal(mock.destroyed, 1);

  app.unmount();
});

test("session.lite createEditorSession('') 不把空字符串误作 hostOverride，并透传 Rust 字符串错误", async (t) => {
  mockBrowser(t);
  let failSave = false;
  const mock = createMockBridge({
    invoke(cmd) {
      if (cmd === "take_initial_open_files") return [];
      if (cmd === "load_recovery_draft") return null;
      if (cmd === "save_scene_dialog") {
        if (failSave) return Promise.reject("磁盘只读，无法写入");
        return "/tmp/via-lite-session.xivstrat.json";
      }
      return null;
    },
  });

  const host = createTauriHost(mock.bridge);
  let editor!: EditorContext;
  // 与 main.ts 相同的 app 级 provide，确保 setup 内 inject 能拿到 Tauri 宿主。
  const app = createApp({
    setup() {
      editor = useEditor("", { sessionFactory: createLiteEditorSession });
      return () => null;
    },
  });
  app.provide(editorHostKey, host);
  app.mount({});
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 15));

  assert.equal(editor.objects.value.length, 0);
  assert.equal(await editor.saveCurrentScene(), true);
  assert.equal(editor.filePath.value, "/tmp/via-lite-session.xivstrat.json");
  assert.equal(mock.calls.some((c) => c.cmd === "save_scene_dialog"), true);

  failSave = true;
  assert.equal(await editor.saveCurrentScene({ saveAs: true }), false);
  assert.equal(editor.uiError.value, "保存失败：磁盘只读，无法写入");

  app.unmount();
});
