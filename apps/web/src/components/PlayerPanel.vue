<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Scene } from "@xivstrat/diagram-core";
import { findActiveStepIndex, getSceneDuration, renderSceneSvg } from "@xivstrat/diagram-core";
import { resolveActorIconUrls } from "../assets";

const props = withDefaults(defineProps<{ scene: Scene | null; showSteps?: boolean }>(), {
  showSteps: true,
});

const timeMs = ref(0);
const playing = ref(false);
const speed = ref(1);
const loop = ref(false);
const isFullscreen = ref(false);
const rootRef = ref<HTMLElement | null>(null);
const SPEEDS = [0.5, 1, 1.5, 2];
let raf = 0;
let lastTick = 0;

const duration = computed(() => (props.scene ? getSceneDuration(props.scene) : 0));

const svg = computed(() => {
  if (!props.scene) return "";
  return renderSceneSvg(props.scene, timeMs.value, {
    ariaLabel: props.scene.title ?? "站位图",
    roleIconUrls: resolveActorIconUrls,
  });
});

const sortedSteps = computed(() => {
  const steps = props.scene?.steps ?? [];
  return steps
    .map((step, index) => ({ step, index }))
    .sort((a, b) => a.step.atMs - b.step.atMs || a.index - b.index)
    .map((entry) => entry.step);
});

const activeStepIndex = computed(() => {
  if (!props.scene) return -1;
  return findActiveStepIndex(props.scene, timeMs.value);
});

const activeStep = computed(() => {
  if (!props.scene || activeStepIndex.value < 0) return null;
  return props.scene.steps![activeStepIndex.value] ?? null;
});

function formatTime(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const seconds = Math.floor(total / 1000);
  const tenths = Math.floor((total % 1000) / 100);
  return `${seconds}.${tenths}s`;
}

function stop(): void {
  playing.value = false;
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

function tick(now: number): void {
  if (!playing.value) return;
  const delta = Math.min(100, now - lastTick);
  lastTick = now;
  const next = timeMs.value + delta * speed.value;
  if (next >= duration.value) {
    if (loop.value && duration.value > 0) {
      timeMs.value = next % duration.value;
      lastTick = now;
      raf = requestAnimationFrame(tick);
      return;
    }
    timeMs.value = duration.value;
    stop();
    return;
  }
  timeMs.value = next;
  raf = requestAnimationFrame(tick);
}

function togglePlay(): void {
  if (!props.scene) return;
  if (playing.value) {
    stop();
    return;
  }
  if (timeMs.value >= duration.value) timeMs.value = 0;
  playing.value = true;
  lastTick = performance.now();
  raf = requestAnimationFrame(tick);
}

function restart(): void {
  stop();
  timeMs.value = 0;
}

function seekTo(value: number): void {
  stop();
  timeMs.value = Math.min(duration.value, Math.max(0, value));
}

function jumpToStep(index: number): void {
  const step = sortedSteps.value[index];
  if (!step) return;
  seekTo(step.atMs);
}

function stepPrev(): void {
  const target = Math.max(0, activeStepIndex.value <= 0 ? 0 : activeStepIndex.value - 1);
  jumpToStep(target);
}

function stepNext(): void {
  if (sortedSteps.value.length === 0) return;
  const target =
    activeStepIndex.value < 0
      ? 0
      : Math.min(sortedSteps.value.length - 1, activeStepIndex.value + 1);
  jumpToStep(target);
}

function onSpeedChange(event: Event): void {
  const value = Number((event.target as HTMLSelectElement).value);
  speed.value = Number.isFinite(value) && value > 0 ? value : 1;
}

function onLoopChange(event: Event): void {
  loop.value = (event.target as HTMLInputElement).checked;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === " ") {
    event.preventDefault();
    togglePlay();
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    stepPrev();
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    stepNext();
  }
}

async function toggleFullscreen(): Promise<void> {
  const element = rootRef.value;
  if (!element) return;
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await element.requestFullscreen();
  } catch {
    // 浏览器不允许全屏时保持窗口内播放
  }
}

function onFullscreenChange(): void {
  isFullscreen.value = document.fullscreenElement === rootRef.value;
}

onMounted(() => document.addEventListener("fullscreenchange", onFullscreenChange));

watch(
  () => props.scene,
  (scene) => {
    // 实时预览里场景会随别人编辑更新：保留当前播放时间，只在新总时长变短时收紧。
    if (!scene) {
      stop();
      timeMs.value = 0;
      return;
    }
    if (timeMs.value > getSceneDuration(scene)) timeMs.value = getSceneDuration(scene);
  },
);

watch(duration, (next) => {
  if (timeMs.value > next) timeMs.value = next;
});

onBeforeUnmount(() => {
  document.removeEventListener("fullscreenchange", onFullscreenChange);
  stop();
});
</script>

<template>
  <div
    ref="rootRef"
    class="player"
    tabindex="0"
    aria-label="播放器（聚焦后可用空格播放/暂停、左右方向键切换步骤）"
    @keydown.stop="onKeydown"
  >
    <div v-if="scene" class="stage-wrap" v-html="svg"></div>
    <div v-else class="stage-empty">还没有可播放的场景</div>

    <div v-if="scene" class="controls">
      <button class="btn primary" type="button" @click="togglePlay">{{ playing ? "暂停" : "播放" }}</button>
      <button class="btn" type="button" @click="restart">回到开头</button>
      <button
        class="btn"
        type="button"
        :disabled="sortedSteps.length === 0"
        title="上一步（方向键 ←）"
        @click="stepPrev"
      >上一步</button>
      <button
        class="btn"
        type="button"
        :disabled="sortedSteps.length === 0"
        title="下一步（方向键 →）"
        @click="stepNext"
      >下一步</button>
      <label class="speed-label">
        速度
        <select class="input small" :value="speed" aria-label="播放速度" @change="onSpeedChange">
          <option v-for="item in SPEEDS" :key="item" :value="item">{{ item }}×</option>
        </select>
      </label>
      <label class="loop-label">
        <input type="checkbox" :checked="loop" @change="onLoopChange" />
        循环
      </label>
      <button class="btn" type="button" @click="toggleFullscreen">
        {{ isFullscreen ? "退出全屏" : "全屏" }}
      </button>
      <span class="mono time">{{ formatTime(timeMs) }} / {{ formatTime(duration) }}</span>
      <input
        class="timeline"
        type="range"
        min="0"
        :max="Math.max(1, duration)"
        step="10"
        :value="timeMs"
        aria-label="时间轴"
        @input="seekTo(Number(($event.target as HTMLInputElement).value))"
      />
    </div>

    <div v-if="showSteps && scene" class="steps">
      <div class="steps-head">
        <span class="muted">步骤（共 {{ sortedSteps.length }} 步）</span>
        <span v-if="activeStep" class="muted">当前：{{ activeStep.title }}</span>
      </div>
      <div class="step-list">
        <button
          v-for="(step, index) in sortedSteps"
          :key="step.id"
          type="button"
          class="step-chip"
          :class="{ active: index === activeStepIndex }"
          @click="jumpToStep(index)"
        >
          <span class="step-index">{{ index + 1 }}</span>
          <span>{{ step.title }}</span>
          <span class="muted">{{ formatTime(step.atMs) }}</span>
        </button>
      </div>
      <p v-if="activeStep?.description" class="step-desc">{{ activeStep.description }}</p>
    </div>
    <p class="muted player-hint">点击播放器后可按空格播放/暂停，或用 ← / → 在上一步、下一步之间切换。</p>
  </div>
</template>

<style scoped>
.player { display: flex; flex-direction: column; gap: 12px; outline: none; }
.player:focus-visible { box-shadow: 0 0 0 2px var(--accent); border-radius: 8px; }
.player:fullscreen { padding: 20px; background: var(--bg, #ffffff); overflow: auto; gap: 16px; }
.player:fullscreen .stage-wrap { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 0; }
.player:fullscreen .stage-wrap :deep(svg) { max-height: calc(100vh - 150px); width: auto; max-width: 100%; }
.speed-label, .loop-label { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--muted); }
.speed-label select { padding: 3px 4px; font-size: 12px; }
.player-hint { font-size: 11px; margin: 0; }
.stage-empty { border: 1px dashed var(--border); border-radius: 12px; padding: 60px 20px; text-align: center; color: var(--muted); }
.controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.time { font-size: 12px; color: var(--muted); min-width: 94px; text-align: center; }
.timeline { flex: 1 1 160px; min-width: 120px; accent-color: var(--accent); }
.steps { border-top: 1px solid var(--border); padding-top: 10px; }
.steps-head { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
.step-list { display: flex; gap: 6px; flex-wrap: wrap; }
.step-chip { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--border); background: var(--surface); border-radius: 999px; padding: 4px 10px 4px 4px; font-size: 12px; cursor: pointer; }
.step-chip:hover { border-color: #9db4d6; }
.step-chip.active { border-color: var(--accent); background: #eef4ff; color: #174ea6; }
.step-index { width: 18px; height: 18px; border-radius: 50%; background: #dce6f7; color: #1f4fb5; font-size: 11px; display: inline-flex; align-items: center; justify-content: center; }
.step-chip.active .step-index { background: var(--accent); color: #fff; }
.step-desc { margin-top: 8px; font-size: 13px; color: #394655; background: var(--surface-soft); border-radius: 8px; padding: 8px 10px; }
</style>
