import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createRenderer, nextTick } from "vue";
import { useEditor, type EditorContext } from "../src/composables/useEditor.ts";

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

test("拆分后的领域动作支持无 DOM Event 的类型化调用与校验", async (t) => {
  mockBrowser(t);
  const { editor, unmount } = await mountLocal();

  // 场景标题
  assert.equal(editor.setSceneTitle("  测试标题  "), "测试标题");
  assert.equal(editor.scene.value?.title, "测试标题");

  // 对象层级合法与非法校验
  assert.equal(editor.setObjectLayer("15"), "15");
  assert.equal(editor.selectedObject.value?.layer, 15);
  assert.equal(editor.setObjectLayer("1000"), "15");
  assert.match(editor.uiError.value, /层级/);
  assert.equal(editor.selectedObject.value?.layer, 15);

  // 形状尺寸校验（环形内外半径约束）
  assert.ok(await editor.addObjectAt("ring", 100, 120));
  assert.equal(editor.setShapeNumber("innerRadius", "90"), "40");
  assert.match(editor.uiError.value, /内半径/);
  assert.equal(editor.setShapeNumber("outerRadius", "120"), "120");
  assert.equal(editor.shapeNumber("outerRadius"), 120);

  // 姿态坐标边界裁剪
  assert.equal(editor.setPoseX("9999"), String(editor.scene.value!.arena.width));
  assert.equal(editor.setPoseY("-50"), "0");
  assert.equal(editor.activePose.value?.x, editor.scene.value!.arena.width);
  assert.equal(editor.activePose.value?.y, 0);

  // 关键帧时间修改
  const second = editor.sortedKeyframes.value[1]!;
  editor.selectKeyframe(second.id);
  const nextTime = await editor.setKeyframeTime(String(second.atMs + 200));
  assert.equal(nextTime, String(second.atMs + 200));
  assert.equal(editor.selectedKeyframe.value?.atMs, second.atMs + 200);

  // 步骤标题校验与修改
  await editor.addNewStep();
  const step = editor.steps.value.at(-1)!;
  assert.equal(editor.setStepTitle(step.id, "   ", step.title), step.title);
  assert.match(editor.uiError.value, /步骤标题/);
  assert.equal(editor.setStepTitle(step.id, "  分散  ", step.title), "分散");
  assert.equal(editor.steps.value.at(-1)?.title, "分散");

  // 场地背景图与比例尺设置
  assert.equal(editor.setArenaBackground("  arenas/m5s-p2.webp  "), "arenas/m5s-p2.webp");
  assert.equal(editor.scene.value?.arena.background?.assetId, "arenas/m5s-p2.webp");
  assert.equal(editor.setArenaBackground(""), "");
  assert.equal(editor.scene.value?.arena.background, undefined);

  assert.equal(editor.setArenaMetersPerUnit("15"), "15");
  assert.equal(editor.scene.value?.arena.metersPerUnit, 15);
  assert.equal(editor.setArenaMetersPerUnit("-2"), "15");
  assert.match(editor.uiError.value, /比例尺/);
  assert.equal(editor.setArenaMetersPerUnit(""), "");
  assert.equal(editor.scene.value?.arena.metersPerUnit, undefined);

  // 统一时间轴：新增步骤帧、移动帧同步步骤、互转与删除清理
  const stepsBefore = editor.steps.value.length;
  const kfsBefore = editor.sortedKeyframes.value.length;
  await editor.addNewKeyframe({ withStep: true });
  assert.equal(editor.sortedKeyframes.value.length, kfsBefore + 1);
  assert.equal(editor.steps.value.length, stepsBefore + 1);
  const newKf = editor.sortedKeyframes.value.at(-1)!;
  const boundStep = editor.steps.value.find((s) => s.atMs === newKf.atMs);
  assert.ok(boundStep);

  assert.equal(await editor.commitKeyframeTimeChange(newKf.id, newKf.atMs + 500), true);
  assert.equal(
    editor.steps.value.find((s) => s.id === boundStep!.id)?.atMs,
    newKf.atMs + 500,
  );

  // 切换为纯过渡帧，再切回步骤帧
  await editor.toggleKeyframeStep(newKf.id);
  assert.equal(editor.steps.value.some((s) => s.atMs === newKf.atMs + 500), false);
  await editor.toggleKeyframeStep(newKf.id);
  assert.equal(editor.steps.value.some((s) => s.atMs === newKf.atMs + 500), true);

  // 删除步骤帧同步清理绑定步骤
  editor.selectKeyframe(newKf.id);
  editor.removeCurrentKeyframe();
  assert.ok(editor.pendingDelete.value?.label.includes("步骤"));
  await editor.confirmDelete();
  assert.equal(editor.sortedKeyframes.value.length, kfsBefore);
  assert.equal(editor.steps.value.length, stepsBefore);

  unmount();
});

test("对象编组：创建、整组选择、重命名、孤立成员自动清理、解散与撤销重做", async (t) => {
  mockBrowser(t);
  const { editor, unmount } = await mountLocal();
  const ids = editor.objects.value.slice(0, 3).map((o) => o.id);
  assert.ok(ids.length >= 3);

  // 至少选中 2 个对象才能编组
  editor.selectObject(ids[0]!);
  assert.equal(editor.groupSelectedObjects(), null);

  // 编组前两个对象
  editor.selectObjects([ids[0]!, ids[1]!]);
  const groupName = editor.groupSelectedObjects();
  assert.equal(groupName, "编组 1");
  await nextTick();
  assert.equal(editor.objects.value.find((o) => o.id === ids[0])?.group, "编组 1");
  assert.equal(editor.objects.value.find((o) => o.id === ids[1])?.group, "编组 1");

  // 整组选择并指定主选对象
  editor.clearSelection();
  editor.selectGroup("编组 1", { primaryId: ids[0] });
  assert.deepEqual(editor.selectedObjectIds.value, [ids[1]!, ids[0]!]);
  assert.equal(editor.selectedObjectId.value, ids[0]!);

  // 重命名编组（拒绝空串和重名）
  assert.equal(editor.renameGroup("编组 1", "   "), null);
  assert.equal(editor.renameGroup("编组 1", "  前锋组  "), "前锋组");
  await nextTick();
  assert.equal(editor.objects.value.find((o) => o.id === ids[0])?.group, "前锋组");
  assert.equal(editor.objects.value.find((o) => o.id === ids[1])?.group, "前锋组");

  // 仅移出其中一个成员时，剩余 1 名孤立成员自动解除编组
  editor.selectObject(ids[0]!);
  assert.equal(editor.ungroupSelectedObjects(), true);
  await nextTick();
  assert.equal(editor.objects.value.find((o) => o.id === ids[0])?.group, undefined);
  assert.equal(editor.objects.value.find((o) => o.id === ids[1])?.group, undefined);

  // 一次撤销恢复整个“移出+孤立清理”批次
  editor.doUndo();
  await nextTick();
  assert.equal(editor.objects.value.find((o) => o.id === ids[0])?.group, "前锋组");
  assert.equal(editor.objects.value.find((o) => o.id === ids[1])?.group, "前锋组");

  // 整组隐藏/显示
  assert.equal(editor.toggleGroupVisibility("前锋组"), true);
  await nextTick();
  assert.equal(editor.frame.value?.poses[ids[0]!]?.visible, false);
  assert.equal(editor.frame.value?.poses[ids[1]!]?.visible, false);
  assert.equal(editor.toggleGroupVisibility("前锋组"), true);
  await nextTick();
  assert.equal(editor.frame.value?.poses[ids[0]!]?.visible, true);

  // 按名称解散编组
  assert.equal(editor.ungroupByName("前锋组"), true);
  await nextTick();
  assert.equal(editor.objects.value.find((o) => o.id === ids[0])?.group, undefined);
  assert.equal(editor.objects.value.find((o) => o.id === ids[1])?.group, undefined);

  unmount();
});
