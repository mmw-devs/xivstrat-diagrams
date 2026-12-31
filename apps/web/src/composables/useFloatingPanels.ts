import { computed, ref, type CSSProperties } from "vue";
import { clamp } from "./utils";

export type FloatingPanelId = "assets" | "inspector" | "toolbar" | "timeline";

export const FLOATING_PANEL_IDS: readonly FloatingPanelId[] = [
  "assets",
  "inspector",
  "toolbar",
  "timeline",
];

export const EDGE_SNAP_PX = 12;
export const PANEL_MARGIN_PX = 8;
export const FLOATING_PANELS_STORAGE_KEY = "xivstrat:floating-panels:v1";

export interface PanelOffset {
  x: number;
  y: number;
}

export interface RectBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface StoredLayout {
  offsets?: Partial<Record<FloatingPanelId, PanelOffset>>;
  collapsed?: Partial<Record<"assets" | "inspector", boolean>>;
}

function defaultOffsets(): Record<FloatingPanelId, PanelOffset> {
  return {
    assets: { x: 0, y: 0 },
    inspector: { x: 0, y: 0 },
    toolbar: { x: 0, y: 0 },
    timeline: { x: 0, y: 0 },
  };
}

function defaultCollapsed(): Record<"assets" | "inspector", boolean> {
  return {
    assets: false,
    inspector: false,
  };
}

function safeStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

function readStoredLayout(): StoredLayout {
  const storage = safeStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(FLOATING_PANELS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const record = parsed as Record<string, unknown>;
    const offsets: Partial<Record<FloatingPanelId, PanelOffset>> = {};
    if (record.offsets && typeof record.offsets === "object") {
      for (const id of FLOATING_PANEL_IDS) {
        const entry = (record.offsets as Record<string, unknown>)[id];
        if (
          entry &&
          typeof entry === "object" &&
          typeof (entry as PanelOffset).x === "number" &&
          typeof (entry as PanelOffset).y === "number" &&
          Number.isFinite((entry as PanelOffset).x) &&
          Number.isFinite((entry as PanelOffset).y)
        ) {
          offsets[id] = {
            x: Math.round((entry as PanelOffset).x),
            y: Math.round((entry as PanelOffset).y),
          };
        }
      }
    }
    const collapsed: Partial<Record<"assets" | "inspector", boolean>> = {};
    if (record.collapsed && typeof record.collapsed === "object") {
      for (const id of ["assets", "inspector"] as const) {
        const value = (record.collapsed as Record<string, unknown>)[id];
        if (typeof value === "boolean") collapsed[id] = value;
      }
    }
    return { offsets, collapsed };
  } catch {
    return {};
  }
}

function writeStoredLayout(
  offsets: Record<FloatingPanelId, PanelOffset>,
  collapsed: Record<"assets" | "inspector", boolean>,
): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    const hasCustom =
      FLOATING_PANEL_IDS.some((id) => offsets[id].x !== 0 || offsets[id].y !== 0) ||
      collapsed.assets ||
      collapsed.inspector;
    if (!hasCustom) {
      storage.removeItem(FLOATING_PANELS_STORAGE_KEY);
      return;
    }
    storage.setItem(FLOATING_PANELS_STORAGE_KEY, JSON.stringify({ offsets, collapsed }));
  } catch {
    // 忽略无痕/配额异常，不阻塞编辑器交互。
  }
}

/**
 * 将面板偏移裁剪到工作区安全边界内，并在靠近默认归位点或边缘时进行磁吸。
 */
export function clampAndSnapPanelOffset(
  raw: PanelOffset,
  baseRect: RectBox,
  bounds: RectBox,
  options: { margin?: number; snapPx?: number; disableSnap?: boolean } = {},
): PanelOffset {
  const margin = options.margin ?? PANEL_MARGIN_PX;
  const snapPx = options.disableSnap ? 0 : (options.snapPx ?? EDGE_SNAP_PX);

  const rawMinX = bounds.left + margin - baseRect.left;
  const rawMaxX = bounds.right - margin - baseRect.width - baseRect.left;
  const minX = rawMinX <= rawMaxX ? rawMinX : 0;
  const maxX = rawMinX <= rawMaxX ? rawMaxX : 0;

  const rawMinY = bounds.top + margin - baseRect.top;
  const rawMaxY = bounds.bottom - margin - baseRect.height - baseRect.top;
  const minY = rawMinY <= rawMaxY ? rawMinY : 0;
  const maxY = rawMinY <= rawMaxY ? rawMaxY : 0;

  let x = clamp(raw.x, minX, maxX);
  let y = clamp(raw.y, minY, maxY);

  if (snapPx > 0) {
    if (Math.abs(x) <= snapPx && Math.abs(y) <= snapPx) {
      return { x: 0, y: 0 };
    }
    if (Math.abs(x - minX) <= snapPx) x = minX;
    else if (Math.abs(x - maxX) <= snapPx) x = maxX;
    if (Math.abs(y - minY) <= snapPx) y = minY;
    else if (Math.abs(y - maxY) <= snapPx) y = maxY;
  }

  const rx = Math.round(x);
  const ry = Math.round(y);
  return { x: rx === 0 ? 0 : rx, y: ry === 0 ? 0 : ry };
}

const INTERACTIVE_SELECTOR = 'button, input, select, textarea, a, label, [role="button"]';

function isInteractiveTarget(target: EventTarget | null, handleEl: HTMLElement): boolean {
  if (!(target instanceof Element)) return false;
  if (target.classList.contains("panel-grip")) return false;
  const hit = target.closest(INTERACTIVE_SELECTOR);
  if (!hit) return false;
  return hit !== handleEl && handleEl.contains(hit);
}

/**
 * 编辑器 4 块悬浮窗的自由拖动、边缘/归位磁吸、点击置顶、折叠收起与本地记忆管理。
 * 布局仅保存在本机 localStorage，不写入场景 JSON 或协作文档。
 */
export function useFloatingPanels() {
  const stored = readStoredLayout();
  const offsets = ref<Record<FloatingPanelId, PanelOffset>>({
    ...defaultOffsets(),
    ...stored.offsets,
  });
  const collapsed = ref<Record<"assets" | "inspector", boolean>>({
    ...defaultCollapsed(),
    ...stored.collapsed,
  });
  const zOrder = ref<FloatingPanelId[]>([...FLOATING_PANEL_IDS]);
  const draggingId = ref<FloatingPanelId | "">("");

  const hasCustomLayout = computed(
    () =>
      FLOATING_PANEL_IDS.some((id) => offsets.value[id].x !== 0 || offsets.value[id].y !== 0) ||
      collapsed.value.assets ||
      collapsed.value.inspector,
  );

  function persist(): void {
    writeStoredLayout(offsets.value, collapsed.value);
  }

  function zIndexOf(id: FloatingPanelId): number {
    const index = zOrder.value.indexOf(id);
    return 20 + (index < 0 ? 0 : index);
  }

  function bringToFront(id: FloatingPanelId): void {
    const list = zOrder.value;
    if (list[list.length - 1] === id) return;
    zOrder.value = [...list.filter((item) => item !== id), id];
  }

  function panelStyle(id: FloatingPanelId): CSSProperties {
    const { x, y } = offsets.value[id];
    return {
      transform: x !== 0 || y !== 0 ? `translate3d(${x}px, ${y}px, 0)` : undefined,
      zIndex: zIndexOf(id),
    };
  }

  function setOffset(id: FloatingPanelId, next: PanelOffset): void {
    offsets.value = {
      ...offsets.value,
      [id]: {
        x: Math.round(next.x) === 0 ? 0 : Math.round(next.x),
        y: Math.round(next.y) === 0 ? 0 : Math.round(next.y),
      },
    };
    persist();
  }

  function toggleCollapsed(id: "assets" | "inspector"): void {
    collapsed.value = {
      ...collapsed.value,
      [id]: !collapsed.value[id],
    };
    persist();
  }

  function resetPanel(id: FloatingPanelId): void {
    offsets.value = {
      ...offsets.value,
      [id]: { x: 0, y: 0 },
    };
    if (id === "assets" || id === "inspector") {
      collapsed.value = {
        ...collapsed.value,
        [id]: false,
      };
    }
    persist();
  }

  function resetAllPanels(): void {
    offsets.value = defaultOffsets();
    collapsed.value = defaultCollapsed();
    zOrder.value = [...FLOATING_PANEL_IDS];
    persist();
  }

  function reclampAllPanels(workspaceEl: HTMLElement | null): void {
    if (!workspaceEl || typeof window === "undefined" || window.innerWidth <= 920) return;
    const bounds = workspaceEl.getBoundingClientRect();
    if (!(bounds.width > 0 && bounds.height > 0)) return;
    let changed = false;
    const nextOffsets = { ...offsets.value };
    for (const id of FLOATING_PANEL_IDS) {
      const cur = nextOffsets[id];
      if (cur.x === 0 && cur.y === 0) continue;
      const el = workspaceEl.querySelector<HTMLElement>(`[data-panel-id="${id}"]`);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (!(rect.width > 0 && rect.height > 0)) continue;
      const baseRect: RectBox = {
        left: rect.left - cur.x,
        top: rect.top - cur.y,
        right: rect.right - cur.x,
        bottom: rect.bottom - cur.y,
        width: rect.width,
        height: rect.height,
      };
      const clamped = clampAndSnapPanelOffset(cur, baseRect, bounds, { disableSnap: true });
      if (clamped.x !== cur.x || clamped.y !== cur.y) {
        nextOffsets[id] = clamped;
        changed = true;
      }
    }
    if (changed) {
      offsets.value = nextOffsets;
      persist();
    }
  }

  function startPanelDrag(
    id: FloatingPanelId,
    event: PointerEvent,
    options: { onDragStart?: () => void } = {},
  ): void {
    if (event.button !== 0 || !event.isPrimary) return;
    if (typeof window !== "undefined" && window.innerWidth <= 920) return;
    const handleEl = event.currentTarget as HTMLElement | null;
    if (!handleEl || isInteractiveTarget(event.target, handleEl)) return;
    const panelEl = handleEl.closest<HTMLElement>("[data-panel-id]");
    const workspaceEl = panelEl?.closest<HTMLElement>(".editor-workspace");
    if (!panelEl || !workspaceEl) return;

    const currentOffset = offsets.value[id];
    const panelRect = panelEl.getBoundingClientRect();
    const bounds = workspaceEl.getBoundingClientRect();
    const baseRect: RectBox = {
      left: panelRect.left - currentOffset.x,
      top: panelRect.top - currentOffset.y,
      right: panelRect.right - currentOffset.x,
      bottom: panelRect.bottom - currentOffset.y,
      width: panelRect.width,
      height: panelRect.height,
    };

    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const pointerId = event.pointerId;
    let moved = false;

    bringToFront(id);
    draggingId.value = id;
    options.onDragStart?.();

    const onMove = (moveEvent: PointerEvent): void => {
      if (moveEvent.pointerId !== pointerId) return;
      const dx = moveEvent.clientX - startClientX;
      const dy = moveEvent.clientY - startClientY;
      if (!moved && Math.hypot(dx, dy) < 2) return;
      moved = true;
      const next = clampAndSnapPanelOffset(
        { x: currentOffset.x + dx, y: currentOffset.y + dy },
        baseRect,
        bounds,
        { disableSnap: moveEvent.altKey },
      );
      offsets.value = {
        ...offsets.value,
        [id]: next,
      };
    };

    const cleanup = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (draggingId.value === id) draggingId.value = "";
      if (moved) persist();
    };

    const onUp = (upEvent: PointerEvent): void => {
      if (upEvent.pointerId !== pointerId) return;
      cleanup();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    event.preventDefault();
  }

  return {
    offsets,
    collapsed,
    zOrder,
    draggingId,
    hasCustomLayout,
    zIndexOf,
    bringToFront,
    panelStyle,
    setOffset,
    toggleCollapsed,
    resetPanel,
    resetAllPanels,
    reclampAllPanels,
    startPanelDrag,
  };
}

export type FloatingPanelsController = ReturnType<typeof useFloatingPanels>;
