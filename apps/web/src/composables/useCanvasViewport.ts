import { computed, ref } from "vue";
import { clamp } from "./utils";

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 3;
export const ZOOM_STEP = 0.25;
const MAX_BASE_PAN = 120;

function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

/**
 * 画布视口缩放与平移状态。仅影响本地浏览器视图，不写入协作文档或场景 JSON。
 */
export function useCanvasViewport() {
  const zoom = ref(1);
  const panX = ref(0);
  const panY = ref(0);
  const spaceHeld = ref(false);
  const pannedDuringSpace = ref(false);
  const panning = ref(false);

  const zoomPercent = computed(() => Math.round(zoom.value * 100));
  const isDefault = computed(() => zoom.value === 1 && panX.value === 0 && panY.value === 0);

  function clampPan(nextZoom: number): void {
    // 放大时允许更大范围拖拽，缩小或默认时仍保留小幅边距防彻底丢失画布。
    const limit = Math.max(MAX_BASE_PAN, Math.round(480 * Math.max(0, nextZoom - 0.5)));
    panX.value = round2(clamp(panX.value, -limit, limit));
    panY.value = round2(clamp(panY.value, -limit, limit));
  }

  function setZoom(next: number): void {
    if (!Number.isFinite(next)) return;
    zoom.value = round2(clamp(next, MIN_ZOOM, MAX_ZOOM));
    clampPan(zoom.value);
  }

  function zoomIn(): void {
    setZoom(zoom.value + ZOOM_STEP);
  }

  function zoomOut(): void {
    setZoom(zoom.value - ZOOM_STEP);
  }

  /**
   * 围绕指针相对于舞台中心的偏移缩放，调整平移量使光标下的内容尽量保持不动。
   */
  function zoomAt(nextZoom: number, offsetFromCenterX = 0, offsetFromCenterY = 0): void {
    if (!Number.isFinite(nextZoom)) return;
    const prev = zoom.value;
    const clamped = round2(clamp(nextZoom, MIN_ZOOM, MAX_ZOOM));
    if (clamped === prev) return;
    const ratio = clamped / prev;
    panX.value = offsetFromCenterX - (offsetFromCenterX - panX.value) * ratio;
    panY.value = offsetFromCenterY - (offsetFromCenterY - panY.value) * ratio;
    zoom.value = clamped;
    clampPan(clamped);
  }

  function panBy(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    if (spaceHeld.value && (dx !== 0 || dy !== 0)) {
      pannedDuringSpace.value = true;
    }
    panX.value += dx;
    panY.value += dy;
    clampPan(zoom.value);
  }

  function resetViewport(): void {
    zoom.value = 1;
    panX.value = 0;
    panY.value = 0;
  }

  function setSpaceHeld(held: boolean): void {
    spaceHeld.value = held;
    if (held) pannedDuringSpace.value = false;
  }

  function markSpacePanned(): void {
    pannedDuringSpace.value = true;
  }

  return {
    zoom,
    zoomPercent,
    panX,
    panY,
    spaceHeld,
    pannedDuringSpace,
    panning,
    isDefault,
    setZoom,
    zoomIn,
    zoomOut,
    zoomAt,
    panBy,
    resetViewport,
    setSpaceHeld,
    markSpacePanned,
  };
}

export type CanvasViewportState = ReturnType<typeof useCanvasViewport>;
