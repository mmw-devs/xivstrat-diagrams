<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useEditorContext } from "../composables/editorContext";
import { objectDisplay } from "../composables/editorLabels";
import { computePopoverPosition } from "../popoverPosition";
import ObjectPropertiesPanel from "./ObjectPropertiesPanel.vue";
import UiIcon from "./UiIcon.vue";

const props = defineProps<{
  stageElement: HTMLElement | null;
  routing: boolean;
}>();

const editor = useEditorContext();
const {
  scene,
  selectedObject,
  selectedObjectId,
  selectedObjectIds,
  activePose,
  inspectorDismissed,
  playback,
  dragging,
  canvasMode,
  viewport,
  contextMenu,
  floatingPanels,
} = editor;

const popoverRef = ref<HTMLElement | null>(null);
const dragOffset = ref({ x: 0, y: 0 });
const isDragging = ref(false);
const popoverSize = ref({ width: 248, height: 280 });
const resizeTick = ref(0);
const frozenAnchor = ref<{ x: number; y: number } | null>(null);
let popoverObserver: ResizeObserver | null = null;
let measureRafId = 0;

const visible = computed(
  () =>
    !!selectedObject.value &&
    !inspectorDismissed.value &&
    !props.routing &&
    !dragging.value &&
    !canvasMode.isMarquee.value &&
    !canvasMode.isTransforming.value &&
    !viewport.panning.value,
);

const livePose = computed(
  () => (selectedObjectId.value ? playback.displayFrame.value?.poses[selectedObjectId.value] : null) ?? activePose.value,
);

function currentScreenAnchor(): { x: number; y: number } | null {
  const stage = props.stageElement;
  const current = scene.value;
  const pose = livePose.value;
  if (!stage || !current || !pose) return null;
  if (!(current.arena.width > 0 && current.arena.height > 0)) return null;
  const stageRect = stage.getBoundingClientRect();
  if (!(stageRect.width > 0 && stageRect.height > 0)) return null;
  const workspaceEl = stage.closest<HTMLElement>(".editor-workspace");
  const wsRect = workspaceEl?.getBoundingClientRect();
  const originLeft = wsRect?.left ?? 0;
  const originTop = wsRect?.top ?? 0;
  return {
    x: stageRect.left - originLeft + (pose.x / current.arena.width) * stageRect.width,
    y: stageRect.top - originTop + (pose.y / current.arena.height) * stageRect.height,
  };
}

watch(
  () => playback.playing.value,
  (playing) => {
    if (playing) {
      frozenAnchor.value = currentScreenAnchor();
    } else {
      frozenAnchor.value = null;
    }
  },
);

watch(selectedObjectId, () => {
  dragOffset.value = { x: 0, y: 0 };
  if (playback.playing.value) frozenAnchor.value = currentScreenAnchor();
  else frozenAnchor.value = null;
  void nextTick(() => {
    observePopover(popoverRef.value);
    scheduleMeasure();
  });
});

watch(
  [() => selectedObject.value?.group, () => editor.transitionMode.value, () => selectedObjectIds.value.length],
  () => {
    void nextTick(() => {
      observePopover(popoverRef.value);
      scheduleMeasure();
    });
  },
);

watch(visible, (next) => {
  if (next) {
    void nextTick(() => {
      observePopover(popoverRef.value);
      scheduleMeasure();
    });
  }
});

function measurePopover(): void {
  const el = popoverRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return;
  const head = el.querySelector<HTMLElement>(".popover-head");
  const body = el.querySelector<HTMLElement>(".popover-body");
  const headHeight = head ? head.getBoundingClientRect().height : 30;
  const nextW = Math.round(rect.width);
  const nextH = body ? Math.ceil(headHeight + body.scrollHeight + 2) : Math.round(rect.height);
  if (
    Math.abs(nextW - popoverSize.value.width) > 1 ||
    Math.abs(nextH - popoverSize.value.height) > 1
  ) {
    popoverSize.value = { width: nextW, height: nextH };
  }
}

function scheduleMeasure(): void {
  if (typeof requestAnimationFrame === "undefined") {
    measurePopover();
    return;
  }
  if (measureRafId) cancelAnimationFrame(measureRafId);
  measureRafId = requestAnimationFrame(() => {
    measureRafId = 0;
    measurePopover();
  });
}

const layout = computed(() => {
  // 订阅视口缩放、平移、浮窗位移/折叠、窗口尺寸与播放状态，保证锚点与避让边界始终准确。
  void viewport.zoom.value;
  void viewport.panX.value;
  void viewport.panY.value;
  void floatingPanels.offsets.value;
  void floatingPanels.collapsed.value;
  void resizeTick.value;
  const stage = props.stageElement;
  if (!visible.value || !stage) return null;
  const anchor = frozenAnchor.value ?? currentScreenAnchor();
  if (!anchor) return null;
  const workspaceEl = stage.closest<HTMLElement>(".editor-workspace");
  const wsRect = workspaceEl?.getBoundingClientRect();
  const bounds = {
    left: 0,
    top: 0,
    right: wsRect?.width ?? window.innerWidth,
    bottom: wsRect?.height ?? window.innerHeight,
  };
  let topSafe = 64;
  let bottomSafe = 18;
  if (workspaceEl && wsRect) {
    const toolbarPanel = workspaceEl.querySelector<HTMLElement>('[data-panel-id="toolbar"]');
    if (toolbarPanel) {
      const tRect = toolbarPanel.getBoundingClientRect();
      if (tRect.height > 0 && tRect.bottom - wsRect.top < wsRect.height * 0.45) {
        topSafe = Math.max(12, Math.round(tRect.bottom - wsRect.top + 10));
      }
    }
    let bottomObstacleTop = wsRect.bottom;
    const timelinePanel = workspaceEl.querySelector<HTMLElement>('[data-panel-id="timeline"]');
    if (timelinePanel) {
      const oRect = timelinePanel.getBoundingClientRect();
      if (oRect.height > 0 && oRect.top - wsRect.top > wsRect.height * 0.35) {
        bottomObstacleTop = Math.min(bottomObstacleTop, oRect.top);
      }
    }
    if (bottomObstacleTop < wsRect.bottom) {
      bottomSafe = Math.max(16, Math.round(wsRect.bottom - bottomObstacleTop + 10));
    }
    const objectsPanel = workspaceEl.querySelector<HTMLElement>('[data-panel-id="objects"]');
    if (objectsPanel) {
      const oRect = objectsPanel.getBoundingClientRect();
      const isRightDocked =
        oRect.width > 0 &&
        Math.abs(oRect.right - (wsRect.right - 12)) < 24 &&
        !objectsPanel.classList.contains("is-collapsed");
      if (isRightDocked) {
        bounds.right = Math.min(bounds.right, oRect.left - wsRect.left);
      }
    }
    const assetsPanel = workspaceEl.querySelector<HTMLElement>('[data-panel-id="assets"]');
    if (assetsPanel) {
      const aRect = assetsPanel.getBoundingClientRect();
      const isLeftDocked =
        aRect.width > 0 &&
        Math.abs(aRect.left - (wsRect.left + 12)) < 24 &&
        !assetsPanel.classList.contains("is-collapsed");
      if (isLeftDocked) {
        bounds.left = Math.max(bounds.left, aRect.right - wsRect.left);
      }
    }
  }
  const base = computePopoverPosition(anchor, popoverSize.value, bounds, {
    gap: 30,
    margin: 10,
    topSafe,
    bottomSafe,
    offsetY: -56,
  });
  return {
    left: base.left + dragOffset.value.x,
    top: base.top + dragOffset.value.y,
    placement: base.placement,
    maxHeight: Math.min(540, base.maxHeight),
  };
});

function onHeadPointerDown(event: PointerEvent): void {
  if (event.button !== 0 || !event.isPrimary) return;
  const target = event.target as Element | null;
  if (target?.closest("button")) return;
  contextMenu.closeMenu();
  const startX = event.clientX;
  const startY = event.clientY;
  const initial = { ...dragOffset.value };
  const pointerId = event.pointerId;
  isDragging.value = true;

  const onMove = (moveEvent: PointerEvent): void => {
    if (moveEvent.pointerId !== pointerId) return;
    dragOffset.value = {
      x: Math.round(initial.x + (moveEvent.clientX - startX)),
      y: Math.round(initial.y + (moveEvent.clientY - startY)),
    };
  };
  const onUp = (upEvent: PointerEvent): void => {
    if (upEvent.pointerId !== pointerId) return;
    isDragging.value = false;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  event.preventDefault();
  event.stopPropagation();
}

function onHeadDblClick(): void {
  dragOffset.value = { x: 0, y: 0 };
}

function dismiss(): void {
  editor.clearSelection();
}

function onResize(): void {
  resizeTick.value += 1;
}

function observePopover(el: HTMLElement | null): void {
  popoverObserver?.disconnect();
  popoverObserver = null;
  if (!el || typeof ResizeObserver === "undefined") return;
  popoverObserver = new ResizeObserver(() => scheduleMeasure());
  popoverObserver.observe(el);
  const bodyChild = el.querySelector<HTMLElement>(".popover-body")?.firstElementChild;
  if (bodyChild) popoverObserver.observe(bodyChild);
  scheduleMeasure();
}

watch(popoverRef, (el) => {
  observePopover(el);
});

onMounted(() => {
  window.addEventListener("resize", onResize);
  void nextTick(() => observePopover(popoverRef.value));
});

onBeforeUnmount(() => {
  window.removeEventListener("resize", onResize);
  if (measureRafId && typeof cancelAnimationFrame !== "undefined") {
    cancelAnimationFrame(measureRafId);
    measureRafId = 0;
  }
  popoverObserver?.disconnect();
  popoverObserver = null;
});
</script>

<template>
  <aside
    v-if="visible && selectedObject && layout"
    ref="popoverRef"
    class="object-popover glass-surface"
    :class="{ 'is-dragging-panel': isDragging, 'is-locked': !!selectedObject.locked }"
    :data-placement="layout.placement"
    :style="{ left: layout.left + 'px', top: layout.top + 'px', maxHeight: layout.maxHeight + 'px' }"
    aria-label="对象属性"
    @pointerdown.stop
    @contextmenu.stop
  >
    <div
      class="popover-head"
      data-panel-handle="object-popover"
      title="拖动挪开属性卡，双击回到对象旁"
      @pointerdown="onHeadPointerDown"
      @dblclick="onHeadDblClick"
    >
      <span class="panel-grip" aria-hidden="true"></span>
      <span class="popover-title grow">
        {{ objectDisplay(selectedObject) }}
        <span v-if="selectedObjectIds.length > 1" class="muted popover-count">· 共 {{ selectedObjectIds.length }} 项</span>
      </span>
      <button
        type="button"
        class="popover-close"
        title="关闭属性卡并取消选中"
        aria-label="关闭对象属性卡"
        @click.stop="dismiss"
      >
        <UiIcon name="close" :size="14" />
      </button>
    </div>
    <div class="popover-body">
      <ObjectPropertiesPanel :compact="true" />
    </div>
  </aside>
</template>

<style scoped>
.object-popover {
  position: absolute;
  z-index: 28;
  width: var(--panel-width);
  max-height: min(72vh, 540px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--panel-radius);
}
.object-popover.is-locked {
  border-color: rgba(217, 119, 6, 0.72);
  box-shadow: 0 0 0 1px rgba(217, 119, 6, 0.25), var(--paper-shadow);
}
.object-popover.is-locked .popover-head {
  border-bottom-color: rgba(217, 119, 6, 0.28);
}
.popover-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
  height: var(--panel-head-height);
  padding: var(--panel-head-padding);
  border-bottom: 1px solid var(--paper-border);
  background: var(--paper-bg-soft);
}
.popover-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  letter-spacing: 0.01em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.popover-count {
  font-size: 11px;
  font-weight: 400;
}
.popover-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  flex: none;
}
.popover-close:hover {
  background: rgba(60, 50, 41, 0.08);
  color: var(--text);
}
.popover-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: var(--panel-body-padding);
}
@media (max-width: 920px) {
  .object-popover { display: none; }
}
</style>
