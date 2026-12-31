import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useSceneRoom } from "./useSceneRoom";
import { useEditorSelection } from "./useEditorSelection";
import { useEditorActions } from "./useEditorActions";
import { useCanvasMode } from "./useCanvasMode";
import { useCanvasViewport } from "./useCanvasViewport";
import { useCanvasDrag } from "./useCanvasDrag";
import { usePathEditor } from "./usePathEditor";
import { round1 } from "./utils";

export function useEditor(id: string) {
  const room = useSceneRoom(id);
  const selection = useEditorSelection(room.scene, room.uiError);
  const canvasMode = useCanvasMode();
  const viewport = useCanvasViewport();
  const helpOpen = ref(false);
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
    if (isTypingTarget(event.target)) return;
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();

    if (!mod && !event.altKey && event.key === "?") {
      event.preventDefault();
      helpOpen.value = !helpOpen.value;
      return;
    }

    if (modeKind === "preview" || document.querySelector("dialog[open]")) return;

    if (event.code === "Space" && !mod && !event.altKey && (event.target as HTMLElement | null)?.tagName !== "BUTTON") {
      viewport.setSpaceHeld(true);
      event.preventDefault();
      return;
    }

    if (!mod && !event.altKey) {
      if (event.key === "+" || event.key === "=") {
        viewport.zoomIn();
        event.preventDefault();
        return;
      }
      if (event.key === "-" || event.key === "_") {
        viewport.zoomOut();
        event.preventDefault();
        return;
      }
      if (event.key === "0") {
        viewport.resetViewport();
        event.preventDefault();
        return;
      }
    }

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

    if (modeKind === "dragging-objects" || modeKind === "marquee" || modeKind === "transforming") return;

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

  function onKeyup(event: KeyboardEvent): void {
    if (event.code === "Space") viewport.setSpaceHeld(false);
  }

  function onWindowBlur(): void {
    viewport.setSpaceHeld(false);
  }

  onMounted(() => {
    window.addEventListener("keydown", onKeydown);
    window.addEventListener("keyup", onKeyup);
    window.addEventListener("blur", onWindowBlur);
  });
  onBeforeUnmount(() => {
    window.removeEventListener("keydown", onKeydown);
    window.removeEventListener("keyup", onKeyup);
    window.removeEventListener("blur", onWindowBlur);
  });

  return {
    ...room,
    ...selection,
    ...actions,
    ...drag,
    canvasMode,
    viewport,
    helpOpen,
    previewing: canvasMode.previewing,
    path,
    round1,
  };
}

export type EditorContext = ReturnType<typeof useEditor>;
