import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createRenderer, nextTick } from "vue";
import { useEditor, type EditorContext } from "../src/composables/useEditor.ts";
import { AUTO_KEYFRAME_SNAP_MS } from "../src/composables/useTimelinePlayback.ts";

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

  let nextId = 1;
  const callbacks = new Map<number, (now: number) => void>();
  const origRaf = globalThis.requestAnimationFrame;
  const origCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (cb) => {
    const id = nextId++;
    callbacks.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    callbacks.delete(id);
  };

  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancel;
  });

  return {
    browser,
    flushFrame(now: number) {
      const pending = [...callbacks.values()];
      callbacks.clear();
      for (const cb of pending) cb(now);
    },
  };
}

function keyEvent(type: "keydown" | "keyup", init: { code?: string; key?: string; shiftKey?: boolean; repeat?: boolean }) {
  const event = new Event(type, { cancelable: true }) as Event & {
    code: string;
    key: string;
    shiftKey: boolean;
    metaKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    repeat: boolean;
  };
  event.code = init.code ?? "";
  event.key = init.key ?? "";
  event.shiftKey = init.shiftKey ?? false;
  event.metaKey = false;
  event.ctrlKey = false;
  event.altKey = false;
  event.repeat = init.repeat ?? false;
  return event;
}

async function mountLocal() {
  let editor!: EditorContext;
  const app = createApp({
    setup() {
      editor = useEditor("");
      return () => null;
    },
  });
  app.mount({});
  await nextTick();
  return { editor, unmount: () => app.unmount() };
}

test("同窗播放：scrub 在中间时刻可交互编辑，附近吸附关键帧，snap 回到最近帧", async (t) => {
  mockBrowser(t);
  const { editor, unmount } = await mountLocal();
  const pb = editor.playback;

  assert.equal(pb.playing.value, false);
  assert.equal(pb.isBetweenKeyframes.value, false);
  assert.equal(pb.displayTimeMs.value, 0);

  // 拖动到两帧之间（仍允许拖动手势触发自动插帧/吸附）
  pb.scrubTo(900);
  await nextTick();
  assert.equal(pb.isBetweenKeyframes.value, true);
  assert.equal(pb.displayTimeMs.value, 900);
  assert.equal(editor.canDrag.value, true);

  // 靠近首帧 15ms 内自动磁吸
  pb.scrubTo(10);
  await nextTick();
  assert.equal(pb.isBetweenKeyframes.value, false);
  assert.equal(pb.displayTimeMs.value, 0);
  assert.equal(editor.canDrag.value, true);

  // 停在靠近末帧的中间位置后一键回到最近关键帧
  pb.scrubTo(1400);
  await nextTick();
  assert.equal(pb.isBetweenKeyframes.value, true);
  pb.snapToNearestKeyframe();
  await nextTick();
  assert.equal(pb.isBetweenKeyframes.value, false);
  assert.equal(editor.selectedKeyframeId.value, editor.sortedKeyframes.value.at(-1)?.id);

  unmount();
});

test("自动插帧：靠近关键帧强制吸附不新建帧，远离时自动插帧，手动按钮可近邻建步骤", async (t) => {
  mockBrowser(t);
  const { editor, unmount } = await mountLocal();
  const pb = editor.playback;
  const firstId = editor.sortedKeyframes.value[0]!.id;
  const initialCount = editor.sortedKeyframes.value.length;
  const initialSteps = editor.steps.value.length;
  const objId = editor.selectedObjectId.value;
  assert.ok(objId);

  // 1) 距离首帧 60ms（<= AUTO_KEYFRAME_SNAP_MS）：编辑 X 应吸附到首帧且不新增关键帧
  assert.ok(60 <= AUTO_KEYFRAME_SNAP_MS);
  pb.scrubTo(60);
  await nextTick();
  assert.equal(pb.isBetweenKeyframes.value, true);
  assert.equal(pb.nearbyAutoSnapKeyframe.value?.id, firstId);
  assert.equal(editor.setPoseX("123"), "123");
  await nextTick();
  assert.equal(editor.sortedKeyframes.value.length, initialCount);
  assert.equal(editor.selectedKeyframeId.value, firstId);
  assert.equal(editor.scene.value?.keyframes[0]?.states[objId]?.x, 123);

  // 2) 距离所有关键帧都 > 100ms（500ms）：编辑 X 应自动插入过渡帧
  pb.scrubTo(500);
  await nextTick();
  assert.equal(pb.isBetweenKeyframes.value, true);
  assert.equal(pb.nearbyAutoSnapKeyframe.value, null);
  assert.equal(editor.setPoseX("234"), "234");
  await nextTick();
  assert.equal(editor.sortedKeyframes.value.length, initialCount + 1);
  assert.equal(editor.steps.value.length, initialSteps);
  const autoKf = editor.selectedKeyframe.value!;
  assert.equal(autoKf.atMs, 500);
  assert.equal(autoKf.states[objId]?.x, 234);

  // 3) 停在靠近首帧 60ms 处，手动调用 insertKeyframeAt 仍可建立新关键帧与绑定步骤
  const manualRes = await editor.insertKeyframeAt(60, { withStep: true });
  await nextTick();
  assert.ok(manualRes?.inserted);
  assert.equal(editor.sortedKeyframes.value.length, initialCount + 2);
  assert.equal(editor.steps.value.length, initialSteps + 1);
  assert.equal(editor.selectedKeyframe.value?.atMs, 60);

  unmount();
});

test("自动插帧：在远离关键帧的中间时刻添加素材自动插入新过渡帧", async (t) => {
  mockBrowser(t);
  const { editor, unmount } = await mountLocal();
  const initialKfCount = editor.sortedKeyframes.value.length;
  const initialObjCount = editor.objects.value.length;

  editor.playback.scrubTo(600);
  await nextTick();
  const ok = await editor.addObjectAt("circle", 150, 160);
  await nextTick();
  assert.equal(ok, true);
  assert.equal(editor.sortedKeyframes.value.length, initialKfCount + 1);
  assert.equal(editor.objects.value.length, initialObjCount + 1);
  assert.equal(editor.selectedKeyframe.value?.atMs, 600);

  unmount();
});

test("三态循环模式、本段循环回绕与 stepKeyframe 导航", async (t) => {
  const { flushFrame } = mockBrowser(t);
  const { editor, unmount } = await mountLocal();
  const pb = editor.playback;
  const sorted = editor.sortedKeyframes.value;
  assert.ok(sorted.length >= 2);

  // 循环三态：off -> all -> segment -> off
  assert.equal(pb.loopMode.value, "off");
  assert.equal(pb.cycleLoopMode(), "all");
  assert.equal(pb.cycleLoopMode(), "segment");
  assert.equal(pb.cycleLoopMode(), "off");

  // 选中第 2 帧，本段应为 [k0, k1]
  editor.selectKeyframe(sorted[1]!.id);
  await nextTick();
  assert.equal(pb.segmentRange.value?.fromId, sorted[0]!.id);
  assert.equal(pb.segmentRange.value?.toId, sorted[1]!.id);

  // playSegment 在本段内循环回绕
  pb.speed.value = 1;
  pb.playSegment();
  assert.equal(pb.loopMode.value, "segment");
  assert.equal(pb.playing.value, true);
  const seg = pb.segmentRange.value!;
  pb.playheadMs.value = seg.toMs - 30;
  flushFrame(performance.now() + 80);
  assert.ok(pb.playheadMs.value >= seg.fromMs && pb.playheadMs.value < seg.toMs);
  pb.pause();

  // stepKeyframe 导航
  pb.scrubTo(sorted[0]!.atMs + 400);
  await nextTick();
  pb.stepKeyframe(1);
  assert.equal(editor.selectedKeyframeId.value, sorted[1]!.id);
  pb.stepKeyframe(-1);
  assert.equal(editor.selectedKeyframeId.value, sorted[0]!.id);

  unmount();
});

test("智能 Space、Shift+Space 与 [ / ] / Home 快捷键联动", async (t) => {
  const { browser } = mockBrowser(t);
  const { editor, unmount } = await mountLocal();
  const pb = editor.playback;
  const sorted = editor.sortedKeyframes.value;

  // 短按 Space 切换播放/暂停
  browser.dispatchEvent(keyEvent("keydown", { code: "Space", key: " " }));
  browser.dispatchEvent(keyEvent("keyup", { code: "Space", key: " " }));
  assert.equal(pb.playing.value, true);
  browser.dispatchEvent(keyEvent("keydown", { code: "Space", key: " " }));
  browser.dispatchEvent(keyEvent("keyup", { code: "Space", key: " " }));
  assert.equal(pb.playing.value, false);

  // Space 按住期间发生平移，松手不触发播放
  browser.dispatchEvent(keyEvent("keydown", { code: "Space", key: " " }));
  editor.viewport.markSpacePanned();
  browser.dispatchEvent(keyEvent("keyup", { code: "Space", key: " " }));
  assert.equal(pb.playing.value, false);

  // Shift + Space 开启本段循环播放
  browser.dispatchEvent(keyEvent("keydown", { code: "Space", key: " ", shiftKey: true }));
  assert.equal(pb.playing.value, true);
  assert.equal(pb.loopMode.value, "segment");

  // Esc 退出播放
  browser.dispatchEvent(keyEvent("keydown", { code: "Escape", key: "Escape" }));
  assert.equal(pb.playing.value, false);

  // ] / [ / Home 帧导航
  browser.dispatchEvent(keyEvent("keydown", { key: "]" }));
  assert.equal(editor.selectedKeyframeId.value, sorted[1]!.id);
  browser.dispatchEvent(keyEvent("keydown", { key: "[" }));
  assert.equal(editor.selectedKeyframeId.value, sorted[0]!.id);
  browser.dispatchEvent(keyEvent("keydown", { key: "]" }));
  browser.dispatchEvent(keyEvent("keydown", { key: "Home" }));
  assert.equal(pb.playheadMs.value, 0);
  assert.equal(editor.selectedKeyframeId.value, sorted[0]!.id);

  unmount();
});

test("同窗播放：play/pause 联动 canvasMode，且从路径编辑态播放暂停后恢复路径编辑", async (t) => {
  const { flushFrame } = mockBrowser(t);
  const { editor, unmount } = await mountLocal();
  const pb = editor.playback;

  // 进入路径编辑再播放
  editor.path.begin();
  assert.ok(editor.canvasMode.isPathEditing.value);
  pb.speed.value = 2;
  pb.play(0);
  assert.ok(pb.playing.value);
  assert.ok(editor.canvasMode.isPreviewing.value);

  // 模拟一帧 100ms，2× 倍速推进 200ms
  flushFrame(performance.now() + 100);
  assert.ok(pb.playheadMs.value > 0);

  pb.pause();
  assert.equal(pb.playing.value, false);
  assert.ok(editor.canvasMode.isPathEditing.value);

  pb.restart();
  assert.equal(pb.playheadMs.value, 0);
  assert.equal(editor.selectedKeyframeId.value, editor.sortedKeyframes.value[0]?.id);

  unmount();
});
