import { computed, onBeforeUnmount, ref } from "vue";
import type { SceneState } from "@xivstrat/diagram-core";
import { setObjectState } from "@xivstrat/diagram-editor";
import type { SceneRoom } from "./useSceneRoom";
import type { EditorSelection } from "./useEditorSelection";
import type { CanvasModeState } from "./useCanvasMode";
import type { TimelinePlaybackState } from "./useTimelinePlayback";
import type { KeyframeActions } from "./useKeyframeActions";
import { clamp, round1 } from "./utils";
import { moveOffset, type DragItem } from "../gridSnap";

interface MarqueeRect {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

type DragMode = "move" | "marquee" | null;

export function useCanvasDrag(
  room: SceneRoom,
  selection: EditorSelection,
  canvasMode: CanvasModeState,
  playback: TimelinePlaybackState,
  ensureEditableKeyframeForEdit: KeyframeActions["ensureEditableKeyframeForEdit"],
  onObjectClick?: (objectId: string) => void,
) {
  const dragging = canvasMode.isDragging;
  const grid = ref(true);
  const snapEnabled = ref(false);
  const shouldSnap = (event: MouseEvent) => snapEnabled.value && !event.altKey;
  function toggleSnap(): void {
    snapEnabled.value = !snapEnabled.value;
    if (snapEnabled.value) grid.value = true;
  }
  function toggleGrid(): void {
    grid.value = !grid.value;
    if (!grid.value) snapEnabled.value = false;
  }
  const marqueeRect = ref<MarqueeRect | null>(null);
  const previewOffset = ref<{ x: number; y: number } | null>(null);

  let mode: DragMode = null;
  let activePointer = -1;
  let pointerDown = { x: 0, y: 0 };
  let moved = false;
  let additive = false;
  let altNarrow = false;
  let hitId = "";
  let moveStart: { x: number; y: number } = { x: 0, y: 0 };
  let moveDelta = { x: 0, y: 0 };
  let moveItems: DragItem[] = [];
  let marqueeStart: { x: number; y: number } = { x: 0, y: 0 };
  let marqueeCurrent: { x: number; y: number } = { x: 0, y: 0 };
  let cursorSent: { x: number; y: number } | null = null;
  let cursorPending: { x: number; y: number } | null = null;
  let cursorTimer = 0;
  let cursorSentAt = 0;

  /** 光标坐标按场地坐标广播，约 25 帧/秒；停止移动时补发最后一帧。 */
  function broadcastCursor(point: { x: number; y: number }): void {
    cursorPending = point;
    const flush = (): void => {
      const next = cursorPending;
      cursorPending = null;
      if (!next) return;
      if (cursorSent && cursorSent.x === next.x && cursorSent.y === next.y) return;
      cursorSent = next;
      room.updatePresence({ cursor: next });
    };
    const wait = 40 - (performance.now() - cursorSentAt);
    if (wait <= 0) {
      window.clearTimeout(cursorTimer);
      cursorTimer = 0;
      cursorSentAt = performance.now();
      flush();
    } else if (!cursorTimer) {
      cursorTimer = window.setTimeout(() => {
        cursorTimer = 0;
        cursorSentAt = performance.now();
        flush();
      }, wait);
    }
  }

  function onCanvasPointerLeave(): void {
    window.clearTimeout(cursorTimer);
    cursorTimer = 0;
    cursorPending = null;
    if (cursorSent) {
      cursorSent = null;
      room.updatePresence({ cursor: null });
    }
  }

  onBeforeUnmount(() => window.clearTimeout(cursorTimer));

  const canDrag = computed(
    () =>
      !!selection.selectedKeyframe.value &&
      (room.localMode || room.synced.value) &&
      !room.structureBusy.value &&
      !playback.playing.value,
  );

  function svgRect(): DOMRect | null {
    const svg = document.querySelector<SVGSVGElement>(".editor-stage svg");
    return svg ? svg.getBoundingClientRect() : null;
  }

  function stageRect(): DOMRect | null {
    const stage = document.querySelector<HTMLElement>(".editor-stage");
    return stage ? stage.getBoundingClientRect() : null;
  }

  function pointerToArena(event: PointerEvent): { x: number; y: number } | null {
    const current = room.scene.value;
    const rect = svgRect();
    if (!current || !rect || rect.width === 0 || rect.height === 0) return null;
    return {
      x: round1(clamp(((event.clientX - rect.left) / rect.width) * current.arena.width, 0, current.arena.width)),
      y: round1(clamp(((event.clientY - rect.top) / rect.height) * current.arena.height, 0, current.arena.height)),
    };
  }

  /** 允许超出场地边界的未截断坐标，仅做宽松安全夹紧供远端光标与尾迹使用。 */
  function pointerToArenaUnclamped(event: PointerEvent): { x: number; y: number } | null {
    const current = room.scene.value;
    const rect = svgRect() ?? stageRect();
    if (!current || !rect || rect.width === 0 || rect.height === 0) return null;
    const rawX = ((event.clientX - rect.left) / rect.width) * current.arena.width;
    const rawY = ((event.clientY - rect.top) / rect.height) * current.arena.height;
    return {
      x: round1(clamp(rawX, -current.arena.width * 3, current.arena.width * 4)),
      y: round1(clamp(rawY, -current.arena.height * 3, current.arena.height * 4)),
    };
  }

  function onWorkspacePointerMove(event: PointerEvent): void {
    if (room.localMode) return;
    const point = pointerToArenaUnclamped(event);
    if (point) broadcastCursor(point);
  }

  function findHitObjectId(event: PointerEvent): string {
    const target = event.target;
    if (!(target instanceof Element)) return "";
    const group = target.closest("[data-id]");
    const id = group?.getAttribute("data-id") ?? "";
    if (!id) return "";
    const found = selection.objects.value.find((object) => object.id === id);
    return found && !found.locked ? id : "";
  }

  function applyPreviewTransform(): void {
    const svg = document.querySelector<SVGSVGElement>(".editor-stage svg");
    if (!svg) return;
    const ids = new Set(moveItems.map((item) => item.id));
    const dx = round1(moveDelta.x);
    const dy = round1(moveDelta.y);
    svg.querySelectorAll<SVGGElement>("g[data-id]").forEach((group) => {
      const id = group.getAttribute("data-id") ?? "";
      if (ids.has(id)) group.style.transform = `translate(${dx}px, ${dy}px)`;
    });
  }

  function clearPreviewTransform(): void {
    const svg = document.querySelector<SVGSVGElement>(".editor-stage svg");
    if (!svg) return;
    svg.querySelectorAll<SVGGElement>("g[data-id]").forEach((group) => {
      if (group.style.transform) group.style.transform = "";
    });
  }

  function updateMarqueeRect(): void {
    const current = room.scene.value;
    if (!current || !(current.arena.width > 0 && current.arena.height > 0)) return;
    const minX = Math.min(marqueeStart.x, marqueeCurrent.x);
    const maxX = Math.max(marqueeStart.x, marqueeCurrent.x);
    const minY = Math.min(marqueeStart.y, marqueeCurrent.y);
    const maxY = Math.max(marqueeStart.y, marqueeCurrent.y);
    marqueeRect.value = {
      leftPct: (minX / current.arena.width) * 100,
      topPct: (minY / current.arena.height) * 100,
      widthPct: ((maxX - minX) / current.arena.width) * 100,
      heightPct: ((maxY - minY) / current.arena.height) * 100,
    };
  }

  function objectsInsideMarquee(): string[] {
    const minX = Math.min(marqueeStart.x, marqueeCurrent.x);
    const maxX = Math.max(marqueeStart.x, marqueeCurrent.x);
    const minY = Math.min(marqueeStart.y, marqueeCurrent.y);
    const maxY = Math.max(marqueeStart.y, marqueeCurrent.y);
    const frame = playback.displayFrame.value;
    if (!frame) return [];
    return selection.objects.value
      .filter((object) => {
        if (object.locked) return false;
        const pose = frame.poses[object.id];
        return !!pose && pose.visible && pose.x >= minX && pose.x <= maxX && pose.y >= minY && pose.y <= maxY;
      })
      .map((object) => object.id);
  }

  function commitMove(): void {
    const current = room.scene.value;
    const connection = room.room.value;
    const keyframe = selection.selectedKeyframe.value;
    if (!current || !connection || !keyframe) return;
    if (round1(moveDelta.x) === 0 && round1(moveDelta.y) === 0) return;
    const overrides: Record<string, Partial<SceneState>> = {};
    for (const item of moveItems) {
      overrides[item.id] = {
        x: round1(clamp(item.startX + moveDelta.x, 0, current.arena.width)),
        y: round1(clamp(item.startY + moveDelta.y, 0, current.arena.height)),
      };
    }
    if (playback.isBetweenKeyframes.value) {
      void ensureEditableKeyframeForEdit({ initialStateOverrides: overrides });
      return;
    }
    const doc = connection.doc;
    room.stopCapturing();
    doc.transact(
      () => {
        for (const [id, patch] of Object.entries(overrides)) {
          setObjectState(doc, keyframe.id, id, patch, { origin: room.origin.value });
        }
      },
      room.origin.value,
    );
    room.stopCapturing();
    room.uiError.value = "";
  }

  function onCanvasPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || mode || !event.isPrimary) return;
    if (playback.playing.value) {
      playback.pause();
    }
    if (!canDrag.value || !canvasMode.isIdle.value) return;
    const point = pointerToArena(event);
    if (!point) return;
    const stage = event.currentTarget as HTMLElement;
    stage.setPointerCapture(event.pointerId);
    activePointer = event.pointerId;
    pointerDown = { x: event.clientX, y: event.clientY };
    moved = false;
    additive = event.shiftKey || event.metaKey || event.ctrlKey;
    altNarrow = event.altKey && !additive;
    hitId = findHitObjectId(event);
    moveDelta = { x: 0, y: 0 };

    if (hitId) {
      const hitObj = selection.objects.value.find((object) => object.id === hitId);
      const groupName = hitObj?.group;
      const groupIds = groupName
        ? selection.objects.value.filter((object) => object.group === groupName).map((object) => object.id)
        : [];
      if (altNarrow) {
        selection.selectObject(hitId);
      } else if (additive) {
        if (groupIds.length > 1) {
          const allSelected = groupIds.every((id) => selection.selectedObjectIds.value.includes(id));
          if (allSelected) {
            selection.selectObjects(
              selection.selectedObjectIds.value.filter((id) => !groupIds.includes(id)),
            );
          } else {
            const ordered = [...groupIds.filter((id) => id !== hitId), hitId];
            selection.selectObjects(ordered, { additive: true });
          }
        } else {
          selection.selectObject(hitId, { additive: true });
        }
        if (!selection.selectedObjectIds.value.includes(hitId)) {
          mode = null;
          releaseCapture(stage, event.pointerId);
          return;
        }
      } else if (!selection.selectedObjectIds.value.includes(hitId)) {
        if (groupIds.length > 1) {
          const ordered = [...groupIds.filter((id) => id !== hitId), hitId];
          selection.selectObjects(ordered);
        } else {
          selection.selectObject(hitId);
        }
      }
      const frame = playback.displayFrame.value;
      moveItems = selection.selectedObjectIds.value
        .map((id) => {
          const obj = selection.objects.value.find((object) => object.id === id);
          if (!obj || obj.locked) return null;
          const pose = frame?.poses[id];
          return pose && pose.visible ? { id, startX: pose.x, startY: pose.y } : null;
        })
        .filter((item): item is DragItem => !!item);
      if (moveItems.length === 0 || !canvasMode.startObjectDrag(event.pointerId, hitId)) {
        mode = null;
        releaseCapture(stage, event.pointerId);
        return;
      }
      moveStart = point;
      mode = "move";
      event.preventDefault();
      return;
    }

    // 空白处：非加选时立即取消选择；拖动则进入框选。
    if (!additive) selection.clearSelection();
    marqueeStart = point;
    marqueeCurrent = point;
    marqueeRect.value = null;
    if (!canvasMode.startMarquee(event.pointerId)) {
      mode = null;
      releaseCapture(stage, event.pointerId);
      return;
    }
    mode = "marquee";
    event.preventDefault();
  }

  function onCanvasPointerMove(event: PointerEvent): void {
    const point = pointerToArena(event);
    if (!mode || event.pointerId !== activePointer) return;
    if (!moved) {
      if (Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) < 3) return;
      moved = true;
    }
    const current = room.scene.value;
    if (!point || !current) return;
    if (mode === "move") {
      const [dx, dy] = moveOffset(
        moveItems, hitId, [point.x - moveStart.x, point.y - moveStart.y], current.arena, shouldSnap(event),
      );
      moveDelta = { x: dx, y: dy };
      previewOffset.value = { x: round1(dx), y: round1(dy) };
      applyPreviewTransform();
    } else {
      marqueeCurrent = point;
      updateMarqueeRect();
    }
  }

  function releaseCapture(stage: HTMLElement, pointerId: number): void {
    if (stage.hasPointerCapture(pointerId)) stage.releasePointerCapture(pointerId);
  }

  function onCanvasPointerUp(event: PointerEvent): void {
    if (!mode || event.pointerId !== activePointer) return;
    const canceled = event.type !== "pointerup";
    // 松手前可能切换了 Alt 或移到了新的网格线。
    if (!canceled) onCanvasPointerMove(event);
    const currentMode = mode;
    const wasMoved = moved;
    mode = null;
    canvasMode.finishGesture();
    releaseCapture(event.currentTarget as HTMLElement, event.pointerId);

    if (currentMode === "move") {
      clearPreviewTransform();
      previewOffset.value = null;
      if (canceled) return;
      if (wasMoved) {
        commitMove();
      } else if (hitId) {
        if (altNarrow) {
          selection.selectObject(hitId);
        } else if (!additive && selection.selectedObjectIds.value.length > 1) {
          const hitObj = selection.objects.value.find((object) => object.id === hitId);
          const groupName = hitObj?.group;
          const groupIds = groupName
            ? selection.objects.value.filter((object) => object.group === groupName).map((object) => object.id)
            : [];
          const onlyThisGroupSelected =
            groupIds.length > 1 &&
            selection.selectedObjectIds.value.length === groupIds.length &&
            groupIds.every((id) => selection.selectedObjectIds.value.includes(id));
          if (onlyThisGroupSelected) {
            selection.selectObjects([...groupIds.filter((id) => id !== hitId), hitId]);
          } else if (groupIds.length > 1) {
            // 如果之前是多选跨组对象，单击某个已编组对象时收窄为该编组。
            selection.selectObjects([...groupIds.filter((id) => id !== hitId), hitId]);
          } else {
            // 在多选状态里单击某个未编组对象：收窄为只选中它。
            selection.selectObject(hitId);
          }
        }
        onObjectClick?.(hitId);
      }
      hitId = "";
      return;
    }

    const hadMarquee = !!marqueeRect.value;
    marqueeRect.value = null;
    if (!canceled && wasMoved && hadMarquee) {
      const ids = objectsInsideMarquee();
      if (additive) selection.selectObjects(ids, { additive: true });
      else selection.selectObjects(ids);
    }
  }

  function onCanvasDblClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const group = target.closest("[data-id]");
    const id = group?.getAttribute("data-id") ?? "";
    const found = id ? selection.objects.value.find((object) => object.id === id) : undefined;
    if (!found || found.locked) return;
    selection.selectObject(found.id);
    onObjectClick?.(found.id);
  }

  return {
    dragging,
    grid,
    snapEnabled,
    toggleGrid,
    toggleSnap,
    shouldSnap,
    marqueeRect,
    previewOffset,
    canDrag,
    onCanvasPointerDown,
    onCanvasPointerMove,
    onCanvasPointerUp,
    onCanvasPointerLeave,
    onWorkspacePointerMove,
    onCanvasDblClick,
  };
}

export type CanvasDrag = ReturnType<typeof useCanvasDrag>;
