import { onBeforeUnmount, ref, shallowRef, type Ref } from "vue";
import type { Point, Scene, SceneObject } from "@xivstrat/diagram-core";
import { snapPoint } from "../gridSnap";
import { createAssetPreviewObject } from "./useObjectActions";
import { clamp, round1 } from "./utils";

export interface AssetDragState {
  active: boolean;
  kind: string;
  label: string;
  clientX: number;
  clientY: number;
  overStage: boolean;
  arenaPoint: Point | null;
  snapped: boolean;
  previewObject: SceneObject | null;
}

const IDLE_STATE: AssetDragState = {
  active: false,
  kind: "",
  label: "",
  clientX: 0,
  clientY: 0,
  overStage: false,
  arenaPoint: null,
  snapped: false,
  previewObject: null,
};

const DRAG_THRESHOLD_PX = 4;

export interface AssetDragDeps {
  scene: Ref<Scene | null>;
  structureBusy: Ref<boolean>;
  shouldSnap: (event: MouseEvent) => boolean;
  addObjectAt: (kind: string, x?: number, y?: number) => Promise<boolean>;
  pausePlayback: () => void;
  closeContextMenu: () => void;
}

export function useAssetDrag(deps: AssetDragDeps) {
  const state = shallowRef<AssetDragState>(IDLE_STATE);
  const justDragged = ref(false);
  let cleanupListeners: (() => void) | null = null;
  let clearJustDraggedTimer = 0;

  function locateStagePoint(
    clientX: number,
    clientY: number,
    event: MouseEvent,
  ): { overStage: boolean; arenaPoint: Point | null; snapped: boolean } {
    const current = deps.scene.value;
    if (!current || typeof document === "undefined") {
      return { overStage: false, arenaPoint: null, snapped: false };
    }
    const stage = document.querySelector<HTMLElement>(".editor-stage");
    if (!stage) return { overStage: false, arenaPoint: null, snapped: false };
    const rect = stage.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) {
      return { overStage: false, arenaPoint: null, snapped: false };
    }
    const overStage =
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom;
    if (!overStage) return { overStage: false, arenaPoint: null, snapped: false };
    const rawX = clamp(((clientX - rect.left) / rect.width) * current.arena.width, 0, current.arena.width);
    const rawY = clamp(((clientY - rect.top) / rect.height) * current.arena.height, 0, current.arena.height);
    const snapped = deps.shouldSnap(event);
    const [tx, ty] = snapped ? snapPoint([rawX, rawY], current.arena) : [rawX, rawY];
    return {
      overStage: true,
      arenaPoint: [round1(tx), round1(ty)],
      snapped,
    };
  }

  function resetState(): void {
    state.value = IDLE_STATE;
    if (typeof document !== "undefined") {
      document.body.style.userSelect = "";
    }
  }

  function cancelDrag(): void {
    if (cleanupListeners) {
      cleanupListeners();
      cleanupListeners = null;
    }
    resetState();
  }

  function markJustDragged(): void {
    justDragged.value = true;
    window.clearTimeout(clearJustDraggedTimer);
    clearJustDraggedTimer = window.setTimeout(() => {
      justDragged.value = false;
    }, 100);
  }

  function wasJustDragging(): boolean {
    if (!justDragged.value) return false;
    justDragged.value = false;
    window.clearTimeout(clearJustDraggedTimer);
    return true;
  }

  function startAssetDrag(
    kind: string,
    label: string,
    event: PointerEvent,
    options: { onAdded?: () => void } = {},
  ): void {
    if (deps.structureBusy.value) return;
    if (event.button !== 0 || !event.isPrimary || event.pointerType === "touch") return;
    cancelDrag();

    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    let dragging = false;
    let previewObject: SceneObject | null = null;

    const onMove = (moveEvent: PointerEvent): void => {
      if (moveEvent.pointerId !== pointerId) return;
      if (!dragging) {
        if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < DRAG_THRESHOLD_PX) {
          return;
        }
        dragging = true;
        previewObject = createAssetPreviewObject(kind);
        deps.closeContextMenu();
        if (typeof document !== "undefined") {
          document.body.style.userSelect = "none";
        }
      }
      moveEvent.preventDefault();
      const located = locateStagePoint(moveEvent.clientX, moveEvent.clientY, moveEvent);
      state.value = {
        active: true,
        kind,
        label,
        clientX: moveEvent.clientX,
        clientY: moveEvent.clientY,
        overStage: located.overStage,
        arenaPoint: located.arenaPoint,
        snapped: located.snapped,
        previewObject,
      };
    };

    const finish = (upEvent: PointerEvent): void => {
      if (upEvent.pointerId !== pointerId) return;
      const shouldDrop =
        upEvent.type === "pointerup" &&
        dragging &&
        state.value.overStage &&
        state.value.arenaPoint !== null;
      const dropPoint = state.value.arenaPoint;
      const wasDragging = dragging;
      if (cleanupListeners) {
        cleanupListeners();
        cleanupListeners = null;
      }
      resetState();
      if (wasDragging) markJustDragged();
      if (shouldDrop && dropPoint) {
        deps.pausePlayback();
        void deps.addObjectAt(kind, dropPoint[0], dropPoint[1]).then((ok) => {
          if (ok) options.onAdded?.();
        });
      }
    };

    cleanupListeners = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  }

  onBeforeUnmount(() => {
    cancelDrag();
    window.clearTimeout(clearJustDraggedTimer);
  });

  return {
    state,
    startAssetDrag,
    cancelDrag,
    wasJustDragging,
  };
}

export type AssetDragController = ReturnType<typeof useAssetDrag>;
