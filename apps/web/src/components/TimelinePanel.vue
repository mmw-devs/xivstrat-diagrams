<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { getSceneDuration, type Step } from "@xivstrat/diagram-core";
import { useEditorContext } from "../composables/editorContext";
import { buildTimelineNodeContextMenu, buildTimelineTrackContextMenu } from "../composables/editorContextMenus";
import { PLAYBACK_SPEEDS } from "../composables/useTimelinePlayback";
import type { MemberInfo } from "../realtime";
import { formatCollaboratorNames, groupCollaboratorsByKeyframe } from "../platform/collabHelpers";
import UiIcon from "./UiIcon.vue";

const editor = useEditorContext();
const {
  scene,
  localMode,
  members,
  room,
  path,
  playback,
  contextMenu,
  floatingPanels,
  steps,
  sortedKeyframes,
  selectedKeyframeId,
  selectedKeyframe,
  isFirstKeyframe,
  structureBusy,
  selectKeyframe,
  addNewKeyframe,
  insertKeyframeAt,
  removeCurrentKeyframe,
  commitKeyframeTimeChange,
  onKeyframeTimeChange,
  toggleKeyframeStep,
  onStepTitleChange,
  onStepDescriptionChange,
} = editor;

const loopLabel = computed(() => {
  if (playback.loopMode.value === "all") return "全程";
  if (playback.loopMode.value === "segment") return "本段";
  return "";
});

const loopTitle = computed(() => {
  if (playback.loopMode.value === "off") return "不循环（点击切换为全程循环）";
  if (playback.loopMode.value === "all") return "全程循环（点击切换为本段循环）";
  return "本段循环（点击关闭循环 · Shift+Space）";
});

const trackRef = ref<HTMLElement | null>(null);
const dragId = ref("");
const dragTime = ref<number | null>(null);
const scrubbing = ref(false);
const descOpen = ref(false);
let dragStartMs = 0;

const duration = computed(() => {
  if (!scene.value) return 1;
  return Math.max(1, getSceneDuration(scene.value));
});

const currentPlayheadMs = computed(() => dragTime.value ?? playback.displayTimeMs.value);
const playheadPercent = computed(() => percent(currentPlayheadMs.value));

interface TimelineNode {
  keyframeId: string;
  atMs: number;
  index: number;
  first: boolean;
  step: Step | null;
  stepNumber: number | null;
  compact: boolean;
  collaborators: MemberInfo[];
}

const selfClientId = computed(() => room.value?.doc.clientID ?? -1);

const collaboratorsByKeyframe = computed(() =>
  localMode ? new Map<string, MemberInfo[]>() : groupCollaboratorsByKeyframe(members.value, selfClientId.value),
);

const hasTimelineCollaborators = computed(() => collaboratorsByKeyframe.value.size > 0);

const nodes = computed<TimelineNode[]>(() => {
  const stepIndexById = new Map(steps.value.map((step, index) => [step.id, index + 1]));
  const stepPctList = sortedKeyframes.value
    .map((keyframe) => {
      const step = steps.value.find((item) => item.atMs === keyframe.atMs) ?? null;
      if (!step) return null;
      const atMs = keyframe.id === dragId.value && dragTime.value !== null ? dragTime.value : keyframe.atMs;
      return { id: keyframe.id, pct: percent(atMs) };
    })
    .filter((item): item is { id: string; pct: number } => item !== null);
  const compactStepIds = new Set<string>();
  for (let i = 0; i < stepPctList.length; i++) {
    const prev = stepPctList[i - 1];
    const curr = stepPctList[i]!;
    const next = stepPctList[i + 1];
    if ((prev && Math.abs(curr.pct - prev.pct) < 10) || (next && Math.abs(next.pct - curr.pct) < 10)) {
      compactStepIds.add(curr.id);
    }
  }
  return sortedKeyframes.value.map((keyframe, index) => {
    const step = steps.value.find((item) => item.atMs === keyframe.atMs) ?? null;
    return {
      keyframeId: keyframe.id,
      atMs: keyframe.id === dragId.value && dragTime.value !== null ? dragTime.value : keyframe.atMs,
      index,
      first: index === 0,
      step,
      stepNumber: step ? (stepIndexById.get(step.id) ?? null) : null,
      compact: compactStepIds.has(keyframe.id),
      collaborators: collaboratorsByKeyframe.value.get(keyframe.id) ?? [],
    };
  });
});

/** 兼容旧 JSON 中未落在任何关键帧时间点上的独立步骤书签。 */
const detachedSteps = computed(() => {
  const kfTimes = new Set(sortedKeyframes.value.map((kf) => kf.atMs));
  return steps.value
    .map((step, index) => ({ step, stepNumber: index + 1 }))
    .filter(({ step }) => !kfTimes.has(step.atMs));
});

const selectedNode = computed<TimelineNode | null>(
  () => nodes.value.find((node) => node.keyframeId === selectedKeyframeId.value) ?? null,
);

function percent(ms: number): number {
  return Math.max(0, Math.min(100, (ms / duration.value) * 100));
}

function jumpToDetached(atMs: number): void {
  if (sortedKeyframes.value.length === 0) return;
  const closest = sortedKeyframes.value.reduce((best, item) =>
    Math.abs(item.atMs - atMs) < Math.abs(best.atMs - atMs) ? item : best,
  );
  if (playback.playing.value) playback.pause();
  selectKeyframe(closest.id);
}

function jumpToCollaboratorKeyframe(keyframeId: string): void {
  if (playback.playing.value) playback.pause();
  selectKeyframe(keyframeId);
  const keyframe = sortedKeyframes.value.find((item) => item.id === keyframeId);
  if (keyframe) playback.scrubTo(keyframe.atMs);
}

function timeFromClientX(clientX: number): number {
  const track = trackRef.value;
  if (!track) return 0;
  const rect = track.getBoundingClientRect();
  if (rect.width === 0) return 0;
  const ratio = (clientX - rect.left) / rect.width;
  return Math.round((Math.max(0, Math.min(1, ratio)) * duration.value) / 10) * 10;
}

function blurActiveElement(): void {
  if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
    document.activeElement.blur();
  }
}

function blurOnMouseClick(event: MouseEvent): void {
  if (event.detail > 0 && event.currentTarget instanceof HTMLElement) {
    event.currentTarget.blur();
  }
}

function onSpeedChange(event: Event): void {
  const select = event.target as HTMLSelectElement;
  select.blur();
  requestAnimationFrame(() => select.blur());
}

function onTrackContextMenu(event: MouseEvent): void {
  blurActiveElement();
  const target = event.target as HTMLElement | null;
  if (target?.closest(".timeline-node, .detached-step")) return;
  contextMenu.openMenu(
    event.clientX,
    event.clientY,
    buildTimelineTrackContextMenu(editor, timeFromClientX(event.clientX)),
  );
}

function onNodeContextMenu(event: MouseEvent, node: TimelineNode): void {
  blurActiveElement();
  if (playback.playing.value) playback.pause();
  selectKeyframe(node.keyframeId);
  const keyframe = sortedKeyframes.value.find((item) => item.id === node.keyframeId);
  if (keyframe) playback.scrubTo(keyframe.atMs);
  contextMenu.openMenu(
    event.clientX,
    event.clientY,
    buildTimelineNodeContextMenu(editor, node.keyframeId),
  );
}

function onPlayClick(event: MouseEvent): void {
  blurOnMouseClick(event);
  const startMs = !playback.playing.value && path.editing ? path.previewStart : undefined;
  playback.togglePlay(startMs);
}

function onTrackPointerDown(event: PointerEvent): void {
  blurActiveElement();
  if (event.button !== 0 || dragId.value) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest(".timeline-node, .detached-step")) return;
  scrubbing.value = true;
  playback.scrubTo(timeFromClientX(event.clientX));
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  event.preventDefault();
}

function onTrackPointerMove(event: PointerEvent): void {
  if (!scrubbing.value) return;
  playback.scrubTo(timeFromClientX(event.clientX));
}

function onTrackPointerUp(event: PointerEvent): void {
  if (!scrubbing.value) return;
  const target = event.currentTarget as HTMLElement;
  if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
  scrubbing.value = false;
}

function onMarkerPointerDown(event: PointerEvent, node: TimelineNode): void {
  blurActiveElement();
  if (event.button !== 0) return;
  event.stopPropagation();
  if (playback.playing.value) playback.pause();
  selectKeyframe(node.keyframeId);
  const keyframe = sortedKeyframes.value.find((item) => item.id === node.keyframeId);
  if (!keyframe) return;
  playback.scrubTo(keyframe.atMs);
  event.preventDefault();
  if (node.first) return;
  dragId.value = node.keyframeId;
  dragTime.value = keyframe.atMs;
  dragStartMs = keyframe.atMs;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}

function onMarkerPointerMove(event: PointerEvent): void {
  if (!dragId.value) return;
  dragTime.value = timeFromClientX(event.clientX);
}

async function onMarkerPointerUp(event: PointerEvent): Promise<void> {
  const target = event.currentTarget as HTMLElement;
  if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
  const id = dragId.value;
  const nextTime = dragTime.value;
  dragId.value = "";
  dragTime.value = null;
  if (!id || nextTime === null || nextTime === dragStartMs) return;
  if (structureBusy.value) return;
  await commitKeyframeTimeChange(id, nextTime, { syncSteps: true });
}

function formatMs(ms: number): string {
  return (ms / 1000).toFixed(2);
}

onBeforeUnmount(() => {
  dragId.value = "";
  dragTime.value = null;
  scrubbing.value = false;
});
</script>

<template>
  <div
    class="timeline-card glass-surface"
    data-panel-id="timeline"
    :class="{ 'is-dragging-panel': floatingPanels.draggingId.value === 'timeline' }"
    :style="floatingPanels.panelStyle('timeline')"
    @pointerdown.capture="floatingPanels.bringToFront('timeline')"
  >
    <div
      class="timeline-head"
      data-panel-handle="timeline"
      title="拖动此处移动时间轴，双击归位"
      @pointerdown="floatingPanels.startPanelDrag('timeline', $event, { onDragStart: contextMenu.closeMenu })"
      @dblclick="floatingPanels.resetPanel('timeline')"
    >
      <span class="panel-grip timeline-grip" aria-hidden="true"></span>
      <button
        class="btn primary icon preview"
        type="button"
        :title="playback.playing.value ? '暂停播放 (Space)' : (path.editing && path.previewStart !== undefined ? '从上一帧同窗播放 (Space)' : '在当前画布播放 (Space)')"
        :aria-label="playback.playing.value ? '暂停' : '播放'"
        @click="onPlayClick"
      >
        <UiIcon :name="playback.playing.value ? 'pause' : 'play'" :size="15" />
      </button>
      <button
        class="btn flat icon restart-btn"
        type="button"
        title="回到开头 (Home)"
        aria-label="回到开头"
        @click="blurOnMouseClick($event); playback.restart()"
      >
        <UiIcon name="restart" :size="15" />
      </button>
      <span class="timer mono">
        <b>{{ formatMs(currentPlayheadMs) }}</b> / {{ formatMs(duration) }} s
      </span>
      <select
        v-model.number="playback.speed.value"
        class="input small speed-select"
        title="播放倍速"
        aria-label="播放倍速"
        @change="onSpeedChange"
      >
        <option v-for="item in PLAYBACK_SPEEDS" :key="item" :value="item">{{ item }}×</option>
      </select>
      <button
        class="btn flat loop-btn"
        type="button"
        :class="{ active: playback.loopMode.value !== 'off', 'is-segment': playback.loopMode.value === 'segment' }"
        :aria-pressed="playback.loopMode.value !== 'off'"
        :title="loopTitle"
        :aria-label="`循环模式：${loopLabel || '关闭'}`"
        @click="blurOnMouseClick($event); playback.cycleLoopMode()"
      >
        <UiIcon name="loop" :size="15" />
        <span v-if="loopLabel" class="loop-label">{{ loopLabel }}</span>
      </button>
      <span class="spacer"></span>
      <button
        type="button"
        class="btn small"
        :disabled="structureBusy || playback.playing.value"
        title="新增一个纯动画过渡帧（不在读者步骤栏显示）"
        @click="blurOnMouseClick($event); addNewKeyframe({ withStep: false })"
      >
        <UiIcon name="frame" :size="13" />+ 过渡帧
      </button>
      <button
        type="button"
        class="btn small primary"
        :disabled="structureBusy || playback.playing.value"
        title="新增一步站位（同时创建关键帧与绑定步骤）"
        @click="blurOnMouseClick($event); addNewKeyframe({ withStep: true })"
      >
        <UiIcon name="plus" :size="14" />步骤
      </button>
    </div>

    <div
      ref="trackRef"
      class="track"
      :class="{ scrubbing, 'has-collab': hasTimelineCollaborators }"
      aria-label="步骤与关键帧时间轴（点击或拖动空白处可预览任意时刻）"
      @pointerdown="onTrackPointerDown"
      @pointermove="onTrackPointerMove"
      @pointerup="onTrackPointerUp"
      @pointercancel="onTrackPointerUp"
      @lostpointercapture="onTrackPointerUp"
      @contextmenu.prevent="onTrackContextMenu"
    >
      <div class="track-line">
        <div
          v-if="playback.loopMode.value === 'segment' && playback.segmentRange.value"
          class="track-segment"
          :style="{
            left: percent(playback.segmentRange.value.fromMs) + '%',
            width: Math.max(0, percent(playback.segmentRange.value.toMs) - percent(playback.segmentRange.value.fromMs)) + '%',
          }"
        ></div>
        <div class="track-progress" :style="{ width: playheadPercent + '%' }"></div>
      </div>
      <div class="playhead-needle" :style="{ left: playheadPercent + '%' }"></div>

      <span v-for="tick in 5" :key="tick" class="tick" :style="{ left: ((tick - 1) * 25) + '%' }">
        {{ formatMs(duration * ((tick - 1) / 4)) }}
      </span>

      <button
        v-for="item in detachedSteps"
        :key="`detached-${item.step.id}`"
        type="button"
        class="detached-step"
        :style="{ left: percent(item.step.atMs) + '%' }"
        :title="`独立步骤 ${item.stepNumber}「${item.step.title}」· ${Math.round(item.step.atMs)} ms（点击跳到最近关键帧）`"
        @click="jumpToDetached(item.step.atMs)"
      >{{ item.stepNumber }}</button>

      <button
        v-for="node in nodes"
        :key="node.keyframeId"
        type="button"
        class="timeline-node"
        :class="{
          'is-step': !!node.step,
          compact: node.compact,
          active: !playback.playing.value && !playback.isBetweenKeyframes.value && node.keyframeId === selectedKeyframeId,
          dragging: node.keyframeId === dragId,
          fixed: node.first,
          'align-start': percent(node.atMs) <= 8,
          'align-end': percent(node.atMs) >= 92,
        }"
        :style="{ left: percent(node.atMs) + '%' }"
        :aria-pressed="!playback.playing.value && !playback.isBetweenKeyframes.value && node.keyframeId === selectedKeyframeId"
        :title="
          (node.step
            ? `步骤 ${node.stepNumber}「${node.step.title}」· ${Math.round(node.atMs)} ms${node.first ? '（首帧固定）' : '，拖动可同步移动步骤'}`
            : `过渡帧 ${node.index + 1} · ${Math.round(node.atMs)} ms${node.first ? '（首帧固定）' : '，可拖动'}`) +
          (node.collaborators.length > 0 ? ` · 协作者：${formatCollaboratorNames(node.collaborators)}` : '')
        "
        @keydown.enter="playback.pause(); selectKeyframe(node.keyframeId)"
        @keydown.space.prevent="playback.pause(); selectKeyframe(node.keyframeId)"
        @pointerdown="onMarkerPointerDown($event, node)"
        @pointermove="onMarkerPointerMove"
        @pointerup="onMarkerPointerUp"
        @pointercancel="dragId = ''; dragTime = null"
        @contextmenu.prevent.stop="onNodeContextMenu($event, node)"
      >
        <span v-if="node.step" class="step-pill">
          <b>{{ node.stepNumber }}</b>
          <span class="step-pill-title">{{ node.step.title }}</span>
        </span>
        <span v-else class="marker-dot"></span>
      </button>

      <template v-for="node in nodes" :key="`collab-${node.keyframeId}`">
        <button
          v-if="node.collaborators.length > 0"
          type="button"
          class="node-collaborators"
          :class="{
            'align-start': percent(node.atMs) <= 8,
            'align-end': percent(node.atMs) >= 92,
          }"
          :style="{ left: percent(node.atMs) + '%' }"
          :aria-label="`${formatCollaboratorNames(node.collaborators)} 正在此帧，点击跳转`"
          :title="`${formatCollaboratorNames(node.collaborators)} 正在此帧（点击跳转）`"
          @pointerdown.stop
          @click.stop="blurOnMouseClick($event); jumpToCollaboratorKeyframe(node.keyframeId)"
        >
          <span
            v-for="member in node.collaborators.slice(0, 4)"
            :key="member.clientId"
            class="collab-dot"
            :style="{ backgroundColor: member.color }"
          ></span>
          <span v-if="node.collaborators.length > 4" class="collab-more">+{{ node.collaborators.length - 4 }}</span>
          <span class="collab-tooltip" role="tooltip">
            <span v-for="member in node.collaborators" :key="member.clientId" class="collab-tooltip-item">
              <i :style="{ backgroundColor: member.color }"></i>
              <span>{{ member.name }}</span>
            </span>
          </span>
        </button>
      </template>
    </div>

    <!-- 下方固定高度内联条：按播放中 / 停在中间时刻 / 停在关键帧三种状态原地切换，避免跳动 -->
    <div v-if="playback.playing.value" class="frame-inspector playback-caption">
      <template v-if="playback.activeStep.value">
        <span class="caption-badge">步骤 {{ playback.activeStepIndex.value + 1 }}</span>
        <strong class="caption-title">{{ playback.activeStep.value.title }}</strong>
        <span v-if="playback.activeStep.value.description" class="muted caption-desc">
          {{ playback.activeStep.value.description }}
        </span>
      </template>
      <span v-else class="muted">正在同窗播放… 点击暂停或任意步骤即可回到编辑</span>
    </div>

    <div v-else-if="playback.isBetweenKeyframes.value" class="frame-inspector scrub-banner">
      <span class="muted grow scrub-hint">
        <template v-if="playback.nearbyAutoSnapKeyframe.value">
          停在 <strong class="mono">{{ formatMs(playback.playheadMs.value) }} s</strong>（靠近关键帧，拖动/编辑将自动吸附）
        </template>
        <template v-else>
          停在 <strong class="mono">{{ formatMs(playback.playheadMs.value) }} s</strong> · 拖动/编辑将自动插过渡帧
        </template>
      </span>
      <button
        type="button"
        class="btn small"
        :disabled="structureBusy"
        title="手动在此处新建纯动画过渡帧（不受自动吸附限制 · K）"
        @click="blurOnMouseClick($event); insertKeyframeAt(playback.playheadMs.value, { withStep: false })"
      >
        + 在此处插帧
      </button>
      <button
        type="button"
        class="btn small primary"
        :disabled="structureBusy"
        title="手动在此处新建关键帧与绑定步骤（不受自动吸附限制 · Shift+K）"
        @click="blurOnMouseClick($event); insertKeyframeAt(playback.playheadMs.value, { withStep: true })"
      >
        + 在此处建步骤
      </button>
      <button type="button" class="btn flat small" @click="blurOnMouseClick($event); playback.snapToNearestKeyframe()">
        回到最近帧
      </button>
    </div>

    <div v-else-if="selectedNode && selectedKeyframe" class="frame-inspector">
      <label class="step-toggle" title="勾选后该关键帧会在读者步骤栏显示">
        <input
          type="checkbox"
          :checked="!!selectedNode.step"
          :disabled="structureBusy"
          @change="toggleKeyframeStep(selectedKeyframe.id)"
        />
        <span>作为步骤</span>
      </label>

      <template v-if="selectedNode.step">
        <input
          class="input step-title-input"
          type="text"
          maxlength="40"
          aria-label="当前步骤标题"
          placeholder="步骤标题"
          :value="selectedNode.step.title"
          @change="onStepTitleChange($event, selectedNode.step.id, selectedNode.step.title)"
        />
        <button
          type="button"
          class="btn flat small desc-toggle"
          :class="{ 'has-desc': !!selectedNode.step.description }"
          :aria-expanded="descOpen"
          @click="descOpen = !descOpen"
        >说明</button>
      </template>
      <span v-else class="muted grow frame-hint">纯动画过渡帧，不在读者步骤栏显示</span>

      <label class="time-field">
        <span class="muted">时间</span>
        <input
          class="input mono time-input"
          type="number"
          min="0"
          step="100"
          aria-label="关键帧时间（毫秒）"
          :disabled="structureBusy || isFirstKeyframe"
          :value="selectedKeyframe.atMs"
          @change="onKeyframeTimeChange"
        />
        <span class="muted">ms</span>
      </label>

      <button
        type="button"
        class="btn flat icon delete-frame"
        :disabled="structureBusy || isFirstKeyframe || sortedKeyframes.length <= 1"
        :title="isFirstKeyframe ? '首帧固定不可删除' : selectedNode.step ? '删除该帧及其绑定步骤' : '删除该过渡帧'"
        aria-label="删除当前帧"
        @click="removeCurrentKeyframe"
      >
        <UiIcon name="trash" :size="15" />
      </button>
    </div>

    <textarea
      v-if="!playback.playing.value && !playback.isBetweenKeyframes.value && descOpen && selectedNode?.step"
      class="input step-desc-input"
      rows="2"
      maxlength="240"
      aria-label="当前步骤说明"
      placeholder="填写给读者看的机制说明（可选）"
      :value="selectedNode.step.description ?? ''"
      @change="onStepDescriptionChange($event, selectedNode.step.id)"
    ></textarea>
  </div>
</template>

<style scoped>
.timeline-card {
  pointer-events: auto;
  width: 100%;
  max-width: 960px;
  padding: 9px 16px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.timeline-grip { margin-right: 2px; }
.timeline-head {
  display: flex;
  align-items: center;
  gap: 6px;
}
.preview { border-radius: 50%; min-width: 30px; min-height: 30px; }
.restart-btn { min-width: 28px; min-height: 28px; padding: 4px; color: var(--muted); }
.loop-btn { min-width: 28px; min-height: 28px; padding: 3px 6px; gap: 3px; font-size: 12px; color: var(--muted); }
.loop-btn.active { color: var(--accent-strong); background: var(--accent-soft); font-weight: 600; }
.loop-btn.is-segment { box-shadow: inset 0 0 0 1px var(--accent-border); }
.loop-label { white-space: nowrap; }
.timer { font-size: 13px; color: var(--muted); white-space: nowrap; }
.timer b { font-weight: 600; color: var(--accent-strong); }
.speed-select { min-height: 26px; height: 26px; padding: 1px 4px; font-size: 12px; width: auto; }
.track {
  position: relative;
  margin: 2px 18px 0;
  height: 62px;
  cursor: pointer;
  touch-action: none;
  user-select: none;
}
.track.has-collab { height: 73px; }
.track.has-collab .tick { top: 58px; }
.track.scrubbing { cursor: ew-resize; }
.track-line {
  position: absolute;
  top: 36px;
  left: 0;
  right: 0;
  height: 3px;
  background: #d3cfc6;
  pointer-events: none;
}
.track-line::before {
  content: "";
  position: absolute;
  bottom: 3px;
  left: 0;
  right: 0;
  height: 4px;
  background: repeating-linear-gradient(to right, #d3cfc6 0 1px, transparent 1px 2.5%);
}
.track-segment {
  position: absolute;
  top: -5px;
  bottom: -5px;
  border-radius: 999px;
  background: rgba(15, 118, 110, 0.26);
  border: 1px solid rgba(15, 118, 110, 0.6);
  pointer-events: none;
}
.track-progress {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  background: var(--accent);
  border-radius: 2px;
}
.playhead-needle {
  position: absolute;
  top: 22px;
  height: 24px;
  width: 2px;
  margin-left: -1px;
  background: var(--accent);
  pointer-events: none;
  z-index: 2;
}
.playhead-needle::before {
  content: "";
  position: absolute;
  top: -3px;
  left: 50%;
  transform: translateX(-50%);
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 2px var(--surface);
}
.tick {
  position: absolute;
  top: 47px;
  transform: translateX(-50%);
  font: 11px Consolas, monospace;
  color: var(--muted);
  pointer-events: none;
}
.timeline-node {
  position: absolute;
  transform: translateX(-50%);
  padding: 0;
  background: transparent;
  border: 0;
  cursor: grab;
  touch-action: none;
}
.timeline-node.is-step {
  top: 0;
  height: 36px;
  min-width: 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  z-index: 3;
}
.timeline-node.is-step::after {
  content: "";
  width: 1.5px;
  flex: 1;
  min-height: 10px;
  background: #b2abc7;
  pointer-events: none;
}
.timeline-node.is-step.active::after {
  width: 2px;
  background: var(--accent);
}
.timeline-node.is-step.align-start .step-pill {
  transform: translateX(calc(50% - 10px));
}
.timeline-node.is-step.align-end .step-pill {
  transform: translateX(calc(-50% + 10px));
}
.timeline-node:not(.is-step) {
  top: 25px;
  width: 22px;
  height: 22px;
  min-width: 22px;
  display: grid;
  place-items: center;
  z-index: 4;
}
.timeline-node.fixed { cursor: pointer; }
.timeline-node.dragging { cursor: grabbing; z-index: 7; }
.timeline-node.is-step:hover,
.timeline-node.is-step.active { z-index: 6; }
.timeline-node:not(.is-step).active { z-index: 5; }
.timeline-node.compact:not(.active):not(:hover) .step-pill-title {
  display: none;
}
.timeline-node.compact:not(.active):not(:hover) .step-pill {
  padding-right: 3px;
}

.step-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 116px;
  height: 22px;
  padding: 0 7px 0 3px;
  border-radius: 999px;
  border: 1.5px solid #c5c0d8;
  background: var(--surface);
  color: var(--text);
  font-size: 12px;
  box-shadow: 0 1px 3px rgba(38, 28, 20, 0.14);
}
.step-pill b {
  display: grid;
  place-items: center;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: 999px;
  background: #e3e0ec;
  color: #544e69;
  font-size: 11px;
  font-weight: 700;
}
.step-pill-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.timeline-node.active .step-pill {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-weight: 600;
  box-shadow: 0 0 0 2px rgba(15, 118, 110, 0.28);
}
.timeline-node.active .step-pill b {
  background: var(--accent);
  color: #fff;
}

.marker-dot {
  width: 11px;
  height: 11px;
  border-radius: 2px;
  border: 2px solid var(--surface);
  background: #918eab;
  transform: rotate(45deg);
}
.timeline-node.active .marker-dot {
  background: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-soft), 0 0 0 3px var(--accent);
}

.detached-step {
  position: absolute;
  top: 28px;
  transform: translateX(-50%);
  width: 18px;
  height: 18px;
  padding: 0;
  border-radius: 50%;
  border: 1px dashed #c08a38;
  background: #fff5e0;
  color: #8c590c;
  font-size: 10px;
  font-weight: 700;
  cursor: pointer;
  z-index: 3;
}

.node-collaborators {
  position: absolute;
  top: 42px;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  height: 15px;
  padding: 0 5px;
  gap: 3px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  box-shadow: 0 1px 3px rgba(38, 28, 20, 0.12);
  cursor: pointer;
  z-index: 5;
  transition: border-color 0.12s, box-shadow 0.12s;
}
.node-collaborators.align-start {
  transform: translateX(0);
}
.node-collaborators.align-end {
  transform: translateX(-100%);
}
.node-collaborators:hover,
.node-collaborators:focus-visible {
  border-color: var(--accent-border);
  box-shadow: 0 2px 6px rgba(38, 28, 20, 0.16);
  z-index: 9;
}
.collab-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.14);
}
.collab-more {
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  margin-left: 1px;
}
.collab-tooltip {
  position: absolute;
  bottom: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%);
  display: none;
  flex-direction: column;
  gap: 3px;
  min-width: max-content;
  max-width: 180px;
  padding: 5px 8px;
  border-radius: 8px;
  border: 1px solid var(--paper-border);
  background: var(--paper-bg-strong);
  backdrop-filter: var(--paper-blur);
  -webkit-backdrop-filter: var(--paper-blur);
  color: var(--text);
  font-size: 11px;
  line-height: 1.3;
  box-shadow: var(--paper-shadow-sm);
  pointer-events: none;
  z-index: 10;
}
.node-collaborators.align-start .collab-tooltip {
  left: 0;
  transform: none;
}
.node-collaborators.align-end .collab-tooltip {
  left: auto;
  right: 0;
  transform: none;
}
.node-collaborators:hover .collab-tooltip,
.node-collaborators:focus-visible .collab-tooltip {
  display: flex;
}
.collab-tooltip-item {
  display: flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.collab-tooltip-item i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
}

.scrub-banner {
  flex-wrap: wrap;
}
.scrub-hint {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.frame-inspector {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding-top: 5px;
  border-top: 1px dashed var(--border);
  min-width: 0;
}
.playback-caption {
  font-size: 13px;
}
.caption-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--accent);
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  flex: none;
}
.caption-title {
  flex: none;
  color: var(--accent-strong);
}
.caption-desc {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.step-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
  flex: none;
}
.step-title-input {
  flex: 1 1 120px;
  min-width: 80px;
  max-width: 240px;
  min-height: 28px;
  padding: 3px 8px;
  font-size: 12px;
}
.desc-toggle {
  position: relative;
  min-height: 28px;
  padding: 2px 7px;
  font-size: 12px;
  flex: none;
}
.desc-toggle.has-desc::after {
  content: "";
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  margin-left: 2px;
}
.frame-hint {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.time-field {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  font-size: 12px;
  flex: none;
}
.time-input {
  width: 78px;
  min-height: 28px;
  padding: 3px 6px;
  font-size: 12px;
  text-align: right;
}
.delete-frame {
  min-width: 28px;
  min-height: 28px;
  padding: 4px;
  color: var(--muted);
}
.delete-frame:hover:not(:disabled) {
  color: var(--danger);
  background: var(--danger-soft);
}
.step-desc-input {
  font-size: 12px;
  padding: 6px 8px;
}

.scrub-banner {
  flex-wrap: wrap;
}
.scrub-hint {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (max-width: 920px) {
  .timeline-card { transform: none !important; }
}
@media (max-width: 640px) {
  .timeline-card { padding: 8px 10px; border-radius: 14px; }
  .timeline-grip { display: none; }
  .step-pill-title, .caption-desc { display: none; }
  .step-pill { padding-right: 3px; }
  .frame-inspector { flex-wrap: wrap; }
  .time-field { margin-left: 0; }
}
@media (max-height: 500px) {
  .frame-inspector, .step-desc-input { display: none; }
}
</style>
