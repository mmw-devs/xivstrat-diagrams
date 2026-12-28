import { computed, reactive, ref, watch, type Ref } from "vue";
import { resolveKeyframePoses, type Point } from "@xivstrat/diagram-core";
import { setObjectState, setTransition } from "@xivstrat/diagram-editor";
import { MAX_WAYPOINTS, movementTransition } from "../pathGeometry";
import type { EditorSelection } from "./useEditorSelection";
import type { SceneRoom } from "./useSceneRoom";
import { clamp, round1 } from "./utils";

export function usePathEditor(room: SceneRoom, selection: EditorSelection, previewing: Ref<boolean>) {
  const editing = ref(false);
  const tool = ref<"points" | "draw">("points");
  const selected = ref(-1);
  const { scene, uiError } = room;
  const { selectedObjectId, selectedKeyframeId, sortedKeyframes, activeTransition } = selection;

  const unavailable = computed(() => {
    if (!selectedObjectId.value) return "请先选择一个对象";
    if (sortedKeyframes.value.length < 2) return "请先在时间轴添加关键帧";
    if (previewing.value) return "请先返回编辑";
    if (room.issues.value.length) return "请先处理草稿校验问题";
    if (room.structureBusy.value || (!room.localMode && !room.synced.value)) return "正在同步场景";
    return "";
  });

  const segment = computed(() => {
    const current = scene.value;
    const id = selectedObjectId.value;
    if (!current || !id) return null;
    const index = current.keyframes.findIndex((frame) => frame.id === selectedKeyframeId.value);
    if (index < 1) return null;
    // 相邻的 cut 可能使边界时刻显示下一帧，控制点需要取帧本身的继承坐标。
    const poses = resolveKeyframePoses(current);
    const start = poses[index - 1][id];
    const end = poses[index][id];
    if (!start || !end) return null;
    const previous = current.keyframes[index - 1];
    const target = current.keyframes[index];
    return {
      id, index, frameId: target.id, previousId: previous.id,
      fromMs: previous.atMs, toMs: target.atMs,
      start: [start.x, start.y] as Point,
      end: [end.x, end.y] as Point,
      visible: start.visible,
      via: activeTransition.value?.via ?? [],
    };
  });

  const previewStart = computed(() => {
    const mode = activeTransition.value?.mode;
    return editing.value || mode === "via" || mode === "linear" ? segment.value?.fromMs : undefined;
  });

  // 只比较当前操作依赖的字段，其他对象并发变化不打断手势。
  const signature = computed(() => JSON.stringify([
    segment.value, activeTransition.value, scene.value?.arena.width, scene.value?.arena.height,
  ]));

  function finish() {
    editing.value = false;
    selected.value = -1;
    tool.value = "points";
  }

  watch([selectedObjectId, selectedKeyframeId], finish, { flush: "sync" });
  watch(signature, () => { selected.value = -1; }, { flush: "sync" });
  watch(segment, (value) => { if (!value) finish(); });

  function begin() {
    if (unavailable.value) return;
    if (selection.isFirstKeyframe.value) selection.selectKeyframe(sortedKeyframes.value[1].id);
    if (!segment.value) return;
    tool.value = "points";
    selected.value = -1;
    editing.value = true;
    uiError.value = "";
  }

  function commit(points: readonly Point[], destination?: Point, expected = signature.value): boolean {
    const route = segment.value;
    const arena = scene.value?.arena;
    const doc = room.room.value?.doc;
    if (!editing.value || unavailable.value || !route || !arena || !doc) return false;
    if (expected !== signature.value) {
      uiError.value = "这段路径已发生变化，请在最新路径上重试。";
      return false;
    }
    const valid = ([x, y]: Point) => Number.isFinite(x) && Number.isFinite(y)
      && x >= 0 && x <= arena.width && y >= 0 && y <= arena.height;
    if (points.length > MAX_WAYPOINTS || !points.every(valid) || (destination && !valid(destination))) {
      uiError.value = `最多可设置 ${MAX_WAYPOINTS} 个途经点，坐标须在场地范围内。`;
      return false;
    }

    // 过渡是整条替换。保留导入的时间窗口，既不保留空 via，也不写入 Vue 代理。
    const previous = activeTransition.value;
    const transition = movementTransition(points, previous);
    const moved = destination && (destination[0] !== route.end[0] || destination[1] !== route.end[1]);
    const changed = previous?.mode !== transition.mode || points.length !== route.via.length ||
      points.some(([x, y], i) => x !== route.via[i][0] || y !== route.via[i][1]);
    if (!changed && !moved) return false;

    room.stopCapturing();
    doc.transact(() => {
      if (!selection.activeExplicitState.value || moved) {
        const patch = moved ? { x: destination[0], y: destination[1] } : {};
        setObjectState(doc, route.frameId, route.id, patch);
      }
      if (changed) setTransition(doc, route.frameId, route.id, transition);
    }, room.origin.value);
    room.stopCapturing();
    uiError.value = "";
    return true;
  }

  function remove(index = selected.value) {
    const points = segment.value?.via;
    if (!points?.[index]) return;
    if (commit(points.filter((_, i) => i !== index))) selected.value = -1;
  }

  function nudge(dx: number, dy: number) {
    const i = selected.value;
    const arena = scene.value?.arena;
    const points = segment.value?.via;
    if (!points?.[i] || !arena) return;
    const [x, y] = points[i];
    const next = points.slice();
    next[i] = [clamp(round1(x + dx), 0, arena.width), clamp(round1(y + dy), 0, arena.height)];
    if (commit(next)) selected.value = i;
  }

  return reactive({ editing, tool, selected, segment, signature, previewStart, unavailable, begin, finish, commit, remove, nudge });
}
