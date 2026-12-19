<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import type { Scene } from "@xivstrat/diagram-core";
import { findActiveStepIndex, getSceneDuration, renderSceneSvg } from "@xivstrat/diagram-core";

const props = withDefaults(defineProps<{ scene: Scene | null; showSteps?: boolean }>(), {
  showSteps: true,
});

const timeMs = ref(0);
const playing = ref(false);
let raf = 0;
let lastTick = 0;

const duration = computed(() => (props.scene ? getSceneDuration(props.scene) : 0));

const svg = computed(() => {
  if (!props.scene) return "";
  return renderSceneSvg(props.scene, timeMs.value, { ariaLabel: props.scene.title ?? "站位图" });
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
  const next = timeMs.value + delta;
  if (next >= duration.value) {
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

onBeforeUnmount(stop);
</script>

<template>
  <div class="player">
    <div v-if="scene" class="stage-wrap" v-html="svg"></div>
    <div v-else class="stage-empty">还没有可播放的场景</div>

    <div v-if="scene" class="controls">
      <button class="btn primary" type="button" @click="togglePlay">{{ playing ? "暂停" : "播放" }}</button>
      <button class="btn" type="button" @click="restart">回到开头</button>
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
  </div>
</template>

<style scoped>
.player { display: flex; flex-direction: column; gap: 12px; }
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
