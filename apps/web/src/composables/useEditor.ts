import { onBeforeUnmount, onMounted, watch } from "vue";
import { useSceneRoom } from "./useSceneRoom";
import { useEditorSelection } from "./useEditorSelection";
import { useEditorActions } from "./useEditorActions";
import { useCanvasMode } from "./useCanvasMode";
import { useCanvasDrag } from "./useCanvasDrag";
import { usePathEditor } from "./usePathEditor";
import { round1 } from "./utils";

export function useEditor(id: string) {
  const room = useSceneRoom(id);
  const selection = useEditorSelection(room.scene, room.uiError);
  const canvasMode = useCanvasMode();
  const actions = useEditorActions(id, room, selection);
  const drag = useCanvasDrag(room, selection, canvasMode);
  const path = usePathEditor(room, selection, canvasMode);

  // 在线协作只广播当前所在关键帧和选中的对象，不广播播放进度。
  watch(
    [room.room, selection.selectedKeyframeId, selection.selectedObjectIds],
    () => {
      room.updatePresence({
        keyframeId: selection.selectedKeyframeId.value,
        selectedObjectIds: [...selection.selectedObjectIds.value],
      });
    },
    { immediate: true },
  );

  function isTypingTarget(target: EventTarget | null): boolean {
    const element = target as HTMLElement | null;
    return (
      !!element &&
      (element.tagName === "INPUT" ||
        element.tagName === "TEXTAREA" ||
        element.tagName === "SELECT" ||
        element.isContentEditable)
    );
  }

  function onKeydown(event: KeyboardEvent): void {
    const modeKind = canvasMode.mode.value.kind;
    if (modeKind === "preview" || isTypingTarget(event.target) || document.querySelector("dialog[open]")) return;
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();

    if (event.key === "Escape") {
      if (modeKind === "path-edit") {
        path.finish();
        event.preventDefault();
      } else if (actions.pendingDelete.value) {
        actions.cancelDelete();
        event.preventDefault();
      } else if (actions.objectAddOpen.value) {
        actions.objectAddOpen.value = false;
        event.preventDefault();
      } else if (selection.selectedObjectIds.value.length > 0) {
        selection.clearSelection();
        event.preventDefault();
      }
      return;
    }

    if (mod && key === "z") {
      event.preventDefault();
      if (event.shiftKey) room.doRedo();
      else room.doUndo();
      return;
    }

    if (!room.scene.value) return;

    if (modeKind === "dragging-objects" || modeKind === "marquee") return;

    if (modeKind === "path-edit") {
      if (mod || event.altKey) return;
      const step = event.shiftKey ? 10 : 1;
      if (event.key === "Delete" || event.key === "Backspace") path.remove();
      else if (event.key === "ArrowLeft") path.nudge(-step, 0);
      else if (event.key === "ArrowRight") path.nudge(step, 0);
      else if (event.key === "ArrowUp") path.nudge(0, -step);
      else if (event.key === "ArrowDown") path.nudge(0, step);
      else return;
      event.preventDefault();
      return;
    }

    if (mod && key === "d") {
      event.preventDefault();
      void actions.duplicateSelectedObjects();
      return;
    }

    if (mod || event.altKey) return;

    if (event.key === "Delete" || event.key === "Backspace") {
      if (selection.selectedObject.value && !actions.pendingDelete.value) {
        event.preventDefault();
        actions.removeSelectedObject();
      }
      return;
    }

    const step = event.shiftKey ? 10 : 1;
    if (event.key === "ArrowUp") {
      event.preventDefault();
      actions.nudgeSelectedObjects(0, -step);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      actions.nudgeSelectedObjects(0, step);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      actions.nudgeSelectedObjects(-step, 0);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      actions.nudgeSelectedObjects(step, 0);
    }
  }

  onMounted(() => window.addEventListener("keydown", onKeydown));
  onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));

  return {
    ...room,
    ...selection,
    ...actions,
    ...drag,
    canvasMode,
    previewing: canvasMode.previewing,
    path,
    round1,
  };
}

export type EditorContext = ReturnType<typeof useEditor>;
