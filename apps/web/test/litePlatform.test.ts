import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { preloadExportAssets } from "../src/export/assets.ts";
import {
  MAX_LOCAL_IMAGE_BYTES,
  buildLocalAssetId,
  createMemoryLocalAssetStore,
  hasLocalAssetPrefix,
  isLocalAssetId,
  normalizeImageExt,
} from "../src/platform/localAssets.ts";
import {
  MAX_RECENT_LOCAL_FILES,
  clearRecentLocalFiles,
  fileNameFromPath,
  forgetLocalFile,
  getRecentLocalFiles,
  rememberLocalFile,
} from "../src/platform/recentFiles.ts";
import { createStarterScene } from "../src/starter.ts";

function mockLocalStorage(t: TestContext) {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage },
  });
  t.after(() => {
    if (prevWindow === undefined) Reflect.deleteProperty(globalThis, "window");
    else Object.defineProperty(globalThis, "window", { configurable: true, value: prevWindow });
  });
}

test("localAssets 严格校验素材 ID、扩展名、去重哈希与大小限制", async () => {
  assert.equal(hasLocalAssetPrefix("local:0123456789abcdef.png"), true);
  assert.equal(hasLocalAssetPrefix("arenas/m5s.webp"), false);

  assert.equal(isLocalAssetId("local:0123456789abcdef.png"), true);
  assert.equal(isLocalAssetId("local:abcdef0123456789.webp"), true);
  assert.equal(isLocalAssetId("local:0000000000000000.jpg"), true);
  assert.equal(isLocalAssetId("local:../secret.png"), false);
  assert.equal(isLocalAssetId("local:0123456789abcdef.gif"), false);
  assert.equal(isLocalAssetId("local:0123456789ABCDEF.png"), false);
  assert.equal(isLocalAssetId("local:1234.png"), false);

  assert.equal(normalizeImageExt("image/png"), "png");
  assert.equal(normalizeImageExt("arena.WEBP"), "webp");
  assert.equal(normalizeImageExt("bg.jpeg"), "jpg");
  assert.equal(normalizeImageExt("image/svg+xml"), null);

  const bytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const id1 = await buildLocalAssetId(bytes, "png");
  const id2 = await buildLocalAssetId(bytes, "png");
  assert.equal(id1, id2);
  assert.equal(isLocalAssetId(id1), true);
  assert.ok(id1.length <= 120);

  const store = createMemoryLocalAssetStore();
  try {
    const imported1 = await store.importBytes(bytes, "png");
    const imported2 = await store.importBlob(new Blob([bytes], { type: "image/png" }), "map.png");
    assert.equal(imported1, imported2);
    assert.equal(store.has(imported1), true);
    const loaded = store.getBlob(imported1);
    assert.ok(loaded);
    assert.equal(loaded.size, bytes.byteLength);

    assert.equal(store.getBlob("local:../escape.png"), null);

    await assert.rejects(
      () => store.importBytes(new Uint8Array(0), "png"),
      /为空/,
    );
    await assert.rejects(
      () => store.importBytes(new Uint8Array(MAX_LOCAL_IMAGE_BYTES + 1), "png"),
      /10 MB/,
    );
    await assert.rejects(
      () => store.importBlob(new Blob([bytes], { type: "image/gif" }), "anim.gif"),
      /PNG|WebP|JPEG/,
    );
  } finally {
    store.dispose();
  }
});

test("recentFiles 兼容跨平台路径并支持去重置顶、上限裁剪与移除", (t) => {
  mockLocalStorage(t);
  clearRecentLocalFiles();

  assert.equal(fileNameFromPath("/Users/alice/strats/p3.xivstrat.json"), "p3.xivstrat.json");
  assert.equal(fileNameFromPath("C:\\Users\\alice\\strats\\p4.xivstrat.json"), "p4.xivstrat.json");

  for (let i = 1; i <= MAX_RECENT_LOCAL_FILES + 3; i += 1) {
    rememberLocalFile({
      filePath: `/tmp/scene-${i}.xivstrat.json`,
      fileName: `scene-${i}.xivstrat.json`,
      title: `场景 ${i}`,
      openedAt: `2027-01-02T10:00:${String(i).padStart(2, "0")}.000Z`,
    });
  }
  let list = getRecentLocalFiles();
  assert.equal(list.length, MAX_RECENT_LOCAL_FILES);
  assert.equal(list[0]?.filePath, `/tmp/scene-${MAX_RECENT_LOCAL_FILES + 3}.xivstrat.json`);

  // 重复打开旧条目应置顶而不增加数量
  rememberLocalFile({
    filePath: `/tmp/scene-5.xivstrat.json`,
    fileName: "scene-5.xivstrat.json",
    title: "场景 5（重命名）",
  });
  list = getRecentLocalFiles();
  assert.equal(list.length, MAX_RECENT_LOCAL_FILES);
  assert.equal(list[0]?.filePath, `/tmp/scene-5.xivstrat.json`);
  assert.equal(list[0]?.title, "场景 5（重命名）");

  forgetLocalFile(`/tmp/scene-5.xivstrat.json`);
  list = getRecentLocalFiles();
  assert.equal(list.some((item) => item.filePath === `/tmp/scene-5.xivstrat.json`), false);
});

test("preloadExportAssets 支持通过 loadBackgroundBlob 离线加载 local:* 背景并在缺失时降级告警", async (t) => {
  const prevCreateImageBitmap = (globalThis as { createImageBitmap?: unknown }).createImageBitmap;
  const fakeBitmap = { width: 100, height: 100, close() {} };
  Object.defineProperty(globalThis, "createImageBitmap", {
    configurable: true,
    value: async () => fakeBitmap,
  });
  const prevFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error("should not fetch network for local asset");
  }) as typeof fetch;

  t.after(() => {
    if (prevCreateImageBitmap === undefined) {
      Reflect.deleteProperty(globalThis, "createImageBitmap");
    } else {
      Object.defineProperty(globalThis, "createImageBitmap", {
        configurable: true,
        value: prevCreateImageBitmap,
      });
    }
    globalThis.fetch = prevFetch;
  });

  const scene = createStarterScene();
  const localId = "local:0123456789abcdef.png";
  scene.arena.background = { assetId: localId };
  // 去掉 actor 避免测试去拉取角色图标 CDN
  scene.objects = [
    { id: "zone", kind: "shape", shape: "circle", radius: 40, tone: "danger" },
  ];
  scene.keyframes = [
    { id: "k0", atMs: 0, states: { zone: { x: 100, y: 100 } } },
  ];
  scene.steps = [];

  const hit = await preloadExportAssets(scene, {
    loadBackgroundBlob: async (id) => (id === localId ? new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }) : null),
  });
  assert.equal(hit.backgroundImage, fakeBitmap);
  assert.equal(hit.warnings.length, 0);
  assert.equal(fetchCalls, 0);
  hit.dispose();

  const miss = await preloadExportAssets(scene);
  assert.equal(miss.backgroundImage, null);
  assert.equal(fetchCalls, 0);
  assert.ok(miss.warnings.some((msg) => msg.includes("本地背景图")));
  miss.dispose();
});
