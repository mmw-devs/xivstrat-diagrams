import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useSceneRoom } from "./useSceneRoom";
import { useEditorSelection } from "./useEditorSelection";
import { useEditorActions } from "./useEditorActions";
import { useCanvasMode } from "./useCanvasMode";
import { useCanvasViewport } from "./useCanvasViewport";
import { useTimelinePlayback } from "./useTimelinePlayback";
import { useCanvasDrag } from "./useCanvasDrag";
import { usePathEditor } from "./usePathEditor";
import { round1 } from "./utils";

export function useEditor(id: string) {
  const room = useSceneRoom(id);
  const selection = useEditorSelection(room.scene, room.uiError);
  const canvasMode = useCanvasMode();
  const viewport = useCanvasViewport();
  const playback = useTimelinePlayback(room.scene, selection, canvasMode);
  const helpOpen = ref(false);
  const actions = useEditorActions(id, room, selection, playback);
  const drag = useCanvasDrag(room, selection, canvasMode, playback, actions.ensureEditableKeyframeForEdit);
  const path = usePathEditor(room, selection, canvasMode);
  let spacePressed = false;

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

    if (typeof document !== "undefined" && document.querySelector("dialog[open]")) return;

    if (event.code === "Space" && !mod && !event.altKey && (event.target as HTMLElement | null)?.tagName !== "BUTTON") {
      event.preventDefault();
      if (event.repeat) return;
      if (event.shiftKey) {
        if (playback.playing.value) playback.pause();
        else playback.playSegment();
        return;
      }
      spacePressed = true;
      viewport.setSpaceHeld(true);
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
      if (modeKind === "idle" || modeKind === "preview") {
        if (event.key === "[") {
          event.preventDefault();
          playback.stepKeyframe(-1);
          return;
        }
        if (event.key === "]") {
          event.preventDefault();
          playback.stepKeyframe(1);
          return;
        }
        if (event.key === "Home") {
          event.preventDefault();
          playback.restart();
          return;
        }
      }
    }

    if (event.key === "Escape") {
      if (modeKind === "preview") {
        playback.pause();
        event.preventDefault();
      } else if (modeKind === "path-edit") {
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

    if (modeKind === "preview") return;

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
    if (event.code === "Space") {
      const shouldToggle = spacePressed && !viewport.pannedDuringSpace.value;
      spacePressed = false;
      viewport.setSpaceHeld(false);
      if (shouldToggle) {
        event.preventDefault();
        playback.togglePlay(!playback.playing.value && path.editing ? path.previewStart : undefined);
      }
    }
  }

  function onWindowBlur(): void {
    spacePressed = false;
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
    playback,
    helpOpen,
    previewing: canvasMode.previewing,
    path,
    round1,
  };
}

export type EditorContext = ReturnType<typeof useEditor>;
