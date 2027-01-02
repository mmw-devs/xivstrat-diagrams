<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useEditorContext } from "../composables/editorContext";
import { objectDisplay } from "../composables/editorLabels";
import { MAX_WAYPOINTS } from "../pathGeometry";
import type { TrailMode } from "../trails";
import ArenaSettingsPanel from "./ArenaSettingsPanel.vue";
import UiIcon from "./UiIcon.vue";

const props = defineProps<{
  focused: boolean;
  grid: boolean;
  routing: boolean;
  trailMode: TrailMode;
  effectiveTrailMode: TrailMode;
  editable: boolean;
  sameFrameEditorCount?: number;
}>();

const emit = defineEmits<{
  focusMode: [];
  toggleGrid: [];
  toggleSnap: [];
  cycleTrail: [];
}>();

const {
  scene,
  localMode,
  cursorTrailsEnabled,
  toggleCursorTrails,
  steps,
  sortedKeyframes,
  selectedKeyframeId,
  selectedKeyframe,
  selectedObject,
  selectedObjectIds,
  path,
  playback,
  dragging,
  previewOffset,
  snapEnabled,
  viewport,
  floatingPanels,
  contextMenu,
} = useEditorContext();

const arenaSizeText = computed(() =>
  scene.value ? `${scene.value.arena.width} × ${scene.value.arena.height}` : "",
);

const statusPillText = computed(() => {
  if (props.routing) return "";
  if (previewOffset.value) return `Δ ${previewOffset.value.x}, ${previewOffset.value.y}`;
  if (playback.playing.value) return "播放中";
  if (playback.isBetweenKeyframes.value && playback.nearbyAutoSnapKeyframe.value) {
    return `吸附 ${(playback.nearbyAutoSnapKeyframe.value.atMs / 1000).toFixed(2)}s`;
  }
  if (playback.isBetweenKeyframes.value) return "自动插帧";
  if (selectedObjectIds.value.length > 1) return `已选 ${selectedObjectIds.value.length}`;
  if ((props.sameFrameEditorCount ?? 0) > 0) return `${props.sameFrameEditorCount} 人同帧`;
  return "";
});

const arenaMenuOpen = ref(false);
const arenaTriggerRef = ref<HTMLButtonElement | null>(null);
const arenaDropdownRef = ref<HTMLElement | null>(null);
const arenaPos = ref({ left: 0, top: 0 });

const hasArenaCustom = computed(
  () => !!scene.value?.arena.background?.assetId || scene.value?.arena.metersPerUnit !== undefined,
);

function positionArenaDropdown(): void {
  const trigger = arenaTriggerRef.value;
  if (!trigger) return;
  const tRect = trigger.getBoundingClientRect();
  const width = 300;
  const margin = 10;
  const left = Math.max(margin, Math.min(window.innerWidth - width - margin, tRect.right - width));
  const top = Math.min(window.innerHeight - margin - 260, tRect.bottom + 8);
  arenaPos.value = { left: Math.round(left), top: Math.round(Math.max(margin, top)) };
}

function toggleArenaMenu(event: MouseEvent): void {
  blurOnMouseClick(event);
  contextMenu.closeMenu();
  arenaMenuOpen.value = !arenaMenuOpen.value;
  if (arenaMenuOpen.value) {
    positionArenaDropdown();
    void nextTick(positionArenaDropdown);
  }
}

function closeArenaMenu(): void {
  arenaMenuOpen.value = false;
}

function onArenaOutsidePointerDown(event: PointerEvent): void {
  if (!arenaMenuOpen.value) return;
  const target = event.target as Node | null;
  if (target && (arenaDropdownRef.value?.contains(target) || arenaTriggerRef.value?.contains(target))) return;
  closeArenaMenu();
}

function onArenaKeydown(event: KeyboardEvent): void {
  if (arenaMenuOpen.value && event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeArenaMenu();
  }
}

watch(() => props.routing, (next) => {
  if (next) closeArenaMenu();
});

watch(() => floatingPanels.draggingId.value, (id) => {
  if (id === "toolbar") closeArenaMenu();
});

window.addEventListener("pointerdown", onArenaOutsidePointerDown, true);
window.addEventListener("keydown", onArenaKeydown, true);
window.addEventListener("resize", closeArenaMenu);

onBeforeUnmount(() => {
  window.removeEventListener("pointerdown", onArenaOutsidePointerDown, true);
  window.removeEventListener("keydown", onArenaKeydown, true);
  window.removeEventListener("resize", closeArenaMenu);
});

const trailLabel = computed(() => {
  const mode = props.effectiveTrailMode;
  if (mode === "active") return "拖尾";
  if (mode === "selected") return "选中";
  if (mode === "all") return "全员";
  return "关";
});

const currentFrameIndex = computed(() =>
  sortedKeyframes.value.findIndex((item) => item.id === selectedKeyframeId.value),
);

const badgeInfo = computed(() => {
  if (playback.playing.value || playback.isBetweenKeyframes.value) {
    const active = playback.activeStep.value;
    if (active) {
      return { kind: "step" as const, number: playback.activeStepIndex.value + 1, title: active.title };
    }
    return { kind: "time" as const, title: `${(playback.displayTimeMs.value / 1000).toFixed(2)} s` };
  }
  const kf = selectedKeyframe.value;
  if (!kf) return null;
  const idx = steps.value.findIndex((item) => item.atMs === kf.atMs);
  if (idx >= 0) {
    return { kind: "step" as const, number: idx + 1, title: steps.value[idx]!.title };
  }
  return { kind: "frame" as const, title: `过渡帧 ${currentFrameIndex.value + 1}` };
});

function blurOnMouseClick(event: MouseEvent): void {
  if (event.detail > 0 && event.currentTarget instanceof HTMLElement) {
    event.currentTarget.blur();
  }
}

function selectRelativeFrame(event: MouseEvent, delta: -1 | 1): void {
  blurOnMouseClick(event);
  playback.stepKeyframe(delta);
}
</script>

<template>
  <div
    class="canvas-bar glass-bar"
    data-panel-id="toolbar"
    :class="{ 'path-bar': routing, 'is-dragging-panel': floatingPanels.draggingId.value === 'toolbar' }"
    :style="floatingPanels.panelStyle('toolbar')"
    @pointerdown.capture="floatingPanels.bringToFront('toolbar')"
    @pointerdown="floatingPanels.startPanelDrag('toolbar', $event, { onDragStart: contextMenu.closeMenu })"
    @dblclick="floatingPanels.resetPanel('toolbar')"
  >
    <span class="panel-grip toolbar-grip" data-panel-handle="toolbar" title="拖动移动工具栏，双击归位" aria-hidden="true"></span>
    <template v-if="routing && path.segment">
      <span class="route-info" :title="selectedObject ? objectDisplay(selectedObject) : undefined">
        <b v-if="selectedObject">{{ objectDisplay(selectedObject) }}</b>
        <span>第 {{ path.segment.index }} → {{ path.segment.index + 1 }} 帧</span>
      </span>
      <div class="path-tools" role="group" aria-label="绘制方式">
        <button class="btn flat small" :aria-pressed="path.tool === 'points'"
          title="添加或拖动途经点" @click="path.tool = 'points'"><UiIcon name="route" :size="16" />加点</button>
        <button class="btn flat small" :aria-pressed="path.tool === 'draw'"
          title="按住重画整段路径" @click="path.tool = 'draw'; path.selected = -1"><UiIcon name="pencil" :size="15" />手绘</button>
      </div>
      <button class="btn small flat" :class="{ 'curve-active': path.curve === 'smooth' }" :aria-pressed="path.curve === 'smooth'"
        title="切换折线或平滑曲线" :disabled="!path.segment.via.length"
        @click="path.setCurve(path.curve === 'smooth' ? 'polyline' : 'smooth')">曲线</button>
      <button class="btn small flat" title="删除选中的途经点（Delete）" :disabled="path.selected < 0" @click="path.remove()">删除点</button>
      <button class="btn small flat" title="清空途经点并恢复直线移动" :disabled="!path.segment.via.length" @click="path.commit([])">清空</button>
      <label class="point-count mono" title="重叠时可选择要拖动的点">
        {{ path.segment.via.length }}/{{ MAX_WAYPOINTS }}
        <template v-if="path.segment.via.length && path.tool === 'points'">
          <span aria-hidden="true">▾</span>
          <select v-model.number="path.selected" aria-label="选择路径控制点" @change="($event.target as HTMLSelectElement).blur()">
            <option :value="-1">终点</option>
            <option v-for="(point, i) in path.segment.via" :key="i" :value="i">途经点 {{ i + 1 }} ({{ point.join('，') }})</option>
          </select>
        </template>
      </label>
      <span class="spacer"></span>
    </template>
    <template v-else>
      <div class="frame-nav" aria-label="当前帧导航">
        <button
          class="btn flat icon nav-btn"
          type="button"
          title="上一帧 (,)"
          aria-label="上一帧"
          :disabled="playback.playing.value || currentFrameIndex <= 0 && !playback.isBetweenKeyframes.value"
          @click="selectRelativeFrame($event, -1)"
        ><UiIcon name="previous" :size="15" /></button>
        <span v-if="badgeInfo" class="frame-badge">
          <template v-if="badgeInfo.kind === 'step'">
            <b>{{ badgeInfo.number }}</b>
            <span class="frame-badge-title">{{ badgeInfo.title }}</span>
          </template>
          <span v-else class="frame-badge-title muted">{{ badgeInfo.title }}</span>
        </span>
        <button
          class="btn flat icon nav-btn"
          type="button"
          title="下一帧 (.)"
          aria-label="下一帧"
          :disabled="playback.playing.value || (currentFrameIndex < 0 || currentFrameIndex >= sortedKeyframes.length - 1) && !playback.isBetweenKeyframes.value"
          @click="selectRelativeFrame($event, 1)"
        ><UiIcon name="next" :size="15" /></button>
      </div>
      <span class="spacer"></span>
      <button class="btn small path-entry" :disabled="!editable || !!path.unavailable || dragging"
        :title="editable ? (path.unavailable || '绘制选中对象在两帧之间的移动路径 (P)') : '请先回到关键帧再绘制路径'" @click="path.begin">
        <UiIcon name="route" :size="16" />绘制路径
      </button>
    </template>

    <button class="btn small snap-toggle" aria-label="网格吸附" :aria-pressed="snapEnabled" :disabled="playback.playing.value"
      :title="snapEnabled ? '已开启网格吸附 (Shift+G)，按住 Alt 可自由移动' : '吸附到最近的网格交点 (Shift+G)'" @click="blurOnMouseClick($event); emit('toggleSnap')">
      <UiIcon name="magnet" :size="16" />吸附
    </button>
    <button v-if="routing" class="btn small primary" title="结束路径编辑（P / Esc）" @click="blurOnMouseClick($event); path.finish()"><UiIcon name="check" :size="15" />完成</button>
    <template v-else>
      <button class="btn small trail-toggle" aria-label="运动尾迹" :aria-pressed="effectiveTrailMode !== 'off'"
        :title="`运动尾迹：${trailLabel}（点击切换：${playback.playing.value ? '拖尾' : '选中'} / 全员 / 关）`" @click="blurOnMouseClick($event); emit('cycleTrail')">
        <UiIcon name="trail" :size="15" /><span class="trail-text">{{ trailLabel }}</span>
      </button>
      <button
        v-if="!localMode"
        class="btn small cursor-trail-toggle"
        type="button"
        aria-label="协作者光标尾迹"
        :aria-pressed="cursorTrailsEnabled"
        :title="cursorTrailsEnabled ? '已开启协作者光标尾迹（点击关闭）' : '已关闭协作者光标尾迹（点击开启）'"
        @click="blurOnMouseClick($event); toggleCursorTrails()"
      >
        <UiIcon name="cursorTrail" :size="15" /><span class="trail-text">光标尾迹</span>
      </button>
      <button class="btn flat icon" :class="{ active: grid }" :aria-pressed="grid" title="切换辅助线 (G)" aria-label="辅助线" @click="blurOnMouseClick($event); emit('toggleGrid')">
        <UiIcon name="grid" :size="17" />
      </button>
      <button
        ref="arenaTriggerRef"
        type="button"
        class="btn small flat arena-trigger"
        :class="{ active: arenaMenuOpen }"
        :aria-expanded="arenaMenuOpen"
        aria-haspopup="true"
        :title="arenaSizeText ? `场地与背景设置（${arenaSizeText}）` : '场地与背景设置'"
        @click.stop="toggleArenaMenu"
      >
        <span>场地</span>
        <span v-if="hasArenaCustom" class="arena-dot" aria-hidden="true"></span>
        <UiIcon name="down" :size="13" />
      </button>
      <span v-if="statusPillText" class="toolbar-status-pill" role="status">{{ statusPillText }}</span>
      <i class="toolbar-divider" aria-hidden="true"></i>
      <span class="zoom-controls" role="group" aria-label="画布缩放">
        <button type="button" class="zoom-btn" title="缩小 (-)" aria-label="缩小画布" @click="blurOnMouseClick($event); viewport.zoomOut()">−</button>
        <button type="button" class="zoom-btn mono" title="点击重置缩放与平移 (0)" aria-label="重置视图" @click="blurOnMouseClick($event); viewport.resetViewport()">{{ viewport.zoomPercent.value }}%</button>
        <button type="button" class="zoom-btn" title="放大 (+)" aria-label="放大画布" @click="blurOnMouseClick($event); viewport.zoomIn()">+</button>
      </span>
      <button class="btn flat icon focus-btn" :aria-pressed="focused" title="切换专注模式" aria-label="专注模式" @click="blurOnMouseClick($event); emit('focusMode')">
        <UiIcon :name="focused ? 'shrink' : 'expand'" />
      </button>
    </template>
    <Teleport to="body">
      <div
        v-if="arenaMenuOpen"
        ref="arenaDropdownRef"
        class="arena-dropdown glass-surface"
        :style="{ left: arenaPos.left + 'px', top: arenaPos.top + 'px' }"
        role="dialog"
        aria-label="场地与背景设置"
        @pointerdown.stop
      >
        <div class="arena-dd-head">
          <strong>场地与网格<span v-if="arenaSizeText" class="arena-dd-size mono"> · {{ arenaSizeText }}</span></strong>
          <button type="button" class="arena-dd-close" aria-label="关闭场地设置" @click="closeArenaMenu">
            <UiIcon name="close" :size="14" />
          </button>
        </div>
        <div class="arena-dd-toggles">
          <label class="field-row">
            <input type="checkbox" :checked="grid" @change="emit('toggleGrid')" />
            <span>显示辅助网格 (G)</span>
          </label>
          <label class="field-row">
            <input type="checkbox" :checked="snapEnabled" :disabled="playback.playing.value" @change="emit('toggleSnap')" />
            <span>网格吸附 (Shift+G)</span>
          </label>
        </div>
        <hr />
        <ArenaSettingsPanel :embedded="true" />
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.canvas-bar {
  pointer-events: auto;
  display: flex;
  align-items: center;
  flex: none;
  width: fit-content;
  max-width: 100%;
  min-height: 42px;
  padding: 4px 10px;
  gap: 4px;
  cursor: grab;
}
.canvas-bar.is-dragging-panel { cursor: grabbing; }
.toolbar-grip { margin-right: 2px; }
.frame-nav { display: inline-flex; align-items: center; gap: 2px; min-width: 0; }
.nav-btn { min-width: 28px; min-height: 28px; padding: 4px; }
.frame-badge { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--accent-strong); min-width: 0; max-width: 16em; }
.frame-badge b { display: grid; place-items: center; min-width: 20px; height: 20px; padding: 0 5px; background: var(--ink); color: #fffdf8; border-radius: 5px; font-size: 12px; flex: none; }
.frame-badge-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.snap-toggle, .trail-toggle, .cursor-trail-toggle { color: var(--muted); background: transparent; }
.snap-toggle[aria-pressed=true], .trail-toggle[aria-pressed=true], .cursor-trail-toggle[aria-pressed=true] { color: var(--accent-strong); background: var(--accent-soft); border-color: var(--accent-border); font-weight: 600; }
.curve-active { color: var(--accent-strong); background: var(--accent-soft); font-weight: 600; }
.path-entry { color: var(--accent-strong); border-color: var(--accent-border); }
.path-bar { min-height: 42px; gap: 6px; }
.route-info { display: flex; gap: 8px; align-items: center; white-space: nowrap; font-size: 12px; color: var(--muted); margin-right: 8px; min-width: 0; }
.route-info b { font-size: 13px; color: var(--accent-strong); max-width: 10em; overflow: hidden; text-overflow: ellipsis; }
.path-tools { display: flex; padding: 2px; background: rgba(231, 227, 217, 0.72); border-radius: 9px; }
.path-tools .btn[aria-pressed=true] { background: var(--surface); color: var(--accent-strong); font-weight: 600; box-shadow: 0 1px 3px #291e1821; }
.arena-trigger { gap: 3px; padding: 3px 6px; font-size: 12px; color: var(--muted); }
.arena-trigger.active { color: var(--accent-strong); background: var(--accent-soft); }
.arena-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--accent); flex: none; }
.arena-dropdown {
  position: fixed;
  z-index: 40;
  width: 300px;
  max-height: min(72vh, 460px);
  overflow: auto;
  padding: 12px 14px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: var(--paper-bg-strong);
  border-radius: 14px;
}
.arena-dd-head { display: flex; align-items: center; justify-content: space-between; font-size: 13px; }
.arena-dd-size { font-size: 11px; font-weight: 500; color: var(--muted); }
.toolbar-divider { height: 18px; margin: 0 2px; border-left: 1px solid var(--paper-border); flex: none; }
.toolbar-status-pill {
  flex: none;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  border: 1px solid var(--accent-border);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.zoom-controls { display: inline-flex; align-items: center; gap: 1px; flex: none; }
.zoom-btn {
  border: 1px solid transparent;
  background: transparent;
  color: var(--muted);
  border-radius: 5px;
  padding: 2px 5px;
  min-width: 22px;
  font-size: 11.5px;
  line-height: 18px;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}
.zoom-btn:hover { background: var(--surface-soft); border-color: var(--border); color: var(--text); }
.point-count {
  position: relative;
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 11px;
  white-space: nowrap;
}
.point-count:has(select) { text-decoration: underline dotted; text-underline-offset: 2px; }
.point-count select { position: absolute; inset: -4px 0; width: 100%; height: calc(100% + 8px); opacity: 0; cursor: pointer; }
.point-count:focus-within { outline: 2px solid var(--accent); }
.arena-dd-close { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); cursor: pointer; }
.arena-dd-close:hover { background: rgba(60, 50, 41, 0.08); color: var(--text); }
.arena-dd-toggles { display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
@media (max-width: 1180px) {
  .route-info { display: none; }
  .path-bar { gap: 2px; }
  .path-bar .btn { padding: 4px 6px; gap: 4px; }
  .trail-text { display: none; }
}
@media (max-width: 480px) {
  .path-bar .btn :deep(svg) { display: none; }
  .path-bar .btn { padding: 4px; }
}
@media (max-width: 920px) {
  .canvas-bar { transform: none !important; cursor: default; }
  .toolbar-grip { display: none; }
  .path-bar { height: 41px; }
  .focus-btn { display: none; }
  .canvas-bar { padding: 0 5px; }
}
</style>
