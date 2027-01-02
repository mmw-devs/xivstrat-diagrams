<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Scene } from "@xivstrat/diagram-core";
import { findActiveStepIndex, getSceneDuration, sampleScene } from "@xivstrat/diagram-core";
import type { TrailMode } from "../trails";
import SceneStage from "./SceneStage.vue";
import UiIcon from "./UiIcon.vue";

const props = withDefaults(defineProps<{
  scene: Scene | null;
  showSteps?: boolean;
  initialTimeMs?: number;
}>(), { showSteps: true, initialTimeMs: 0 });

const duration = computed(() => props.scene ? getSceneDuration(props.scene) : 0);
const timeMs = ref(Math.min(duration.value, Math.max(0, props.initialTimeMs)));
const playing = ref(false);
const speed = ref(1);
const loop = ref(false);
const isFullscreen = ref(false);
const rootRef = ref<HTMLElement | null>(null);
const stepBar = ref<HTMLElement | null>(null);
const SPEEDS = [0.5, 1, 1.5, 2];
let raf = 0;
let lastTick = 0;

// 策略 A：播放器默认显示全员短拖尾，可切换为全时段或关闭。
const trailMode = ref<TrailMode>("active");
const trailLabel = computed(() => {
  if (trailMode.value === "active") return "尾迹：拖尾";
  if (trailMode.value === "all") return "尾迹：全程";
  return "尾迹：关闭";
});

function cycleTrailMode(): void {
  if (trailMode.value === "active") trailMode.value = "all";
  else if (trailMode.value === "all") trailMode.value = "off";
  else trailMode.value = "active";
}

const frame = computed(() => {
  if (!props.scene) return null;
  return sampleScene(props.scene, timeMs.value);
});

const steps = computed(() => props.scene?.steps ?? []);
const activeStepIndex = computed(() => props.scene ? findActiveStepIndex(props.scene, timeMs.value) : -1);
const activeStep = computed(() => steps.value[activeStepIndex.value]);

function formatTime(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}

function stop(): void {
  playing.value = false;
  cancelAnimationFrame(raf);
}

function tick(now: number): void {
  if (!playing.value) return;
  const next = timeMs.value + Math.min(100, now - lastTick) * speed.value;
  lastTick = now;
  if (next >= duration.value && (!loop.value || !duration.value)) {
    timeMs.value = duration.value;
    stop();
    return;
  }
  timeMs.value = next % duration.value;
  raf = requestAnimationFrame(tick);
}

function togglePlay(): void {
  if (!duration.value) return;
  if (playing.value) {
    stop();
    return;
  }
  if (timeMs.value >= duration.value) timeMs.value = 0;
  playing.value = true;
  lastTick = performance.now();
  raf = requestAnimationFrame(tick);
}

function seekTo(value: number): void {
  stop();
  timeMs.value = Math.min(duration.value, Math.max(0, value));
}

function jumpToStep(index: number): void {
  const step = steps.value[index];
  if (step) seekTo(step.atMs);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  if (event.key === " " && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault();
    togglePlay();
  } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    jumpToStep(activeStepIndex.value + (event.key === "ArrowLeft" ? -1 : 1));
  }
}

async function toggleFullscreen(): Promise<void> {
  const element = rootRef.value;
  if (!element) return;
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await element.requestFullscreen();
  } catch {
    // 浏览器不允许全屏时保持窗口内播放。
  }
}

function onFullscreenChange(): void {
  isFullscreen.value = document.fullscreenElement === rootRef.value;
}

onMounted(() => document.addEventListener("fullscreenchange", onFullscreenChange));

watch(duration, (next) => {
  // 实时修改可以缩短时间轴，保持进度在有效范围内。
  if (!next) stop();
  if (timeMs.value > next) timeMs.value = next;
});

watch([stepBar, activeStepIndex], () => {
  const bar = stepBar.value;
  const item = bar?.querySelector<HTMLElement>(".active");
  if (!bar || !item) return;
  const left = item.offsetLeft;
  const right = left + item.offsetWidth;
  if (left < bar.scrollLeft) bar.scrollLeft = left;
  else if (right > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = right - bar.clientWidth;
}, { flush: "post" });

onBeforeUnmount(() => {
  document.removeEventListener("fullscreenchange", onFullscreenChange);
  stop();
});

defineExpose({
  focus: () => rootRef.value?.focus({ preventScroll: true }),
  togglePlay,
  jumpToStep,
  activeStepIndex,
  timeMs,
  trailMode,
});
</script>

<template>
  <section
    ref="rootRef"
    class="player"
    tabindex="0"
    aria-label="站位图播放器，空格播放或暂停，左右方向键切换步骤"
    @keydown.stop="onKeydown"
  >
    <template v-if="scene">
      <nav
        v-if="(showSteps || isFullscreen) && steps.length"
        ref="stepBar"
        class="step-list"
        aria-label="攻略步骤"
      >
        <button
          v-for="(step, index) in steps"
          :key="step.id"
          type="button"
          class="step-chip"
          :class="{ active: index === activeStepIndex }"
          :aria-current="index === activeStepIndex ? 'step' : undefined"
          :title="`${step.title} · ${step.atMs} ms`"
          @click="jumpToStep(index)"
        >
          <span class="step-index">{{ index + 1 }}</span>
          <span class="step-title">{{ step.title }}</span>
        </button>
      </nav>

      <div class="player-stage">
        <div class="stage-slot" :style="{ '--ratio': scene.arena.width / scene.arena.height }">
          <SceneStage
            v-if="frame"
            :scene="scene"
            :frame="frame"
            :time-ms="timeMs"
            :trail-mode="trailMode"
            :aria-label="scene.title ?? '站位图'"
          />
        </div>
      </div>
      <p v-if="isFullscreen && activeStep?.description" class="step-desc">{{ activeStep.description }}</p>

      <div class="controls">
        <div class="transport">
          <button class="btn" type="button" aria-label="回到开头" title="回到开头" @click="seekTo(0)">
            <UiIcon name="restart" />
          </button>
          <button
            class="btn" type="button" aria-label="上一步" title="上一步 (←)"
            :disabled="activeStepIndex <= 0" @click="jumpToStep(activeStepIndex - 1)"
          ><UiIcon name="previous" /></button>
          <button
            class="btn primary" type="button" :disabled="!duration"
            :aria-label="playing ? '暂停' : '播放'" :title="playing ? '暂停 (空格)' : '播放 (空格)'"
            @click="togglePlay"
          ><UiIcon :name="playing ? 'pause' : 'play'" :size="18" /></button>
          <button
            class="btn" type="button" aria-label="下一步" title="下一步 (→)"
            :disabled="activeStepIndex >= steps.length - 1" @click="jumpToStep(activeStepIndex + 1)"
          ><UiIcon name="next" /></button>
        </div>
        <div class="progress">
          <span class="mono time">{{ formatTime(timeMs) }}</span>
          <input
            class="timeline"
            type="range"
            min="0"
            :max="Math.max(1, duration)"
            :disabled="!duration"
            step="1"
            :value="timeMs"
            aria-label="时间轴"
            :aria-valuetext="formatTime(timeMs)"
            @input="seekTo(Number(($event.target as HTMLInputElement).value))"
          />
          <span class="mono time">{{ formatTime(duration) }}</span>
        </div>
        <div class="play-options">
          <select v-model.number="speed" class="input small" title="播放速度" aria-label="播放速度">
            <option v-for="item in SPEEDS" :key="item" :value="item">{{ item }}×</option>
          </select>
          <button
            class="btn" type="button" :aria-pressed="trailMode !== 'off'" :aria-label="trailLabel"
            :title="`${trailLabel}（点击切换：拖尾 / 全程 / 关闭）`" @click="cycleTrailMode"
          ><UiIcon name="trail" /></button>
          <button
            class="btn" type="button" :aria-pressed="loop" aria-label="循环播放"
            :title="loop ? '关闭循环' : '循环播放'" @click="loop = !loop"
          ><UiIcon name="loop" /></button>
          <button
            class="btn" type="button" :aria-label="isFullscreen ? '退出全屏' : '全屏'"
            :title="isFullscreen ? '退出全屏' : '全屏'" @click="toggleFullscreen"
          ><UiIcon :name="isFullscreen ? 'shrink' : 'expand'" /></button>
        </div>
      </div>
    </template>
    <p v-else class="muted stage-empty" role="status">正在读取场景…</p>
  </section>
</template>

<style scoped>
.player {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  flex: 1 1 0;
  container-type: inline-size;
  background: var(--bg);
  outline: none;
}
.player:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.player:fullscreen { width: 100%; height: 100%; }
.player-stage {
  flex: 1 1 0;
  min-height: 0;
  margin: clamp(10px, 3cqw, 26px);
  display: grid;
  place-items: center;
  container-type: size;
}
.stage-slot {
  width: min(100cqw, calc(100cqh * var(--ratio)));
  aspect-ratio: var(--ratio);
}
.stage-empty { margin: auto; }
.controls, .transport, .play-options, .progress { display: flex; align-items: center; }
.controls {
  flex: none;
  justify-content: space-between;
  padding: 10px 14px;
  gap: 14px;
  background: var(--surface);
  border-top: 1px solid var(--border);
}
.transport, .play-options { gap: 4px; }
.controls .btn { width: 34px; height: 34px; padding: 0; }
.controls .btn:not(.primary) { background: transparent; border-color: transparent; }
.controls .btn:not(.primary):hover:not(:disabled) { background: var(--surface-soft); border-color: var(--border); }
.controls .btn[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent-strong); }
.controls .input { font-variant-numeric: tabular-nums; height: 34px; }
.progress { flex: 1; gap: 10px; }
.time { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.time:first-child { color: var(--text); }
.timeline { flex: 1; min-width: 0; width: 100%; height: 24px; accent-color: var(--accent); margin: 0; cursor: pointer; }
.step-list {
  position: relative;
  display: flex;
  flex: none;
  overflow-x: auto;
  gap: 6px;
  padding: 0 12px;
  background: var(--surface-soft);
  border-bottom: 1px solid var(--border);
}
.step-chip {
  display: flex;
  flex: none;
  align-items: center;
  gap: 7px;
  position: relative;
  max-width: min(200px, 80%);
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 11px 8px;
  font-size: 13px;
  color: var(--muted);
}
.step-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.step-index { font-size: 12px; font-weight: 600; }
.step-chip:hover, .step-chip.active { color: var(--accent-strong); }
.step-chip.active { font-weight: 600; }
.step-chip.active::after { content: ""; position: absolute; inset: auto 6px 0; height: 3px; background: var(--accent); }
.step-chip:focus-visible { outline: 2px solid var(--accent); outline-offset: -3px; }
.step-desc { overflow: auto; max-height: 15dvh; font-size: 14px; text-align: center; padding: 0 12px 10px; white-space: pre-wrap; overflow-wrap: anywhere; }

@container (max-width: 590px) {
  .controls { flex-wrap: wrap; gap: 5px; padding: 6px 10px 10px; }
  .progress { order: -1; flex: 0 0 100%; }
}
@container (max-width: 345px) {
  .controls .btn { width: 30px; }
  .transport, .play-options { gap: 2px; }
}
</style>
