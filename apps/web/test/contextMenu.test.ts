import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createRenderer, nextTick } from "vue";
import { useEditor, type EditorContext } from "../src/composables/useEditor.ts";
import { useContextMenu, type ContextMenuEntry } from "../src/composables/useContextMenu.ts";
import {
  buildCanvasBlankContextMenu,
  buildGroupContextMenu,
  buildObjectContextMenu,
  buildPathContextMenu,
  buildTimelineNodeContextMenu,
  buildTimelineTrackContextMenu,
} from "../src/composables/editorContextMenus.ts";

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
  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
  });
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

function findItem(entries: ContextMenuEntry[], id: string) {
  for (const entry of entries) {
    if (entry.type === "item") {
      if (entry.id === id) return entry;
      if (entry.children) {
        const found = findItem(entry.children, id);
        if (found) return found;
      }
    }
  }
  return undefined;
}

test("useContextMenu 自动清理首尾和连续重复的分隔线", () => {
  const cm = useContextMenu();
  cm.openMenu(10, 20, [
    { type: "separator" },
    { type: "item", id: "a", label: "A" },
    { type: "separator" },
    { type: "separator" },
    { type: "item", id: "b", label: "B" },
    { type: "separator" },
  ]);
  assert.equal(cm.state.value.open, true);
  assert.deepEqual(
    cm.state.value.items.map((e) => (e.type === "item" ? e.id : e.type)),
    ["a", "separator", "b"],
  );
  cm.closeMenu();
  assert.equal(cm.state.value.open, false);
  assert.equal(cm.state.value.items.length, 0);
});

test("五大右键菜单构造器：单选/多选对象、画布空白、时间轴节点/轨道与路径编辑", async (t) => {
  mockBrowser(t);
  const { editor, unmount } = await mountLocal();
  const objId = editor.selectedObjectId.value;
  assert.ok(objId);

  // 1) 单选对象菜单
  const singleMenu = buildObjectContextMenu(editor, objId);
  assert.ok(findItem(singleMenu, "duplicate"));
  assert.ok(findItem(singleMenu, "layer-front"));
  assert.equal(findItem(singleMenu, "align"), undefined);
  assert.equal(findItem(singleMenu, "paste-pose")?.disabled, true);
  await findItem(singleMenu, "copy-pose")?.action?.();
  assert.equal(editor.hasPoseClipboard.value, true);

  // 2) 多选对象菜单含对齐与分布及编组
  const ids = editor.objects.value.slice(0, 3).map((o) => o.id);
  editor.selectObjects(ids);
  const multiMenu = buildObjectContextMenu(editor, ids[0]!);
  assert.ok(findItem(multiMenu, "align"));
  assert.equal(findItem(multiMenu, "dist-h")?.disabled, false);
  assert.ok(findItem(multiMenu, "group-selected"));
  findItem(multiMenu, "group-selected")?.action?.();
  await nextTick();
  const groupName = editor.objects.value.find((o) => o.id === ids[0])?.group;
  assert.ok(groupName);

  // 2.5) 编组标题右键菜单与单成员“选中整个编组 / 从编组移出”
  let renamed = false;
  const groupMenu = buildGroupContextMenu(editor, groupName!, () => {
    renamed = true;
  });
  assert.ok(findItem(groupMenu, "select-group"));
  assert.ok(findItem(groupMenu, "toggle-group-lock"));
  assert.ok(findItem(groupMenu, "toggle-group-visible"));
  findItem(groupMenu, "rename-group")?.action?.();
  assert.equal(renamed, true);
  editor.selectObject(ids[0]!);
  const memberMenu = buildObjectContextMenu(editor, ids[0]!);
  assert.ok(findItem(memberMenu, "select-group"));
  assert.ok(findItem(memberMenu, "toggle-lock"));
  assert.ok(findItem(memberMenu, "ungroup-selected"));
  // 锁定后删除/路径/层级菜单项禁用
  editor.toggleObjectLock(ids[0]!);
  await nextTick();
  const lockedMenu = buildObjectContextMenu(editor, ids[0]!);
  assert.equal(findItem(lockedMenu, "toggle-lock")?.label, "解锁对象");
  assert.equal(findItem(lockedMenu, "delete-obj")?.disabled, true);
  assert.equal(findItem(lockedMenu, "edit-path")?.disabled, true);
  assert.equal(findItem(lockedMenu, "layer")?.disabled, true);
  editor.toggleObjectLock(ids[0]!);
  await nextTick();
  findItem(groupMenu, "ungroup-all")?.action?.();
  await nextTick();
  assert.equal(editor.objects.value.find((o) => o.id === ids[0])?.group, undefined);

  // 3) 画布空白菜单通过搜索条目添加对象到指定坐标
  const objCountBefore = editor.objects.value.length;
  const blankMenu = buildCanvasBlankContextMenu(editor, [120, 140]);
  const addHere = blankMenu.find((entry) => entry.type === "search" && entry.id === "add-here");
  assert.ok(addHere && addHere.type === "search");
  const matches = addHere.search("圆");
  assert.equal(matches[0]?.key, "circle");
  await addHere.onSelect(matches[0]!.key);
  await nextTick();
  assert.equal(editor.objects.value.length, objCountBefore + 1);
  assert.equal(editor.activePose.value?.x, 120);
  assert.equal(editor.activePose.value?.y, 140);

  // 4) 时间轴节点菜单：首帧禁删，非首帧可删
  const firstKf = editor.sortedKeyframes.value[0]!;
  const secondKf = editor.sortedKeyframes.value[1]!;
  assert.equal(findItem(buildTimelineNodeContextMenu(editor, firstKf.id), "delete-frame")?.disabled, true);
  assert.equal(findItem(buildTimelineNodeContextMenu(editor, secondKf.id), "delete-frame")?.disabled, false);

  // 5) 时间轴空白轨道菜单：手动近邻建步骤不受自动吸附限制
  const kfCountBefore = editor.sortedKeyframes.value.length;
  const trackMenu = buildTimelineTrackContextMenu(editor, 60);
  await findItem(trackMenu, "manual-step-here")?.action?.();
  await nextTick();
  assert.equal(editor.sortedKeyframes.value.length, kfCountBefore + 1);
  assert.equal(editor.selectedKeyframe.value?.atMs, 60);

  // 6) 路径编辑态右键菜单
  editor.selectObject(objId);
  editor.selectKeyframe(editor.sortedKeyframes.value.at(-1)!.id);
  await nextTick();
  editor.path.begin();
  const pathMenuNoPt = buildPathContextMenu(editor, -1);
  assert.equal(findItem(pathMenuNoPt, "remove-waypoint"), undefined);
  assert.ok(findItem(pathMenuNoPt, "finish-path"));
  findItem(pathMenuNoPt, "finish-path")?.action?.();
  assert.equal(editor.path.editing, false);

  unmount();
});
