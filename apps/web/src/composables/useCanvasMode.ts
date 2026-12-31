import { computed, shallowRef } from "vue";

export type PathTool = "points" | "draw";

export interface PathEditState {
  kind: "path-edit";
  tool: PathTool;
  selectedWaypoint: number;
}

export type CanvasMode =
  | { kind: "idle" }
  | { kind: "dragging-objects"; pointerId: number; anchorId: string }
  | { kind: "marquee"; pointerId: number }
  | { kind: "transforming"; pointerId: number; objectId: string }
  | PathEditState
  | { kind: "preview"; returnTo: "idle" | PathEditState };

/**
 * 显式画布交互状态机：收拢拖动、框选、路径编辑与试播的互斥关系，
 * 避免多个布尔标志互相覆盖或残留过期手势。
 */
export function useCanvasMode() {
  const mode = shallowRef<CanvasMode>({ kind: "idle" });

  const isIdle = computed(() => mode.value.kind === "idle");
  const isDraggingObjects = computed(() => mode.value.kind === "dragging-objects");
  const isMarquee = computed(() => mode.value.kind === "marquee");
  const isTransforming = computed(() => mode.value.kind === "transforming");
  const isDragging = computed(
    () => mode.value.kind === "dragging-objects" || mode.value.kind === "marquee",
  );
  const isPathEditing = computed(() => mode.value.kind === "path-edit");
  const isPreviewing = computed(() => mode.value.kind === "preview");
  const hasActivePathSession = computed(() => {
    const current = mode.value;
    return current.kind === "path-edit" || (current.kind === "preview" && current.returnTo !== "idle");
  });

  const activePathState = computed<PathEditState | null>(() => {
    const current = mode.value;
    if (current.kind === "path-edit") return current;
    if (current.kind === "preview" && current.returnTo !== "idle") return current.returnTo;
    return null;
  });

  function startObjectDrag(pointerId: number, anchorId: string): boolean {
    if (mode.value.kind !== "idle") return false;
    mode.value = { kind: "dragging-objects", pointerId, anchorId };
    return true;
  }

  function startMarquee(pointerId: number): boolean {
    if (mode.value.kind !== "idle") return false;
    mode.value = { kind: "marquee", pointerId };
    return true;
  }

  function startTransform(pointerId: number, objectId: string): boolean {
    if (mode.value.kind !== "idle") return false;
    mode.value = { kind: "transforming", pointerId, objectId };
    return true;
  }

  function finishGesture(): void {
    const kind = mode.value.kind;
    if (kind === "dragging-objects" || kind === "marquee" || kind === "transforming") {
      mode.value = { kind: "idle" };
    }
  }

  function enterPathEdit(tool: PathTool = "points"): boolean {
    if (mode.value.kind === "preview") return false;
    mode.value = { kind: "path-edit", tool, selectedWaypoint: -1 };
    return true;
  }

  function setPathTool(tool: PathTool): void {
    const current = mode.value;
    if (current.kind !== "path-edit") return;
    const selectedWaypoint = tool === "draw" ? -1 : current.selectedWaypoint;
    if (current.tool === tool && current.selectedWaypoint === selectedWaypoint) return;
    mode.value = { kind: "path-edit", tool, selectedWaypoint };
  }

  function setSelectedWaypoint(index: number): void {
    const current = mode.value;
    if (current.kind !== "path-edit") return;
    if (current.selectedWaypoint === index) return;
    mode.value = { kind: "path-edit", tool: current.tool, selectedWaypoint: index };
  }

  function exitPathEdit(): void {
    const current = mode.value;
    if (current.kind === "path-edit") {
      mode.value = { kind: "idle" };
    } else if (current.kind === "preview" && current.returnTo !== "idle") {
      mode.value = { kind: "preview", returnTo: "idle" };
    }
  }

  function enterPreview(): void {
    const current = mode.value;
    if (current.kind === "preview") return;
    mode.value = {
      kind: "preview",
      returnTo: current.kind === "path-edit" ? current : "idle",
    };
  }

  function exitPreview(): void {
    const current = mode.value;
    if (current.kind !== "preview") return;
    mode.value = current.returnTo === "idle" ? { kind: "idle" } : current.returnTo;
  }

  function resetToIdle(): void {
    if (mode.value.kind !== "idle") {
      mode.value = { kind: "idle" };
    }
  }

  const previewing = computed<boolean>({
    get: () => isPreviewing.value,
    set: (next) => {
      if (next) enterPreview();
      else exitPreview();
    },
  });

  return {
    mode,
    isIdle,
    isDragging,
    isDraggingObjects,
    isMarquee,
    isTransforming,
    isPathEditing,
    isPreviewing,
    hasActivePathSession,
    activePathState,
    previewing,
    startObjectDrag,
    startMarquee,
    startTransform,
    finishGesture,
    enterPathEdit,
    setPathTool,
    setSelectedWaypoint,
    exitPathEdit,
    enterPreview,
    exitPreview,
    resetToIdle,
  };
}

export type CanvasModeState = ReturnType<typeof useCanvasMode>;
