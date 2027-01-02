import type { Point } from "@xivstrat/diagram-core";
import { ACTOR_ROLE_OPTIONS } from "../assets";
import { buildAssetCategories, searchAssetItems } from "../assetCatalog";
import type { EditorContext } from "./useEditor";
import type { ContextMenuEntry } from "./useContextMenu";
import { objectDisplay } from "./editorLabels";

const ASSET_CATEGORIES = buildAssetCategories(ACTOR_ROLE_OPTIONS);

function formatSec(ms: number): string {
  return (ms / 1000).toFixed(2);
}

/** 画布对象或左侧对象列表条目右键菜单。 */
export function buildObjectContextMenu(
  editor: EditorContext,
  targetId: string,
): ContextMenuEntry[] {
  const {
    scene,
    objects,
    selectedObjectIds,
    isFirstKeyframe,
    activeExplicitState,
    activeTransition,
    transitionMode,
    canEditTransition,
    structureBusy,
    playback,
    path,
  } = editor;

  const target = objects.value.find((item) => item.id === targetId);
  if (!target) return [];

  const count = selectedObjectIds.value.length;
  const isMulti = count > 1;
  const allLocked = editor.selectedObjects.value.length > 0 && editor.selectedObjects.value.every((item) => !!item.locked);
  const targetLocked = !!target.locked;
  const isOnKeyframe = !playback.playing.value && !playback.isBetweenKeyframes.value;
  const livePose = playback.displayFrame.value?.poses[targetId] ?? editor.activePose.value;
  const isVisible = livePose?.visible ?? true;
  const canRoute = !isMulti && !targetLocked && isOnKeyframe && !path.unavailable;
  const canTransition = !isMulti && !targetLocked && isOnKeyframe && !isFirstKeyframe.value && !!activeExplicitState.value && canEditTransition.value;

  const transitionChildren: ContextMenuEntry[] = [
    {
      type: "item",
      id: "tr-hold",
      label: "保持至帧末（hold）",
      checked: transitionMode.value === "hold",
      disabled: !canTransition,
      action: () => {
        path.finish();
        editor.setTransitionMode("hold");
      },
    },
    {
      type: "item",
      id: "tr-cut",
      label: "瞬间切换（cut）",
      checked: transitionMode.value === "cut",
      disabled: !canTransition,
      action: () => {
        path.finish();
        editor.setTransitionMode("cut");
      },
    },
    {
      type: "item",
      id: "tr-linear",
      label: "匀速移动（linear）",
      checked: transitionMode.value === "linear",
      disabled: !canTransition,
      action: () => {
        path.finish();
        editor.setTransitionMode("linear");
      },
    },
    {
      type: "item",
      id: "tr-via",
      label: "自定义路径（via）",
      checked: transitionMode.value === "via",
      disabled: !canRoute,
      action: () => path.begin(),
    },
  ];

  if (canTransition && (transitionMode.value === "linear" || transitionMode.value === "via")) {
    const easing = activeTransition.value?.easing ?? "linear";
    transitionChildren.push(
      { type: "separator" },
      { type: "header", label: "速度曲线" },
      {
        type: "item",
        id: "ease-linear",
        label: "匀速（linear）",
        checked: easing === "linear",
        action: () => editor.setTransitionEasing("linear"),
      },
      {
        type: "item",
        id: "ease-in",
        label: "缓入（ease-in）",
        checked: easing === "ease-in",
        action: () => editor.setTransitionEasing("ease-in"),
      },
      {
        type: "item",
        id: "ease-out",
        label: "缓出（ease-out）",
        checked: easing === "ease-out",
        action: () => editor.setTransitionEasing("ease-out"),
      },
      {
        type: "item",
        id: "ease-in-out",
        label: "缓入缓出（ease-in-out）",
        checked: easing === "ease-in-out",
        action: () => editor.setTransitionEasing("ease-in-out"),
      },
    );
    if (transitionMode.value === "via") {
      const curve = activeTransition.value?.curve ?? "polyline";
      transitionChildren.push(
        { type: "separator" },
        { type: "header", label: "路径形态" },
        {
          type: "item",
          id: "curve-polyline",
          label: "折线（polyline）",
          checked: curve === "polyline",
          action: () => editor.setTransitionCurve("polyline"),
        },
        {
          type: "item",
          id: "curve-smooth",
          label: "平滑曲线（smooth）",
          checked: curve === "smooth",
          action: () => editor.setTransitionCurve("smooth"),
        },
      );
    }
  }

  const entries: ContextMenuEntry[] = [
    {
      type: "header",
      label: isMulti ? `已选 ${count} 个对象` : objectDisplay(target),
    },
  ];

  if (editor.inspectorDismissed.value) {
    entries.push({
      type: "item",
      id: "show-inspector",
      label: "显示对象属性",
      action: () => editor.openObjectInspector(),
    });
  }

  entries.push(
    {
      type: "item",
      id: "toggle-lock",
      label: allLocked ? (isMulti ? "解锁所选对象" : "解锁对象") : (isMulti ? "锁定所选对象" : "锁定对象"),
      shortcut: "Mod+Shift+L",
      disabled: structureBusy.value,
      action: () => {
        editor.toggleSelectedLock();
      },
    },
    {
      type: "item",
      id: "duplicate",
      label: isMulti ? `复制所选对象（${count}）` : "复制对象",
      shortcut: "Mod+D",
      disabled: structureBusy.value,
      action: () => editor.duplicateSelectedObjects(),
    },
    {
      type: "item",
      id: "copy-pose",
      label: isMulti ? "复制所选站位" : "复制站位",
      shortcut: "Mod+C",
      action: () => {
        editor.copySelectedPoses();
      },
    },
    {
      type: "item",
      id: "paste-pose",
      label: "粘贴站位",
      shortcut: "Mod+V",
      disabled: !editor.hasPoseClipboard.value || allLocked,
      action: () => {
        editor.pastePoses();
      },
    },
    {
      type: "item",
      id: "toggle-visible",
      label: isVisible ? "本帧隐藏" : "本帧显示",
      shortcut: "Mod+Shift+H",
      disabled: structureBusy.value || allLocked,
      action: () => {
        editor.toggleSelectedVisibility();
      },
    },
    { type: "separator" },
    {
      type: "item",
      id: "edit-path",
      label: "编辑移动路径",
      shortcut: "P",
      disabled: !canRoute,
      action: () => path.begin(),
    },
    {
      type: "item",
      id: "transition",
      label: "入场过渡",
      disabled: !canTransition && !canRoute,
      children: transitionChildren,
    },
    {
      type: "item",
      id: "layer",
      label: "层级顺序",
      disabled: allLocked,
      children: [
        {
          type: "item",
          id: "layer-front",
          label: "置于顶层",
          shortcut: "Mod+Shift+]",
          action: () => {
            editor.adjustSelectedLayer("front");
          },
        },
        {
          type: "item",
          id: "layer-forward",
          label: "上移一层",
          shortcut: "Mod+]",
          action: () => {
            editor.adjustSelectedLayer("forward");
          },
        },
        {
          type: "item",
          id: "layer-backward",
          label: "下移一层",
          shortcut: "Mod+[",
          action: () => {
            editor.adjustSelectedLayer("backward");
          },
        },
        {
          type: "item",
          id: "layer-back",
          label: "置于底层",
          shortcut: "Mod+Shift+[",
          action: () => {
            editor.adjustSelectedLayer("back");
          },
        },
      ],
    },
  );

  if (isMulti) {
    entries.push({
      type: "item",
      id: "align",
      label: "对齐与分布",
      disabled: allLocked,
      children: [
        {
          type: "item",
          id: "align-left",
          label: "左对齐",
          action: () => {
            editor.alignSelectedObjects("left");
          },
        },
        {
          type: "item",
          id: "align-cx",
          label: "水平居中对齐",
          action: () => {
            editor.alignSelectedObjects("center-x");
          },
        },
        {
          type: "item",
          id: "align-right",
          label: "右对齐",
          action: () => {
            editor.alignSelectedObjects("right");
          },
        },
        { type: "separator" },
        {
          type: "item",
          id: "align-top",
          label: "顶对齐",
          action: () => {
            editor.alignSelectedObjects("top");
          },
        },
        {
          type: "item",
          id: "align-cy",
          label: "垂直居中对齐",
          action: () => {
            editor.alignSelectedObjects("center-y");
          },
        },
        {
          type: "item",
          id: "align-bottom",
          label: "底对齐",
          action: () => {
            editor.alignSelectedObjects("bottom");
          },
        },
        { type: "separator" },
        {
          type: "item",
          id: "dist-h",
          label: "水平等距分布",
          disabled: count < 3,
          action: () => {
            editor.distributeSelectedObjects("horizontal");
          },
        },
        {
          type: "item",
          id: "dist-v",
          label: "垂直等距分布",
          disabled: count < 3,
          action: () => {
            editor.distributeSelectedObjects("vertical");
          },
        },
      ],
    });
  }

  const canGroup = isMulti && !structureBusy.value;
  const anyGrouped = editor.selectedObjects.value.some((item) => !!item.group);
  const targetGroupCount = target.group
    ? objects.value.filter((item) => item.group === target.group).length
    : 0;
  if (canGroup || (anyGrouped && !structureBusy.value) || (!isMulti && target.group && targetGroupCount > 1)) {
    entries.push({ type: "separator" });
    if (isMulti) {
      entries.push({
        type: "item",
        id: "group-selected",
        label: `编组（${count}）`,
        shortcut: "Mod+G",
        disabled: structureBusy.value,
        action: () => {
          editor.groupSelectedObjects();
        },
      });
    }
    if (!isMulti && target.group && targetGroupCount > 1) {
      entries.push({
        type: "item",
        id: "select-group",
        label: `选中整个编组「${target.group}」`,
        action: () => {
          editor.selectGroup(target.group!, { primaryId: targetId });
        },
      });
    }
    if (anyGrouped) {
      entries.push({
        type: "item",
        id: "ungroup-selected",
        label: !isMulti && target.group ? "从编组移出" : "取消编组",
        shortcut: "Mod+Shift+G",
        disabled: structureBusy.value,
        action: () => {
          editor.ungroupSelectedObjects();
        },
      });
    }
  }

  const canResetPrev = !!scene.value && isOnKeyframe && !isFirstKeyframe.value && !structureBusy.value && !allLocked;
  entries.push(
    {
      type: "item",
      id: "reset-prev",
      label: "恢复上一帧位置",
      disabled: !canResetPrev,
      action: () => {
        editor.resetSelectedToPreviousKeyframe();
      },
    },
    { type: "separator" },
    {
      type: "item",
      id: "delete-obj",
      label: "删除对象",
      shortcut: "Delete",
      danger: true,
      disabled: structureBusy.value || targetLocked || objects.value.length <= 1,
      action: () => editor.removeSelectedObject(),
    },
  );

  return entries;
}

/** 画布空白处右键菜单：按点击落点场地坐标快捷搜索添加对象或调整视图。 */
export function buildCanvasBlankContextMenu(
  editor: EditorContext,
  point: Point,
): ContextMenuEntry[] {
  const [x, y] = point;

  return [
    { type: "header", label: `坐标 ${x}, ${y}` },
    {
      type: "search",
      id: "add-here",
      placeholder: "添加素材…",
      disabled: editor.structureBusy.value,
      autoFocus: true,
      search: (query) => searchAssetItems(ASSET_CATEGORIES, query),
      onSelect: (kind) => editor.addObjectAt(kind, x, y),
    },
    { type: "separator" },
    {
      type: "item",
      id: "paste-pose-blank",
      label: "粘贴站位",
      shortcut: "Mod+V",
      disabled: !editor.hasPoseClipboard.value,
      action: () => {
        editor.pastePoses();
      },
    },
    { type: "separator" },
    {
      type: "item",
      id: "select-all",
      label: "全选本帧可见对象",
      shortcut: "Mod+A",
      action: () => editor.selectAllVisibleObjects(),
    },
    {
      type: "item",
      id: "clear-selection",
      label: "取消选择",
      shortcut: "Esc",
      disabled: editor.selectedObjectIds.value.length === 0,
      action: () => editor.clearSelection(),
    },
    { type: "separator" },
    {
      type: "item",
      id: "toggle-snap",
      label: "网格吸附",
      shortcut: "Shift+G",
      checked: editor.snapEnabled.value,
      action: () => editor.toggleSnap(),
    },
    {
      type: "item",
      id: "toggle-grid",
      label: "辅助网格",
      shortcut: "G",
      checked: editor.grid.value,
      action: () => editor.toggleGrid(),
    },
    {
      type: "item",
      id: "reset-view",
      label: "重置视图 100%",
      shortcut: "0",
      disabled: editor.viewport.isDefault.value,
      action: () => editor.viewport.resetViewport(),
    },
    {
      type: "item",
      id: "reset-floating-layout",
      label: "重置悬浮窗布局",
      disabled: !editor.floatingPanels.hasCustomLayout.value,
      action: () => editor.floatingPanels.resetAllPanels(),
    },
  ];
}

/** 时间轴节点（步骤胶囊 / 过渡帧菱形）右键菜单。 */
export function buildTimelineNodeContextMenu(
  editor: EditorContext,
  keyframeId: string,
): ContextMenuEntry[] {
  const { sortedKeyframes, steps, structureBusy, playback } = editor;
  const index = sortedKeyframes.value.findIndex((item) => item.id === keyframeId);
  if (index < 0) return [];
  const kf = sortedKeyframes.value[index]!;
  const isFirst = index === 0;
  const stepIndex = steps.value.findIndex((item) => item.atMs === kf.atMs);
  const step = stepIndex >= 0 ? steps.value[stepIndex] : null;
  const label = step
    ? `步骤 ${stepIndex + 1}「${step.title}」· ${formatSec(kf.atMs)} s`
    : `过渡帧 ${index + 1} · ${formatSec(kf.atMs)} s`;

  return [
    { type: "header", label },
    {
      type: "item",
      id: "toggle-step",
      label: step ? "取消步骤标记（转为过渡帧）" : "设为步骤",
      disabled: structureBusy.value,
      action: () => editor.toggleKeyframeStep(keyframeId),
    },
    {
      type: "item",
      id: "insert-frame-after",
      label: "在此帧后插入过渡帧",
      disabled: structureBusy.value,
      action: () => editor.insertKeyframeAfter(keyframeId, { withStep: false }),
    },
    {
      type: "item",
      id: "insert-step-after",
      label: "在此帧后新建步骤",
      disabled: structureBusy.value,
      action: () => editor.insertKeyframeAfter(keyframeId, { withStep: true }),
    },
    { type: "separator" },
    {
      type: "item",
      id: "play-segment",
      label: "循环播放本段",
      shortcut: "Shift+Space",
      disabled: sortedKeyframes.value.length < 2,
      action: () => {
        editor.selectKeyframe(keyframeId);
        playback.playSegment();
      },
    },
    { type: "separator" },
    {
      type: "item",
      id: "delete-frame",
      label: step ? "删除该帧及绑定步骤" : "删除该过渡帧",
      danger: true,
      disabled: structureBusy.value || isFirst || sortedKeyframes.value.length <= 1,
      action: () => editor.removeKeyframeById(keyframeId),
    },
  ];
}

/** 时间轴空白轨道右键菜单：手动插帧/建步骤不受自动吸附阈值限制。 */
export function buildTimelineTrackContextMenu(
  editor: EditorContext,
  atMs: number,
): ContextMenuEntry[] {
  const rounded = Math.max(0, Math.round(atMs));
  return [
    { type: "header", label: `时刻 ${formatSec(rounded)} s` },
    {
      type: "item",
      id: "manual-frame-here",
      label: "在此处插入过渡帧",
      shortcut: "K",
      disabled: editor.structureBusy.value,
      action: () => editor.insertKeyframeAt(rounded, { withStep: false }),
    },
    {
      type: "item",
      id: "manual-step-here",
      label: "在此处新建步骤",
      shortcut: "Shift+K",
      disabled: editor.structureBusy.value,
      action: () => editor.insertKeyframeAt(rounded, { withStep: true }),
    },
    { type: "separator" },
    {
      type: "item",
      id: "scrub-here",
      label: "定位到此处预览",
      action: () => editor.playback.scrubTo(rounded),
    },
    {
      type: "item",
      id: "play-here",
      label: "从此处开始播放",
      action: () => editor.playback.play(rounded),
    },
  ];
}

/** 路径编辑态右键菜单。 */
export function buildPathContextMenu(
  editor: EditorContext,
  waypointIndex: number,
): ContextMenuEntry[] {
  const { path } = editor;
  const hasVia = !!path.segment?.via.length;
  const entries: ContextMenuEntry[] = [];

  if (waypointIndex >= 0 && path.segment?.via[waypointIndex]) {
    entries.push(
      { type: "header", label: `途经点 ${waypointIndex + 1}` },
      {
        type: "item",
        id: "remove-waypoint",
        label: `删除途经点 ${waypointIndex + 1}`,
        shortcut: "Delete",
        danger: true,
        action: () => path.remove(waypointIndex),
      },
      { type: "separator" },
    );
  } else {
    entries.push({ type: "header", label: "移动路径" });
  }

  entries.push(
    {
      type: "item",
      id: "toggle-curve",
      label: path.curve === "smooth" ? "切换为折线（polyline）" : "切换为平滑曲线（smooth）",
      disabled: !hasVia,
      action: () => path.setCurve(path.curve === "smooth" ? "polyline" : "smooth"),
    },
    {
      type: "item",
      id: "clear-waypoints",
      label: "清空途经点",
      disabled: !hasVia,
      action: () => path.commit([]),
    },
    { type: "separator" },
    {
      type: "item",
      id: "finish-path",
      label: "完成路径编辑",
      shortcut: "P",
      action: () => path.finish(),
    },
  );

  return entries;
}

/** 左侧对象列表编组标题右键菜单。 */
export function buildGroupContextMenu(
  editor: EditorContext,
  groupName: string,
  onRename: () => void,
): ContextMenuEntry[] {
  const members = editor.objects.value.filter((item) => item.group === groupName);
  const liveFrame = editor.playback.displayFrame.value;
  const anyVisible = members.some((item) => liveFrame?.poses[item.id]?.visible ?? true);
  const allLocked = members.length > 0 && members.every((item) => !!item.locked);
  return [
    { type: "header", label: `编组「${groupName}」（${members.length} 项）` },
    {
      type: "item",
      id: "select-group",
      label: "选中整组",
      action: () => editor.selectGroup(groupName),
    },
    {
      type: "item",
      id: "rename-group",
      label: "重命名编组",
      disabled: editor.structureBusy.value,
      action: onRename,
    },
    {
      type: "item",
      id: "toggle-group-lock",
      label: allLocked ? "解锁整组" : "锁定整组",
      disabled: editor.structureBusy.value,
      action: () => {
        editor.toggleGroupLock(groupName);
      },
    },
    {
      type: "item",
      id: "toggle-group-visible",
      label: anyVisible ? "整组隐藏" : "整组显示",
      disabled: editor.structureBusy.value || allLocked,
      action: () => {
        editor.toggleGroupVisibility(groupName);
      },
    },
    { type: "separator" },
    {
      type: "item",
      id: "ungroup-all",
      label: "解散编组",
      danger: true,
      disabled: editor.structureBusy.value,
      action: () => {
        editor.ungroupByName(groupName);
      },
    },
  ];
}
