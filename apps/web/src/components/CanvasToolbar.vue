<script setup lang="ts">
import { computed } from "vue";
import { useEditorContext } from "../composables/editorContext";
import { objectDisplay } from "../composables/editorLabels";
import type { TrailMode } from "../trails";
import UiIcon from "./UiIcon.vue";

const props = defineProps<{
  focused: boolean;
  grid: boolean;
  routing: boolean;
  trailMode: TrailMode;
  effectiveTrailMode: TrailMode;
  editable: boolean;
}>();

const emit = defineEmits<{
  focusMode: [];
  toggleGrid: [];
  toggleSnap: [];
  cycleTrail: [];
}>();

const {
  steps,
  sortedKeyframes,
  selectedKeyframeId,
  selectedKeyframe,
  selectedObject,
  path,
  playback,
  dragging,
  snapEnabled,
  floatingPanels,
  contextMenu,
} = useEditorContext();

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
      <button class="btn flat icon" :class="{ active: grid }" :aria-pressed="grid" title="切换辅助线 (G)" aria-label="辅助线" @click="blurOnMouseClick($event); emit('toggleGrid')">
        <UiIcon name="grid" :size="17" />
      </button>
      <button class="btn flat icon focus-btn" :aria-pressed="focused" title="切换专注模式" aria-label="专注模式" @click="blurOnMouseClick($event); emit('focusMode')">
        <UiIcon :name="focused ? 'shrink' : 'expand'" />
      </button>
    </template>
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
.frame-badge b { display: grid; place-items: center; min-width: 20px; height: 20px; padding: 0 5px; background: var(--accent); color: #fff; border-radius: 5px; font-size: 12px; flex: none; }
.frame-badge-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.snap-toggle, .trail-toggle { color: var(--muted); background: transparent; }
.snap-toggle[aria-pressed=true], .trail-toggle[aria-pressed=true] { color: var(--accent-strong); background: var(--accent-soft); border-color: var(--accent-border); font-weight: 600; }
.curve-active { color: var(--accent-strong); background: var(--accent-soft); font-weight: 600; }
.path-entry { color: var(--accent-strong); border-color: var(--accent-border); }
.path-bar { min-height: 42px; gap: 6px; }
.route-info { display: flex; gap: 8px; align-items: center; white-space: nowrap; font-size: 12px; color: var(--muted); margin-right: 8px; min-width: 0; }
.route-info b { font-size: 13px; color: var(--accent-strong); max-width: 10em; overflow: hidden; text-overflow: ellipsis; }
.path-tools { display: flex; padding: 2px; background: rgba(231, 227, 217, 0.72); border-radius: 9px; }
.path-tools .btn[aria-pressed=true] { background: var(--surface); color: var(--accent-strong); font-weight: 600; box-shadow: 0 1px 3px #291e1821; }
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
