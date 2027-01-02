import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { createEditorSession } from "../platform/session";
import type { SceneRoom } from "./useSceneRoom";
import { useEditorSelection } from "./useEditorSelection";
import { useEditorActions } from "./useEditorActions";
import { useCanvasMode } from "./useCanvasMode";
import { useCanvasViewport } from "./useCanvasViewport";
import { useTimelinePlayback } from "./useTimelinePlayback";
import { useCanvasDrag } from "./useCanvasDrag";
import { usePathEditor } from "./usePathEditor";
import { useContextMenu } from "./useContextMenu";
import { useFloatingPanels } from "./useFloatingPanels";
import { useAssetDrag } from "./useAssetDrag";
import { getCursorTrailsEnabled, setCursorTrailsEnabled } from "../storage";
import { round1 } from "./utils";

export interface UseEditorOptions {
  sessionFactory?: (id: string) => SceneRoom;
}

export function useEditor(id: string, options: UseEditorOptions = {}) {
  const room = (options.sessionFactory ?? createEditorSession)(id);
  const selection = useEditorSelection(room.scene, room.uiError);
  const canvasMode = useCanvasMode();
  const viewport = useCanvasViewport();
  const playback = useTimelinePlayback(room.scene, selection, canvasMode);
  const contextMenu = useContextMenu();
  const floatingPanels = useFloatingPanels();
  const inspectorDismissed = ref(false);
  const helpOpen = ref(false);
  const cursorTrailsEnabled = ref(getCursorTrailsEnabled());

  function setCursorTrails(enabled: boolean): void {
    cursorTrailsEnabled.value = enabled;
    setCursorTrailsEnabled(enabled);
  }

  function toggleCursorTrails(): void {
    setCursorTrails(!cursorTrailsEnabled.value);
  }
  const actions = useEditorActions(id, room, selection, playback);
  const drag = useCanvasDrag(room, selection, canvasMode, playback, actions.ensureEditableKeyframeForEdit, () => {
    inspectorDismissed.value = false;
  });
  const path = usePathEditor(room, selection, canvasMode);
  const assetDrag = useAssetDrag({
    scene: room.scene,
    structureBusy: room.structureBusy,
    shouldSnap: drag.shouldSnap,
    addObjectAt: actions.addObjectAt,
    pausePlayback: () => {
      if (playback.playing.value) playback.pause();
    },
    closeContextMenu: contextMenu.closeMenu,
  });
  let spacePressed = false;

  function openObjectInspector(): void {
    inspectorDismissed.value = false;
  }

  watch(
    () => selection.selectedObjectId.value,
    () => {
      inspectorDismissed.value = false;
    },
  );

  // 在线协作只广播当前所在关键帧和选中的对象，不广播播放进度。
  if (!room.isLite) {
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
  }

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

    if (event.key === "Enter" && !mod && !event.altKey && actions.pendingDelete.value) {
      event.preventDefault();
      void actions.confirmDelete();
      return;
    }

    if (event.key === "Escape") {
      if (assetDrag.state.value.active) {
        assetDrag.cancelDrag();
        event.preventDefault();
      } else if (contextMenu.state.value.open) {
        contextMenu.closeMenu();
        event.preventDefault();
      } else if (modeKind === "preview") {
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

    if (!event.altKey && (event.key === "+" || event.key === "=")) {
      viewport.zoomIn();
      event.preventDefault();
      return;
    }
    if (!event.altKey && (event.key === "-" || event.key === "_")) {
      viewport.zoomOut();
      event.preventDefault();
      return;
    }
    if (!event.altKey && event.key === "0") {
      viewport.resetViewport();
      event.preventDefault();
      return;
    }

    if (!mod && !event.altKey && (modeKind === "idle" || modeKind === "preview")) {
      if ((event.key === "," && !event.shiftKey) || event.key === "PageUp") {
        event.preventDefault();
        playback.stepKeyframe(-1);
        return;
      }
      if ((event.key === "." && !event.shiftKey) || event.key === "PageDown") {
        event.preventDefault();
        playback.stepKeyframe(1);
        return;
      }
      if (event.key === "Home") {
        event.preventDefault();
        playback.restart();
        return;
      }
      if (event.key === "End") {
        event.preventDefault();
        playback.jumpToEnd();
        return;
      }
    }

    if (modeKind === "preview") return;

    if (mod && !event.altKey && key === "z") {
      event.preventDefault();
      if (event.shiftKey) room.doRedo();
      else room.doUndo();
      return;
    }
    if (mod && !event.altKey && !event.shiftKey && key === "y") {
      event.preventDefault();
      room.doRedo();
      return;
    }

    if (!room.scene.value) return;

    if (modeKind === "dragging-objects" || modeKind === "marquee" || modeKind === "transforming") return;

    if (modeKind === "path-edit") {
      if (mod || event.altKey) return;
      if (key === "p" && !event.shiftKey) {
        event.preventDefault();
        path.finish();
        return;
      }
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

    if (mod && !event.altKey) {
      if (room.isLite) {
        if (key === "s") {
          event.preventDefault();
          void room.saveCurrentScene({ saveAs: event.shiftKey });
          return;
        }
        if (!event.shiftKey && key === "o") {
          event.preventDefault();
          room.requestLiteUi("open");
          return;
        }
        if (!event.shiftKey && key === "n") {
          event.preventDefault();
          room.requestLiteUi("new");
          return;
        }
        if (!event.shiftKey && key === "e") {
          event.preventDefault();
          room.requestLiteUi("export");
          return;
        }
      }
      if (!event.shiftKey && key === "a") {
        event.preventDefault();
        actions.selectAllVisibleObjects();
        return;
      }
      if (!event.shiftKey && key === "c") {
        const selectedText = globalThis.window?.getSelection?.()?.toString() ?? "";
        if (!selectedText && selection.selectedObjectIds.value.length > 0) {
          event.preventDefault();
          actions.copySelectedPoses();
        }
        return;
      }
      if (!event.shiftKey && key === "v") {
        if (actions.hasPoseClipboard.value) {
          event.preventDefault();
          actions.pastePoses();
        }
        return;
      }
      if (!event.shiftKey && key === "d") {
        event.preventDefault();
        void actions.duplicateSelectedObjects();
        return;
      }
      if (event.shiftKey && key === "h") {
        event.preventDefault();
        actions.toggleSelectedVisibility();
        return;
      }
      if (event.shiftKey && key === "l") {
        event.preventDefault();
        actions.toggleSelectedLock();
        return;
      }
      if (key === "g") {
        event.preventDefault();
        if (event.shiftKey) actions.ungroupSelectedObjects();
        else if (selection.selectedObjectIds.value.length >= 2) actions.groupSelectedObjects();
        return;
      }
      if (event.code === "BracketRight" || event.key === "]" || event.key === "}") {
        event.preventDefault();
        actions.adjustSelectedLayer(event.shiftKey ? "front" : "forward");
        return;
      }
      if (event.code === "BracketLeft" || event.key === "[" || event.key === "{") {
        event.preventDefault();
        actions.adjustSelectedLayer(event.shiftKey ? "back" : "backward");
        return;
      }
      return;
    }

    if (mod || event.altKey) return;

    if (key === "p" && !event.shiftKey) {
      if (selection.selectedObject.value && !playback.isBetweenKeyframes.value && !path.unavailable) {
        event.preventDefault();
        path.begin();
      }
      return;
    }
    if (key === "g") {
      event.preventDefault();
      if (event.shiftKey) drag.toggleSnap();
      else drag.toggleGrid();
      return;
    }
    if (key === "k") {
      if (playback.isBetweenKeyframes.value) {
        event.preventDefault();
        void actions.insertKeyframeAt(playback.playheadMs.value, { withStep: event.shiftKey });
      }
      return;
    }

    if (event.key === "Delete" || event.key === "Backspace") {
      if (selection.selectedObject.value && !selection.selectedObject.value.locked && !actions.pendingDelete.value) {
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
    contextMenu,
    floatingPanels,
    assetDrag,
    inspectorDismissed,
    openObjectInspector,
    helpOpen,
    cursorTrailsEnabled,
    setCursorTrails,
    toggleCursorTrails,
    previewing: canvasMode.previewing,
    path,
    round1,
  };
}

export type EditorContext = ReturnType<typeof useEditor>;
