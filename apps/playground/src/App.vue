<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import {
  getSceneDuration,
  renderSceneSvg,
  sampleScene,
  validateScene,
  type Scene,
} from "@xivstrat/diagram-core";
import rawScene from "../../../examples/swap.scene.json";

const validation = validateScene(rawScene);
const scene: Scene | null = validation.ok ? validation.scene : null;
const issues = validation.ok ? [] : validation.issues;

const steps = scene?.steps ?? [];
const duration = scene ? getSceneDuration(scene) : 0;
const timeMs = ref(steps[0]?.atMs ?? 0);
const playing = ref(false);

const frame = computed(() => (scene ? sampleScene(scene, timeMs.value) : null));
const svg = computed(() => (scene ? renderSceneSvg(scene, timeMs.value) : ""));
const activeStepIndex = computed(() => frame.value?.stepIndex ?? -1);
const activeStep = computed(() =>
  activeStepIndex.value >= 0 ? (steps[activeStepIndex.value] ?? null) : null,
);
const prevDisabled = computed(() => !scene || steps.length === 0 || timeMs.value <= 0);
const nextDisabled = computed(
  () => !scene || steps.length === 0 || activeStepIndex.value >= steps.length - 1,
);

let raf = 0;
let lastTick = 0;

function formatTime(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}

function pause(): void {
  playing.value = false;
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

function seek(ms: number): void {
  pause();
  timeMs.value = Math.min(duration, Math.max(0, ms));
}

function tick(now: number): void {
  if (!playing.value || !scene) return;
  if (lastTick !== 0) {
    const next = timeMs.value + (now - lastTick);
    if (next >= duration) {
      timeMs.value = duration;
      playing.value = false;
      raf = 0;
      return;
    }
    timeMs.value = next;
  }
  lastTick = now;
  raf = requestAnimationFrame(tick);
}

function play(): void {
  if (!scene) return;
  if (timeMs.value >= duration) timeMs.value = steps[0]?.atMs ?? 0;
  playing.value = true;
  lastTick = 0;
  raf = requestAnimationFrame(tick);
}

function togglePlay(): void {
  if (playing.value) pause();
  else play();
}

function stepTo(index: number): void {
  if (steps.length === 0) return;
  const clamped = Math.min(steps.length - 1, Math.max(0, index));
  const step = steps[clamped];
  if (step) seek(step.atMs);
}

function goPrev(): void {
  const index = activeStepIndex.value;
  if (index < 0) return;
  const step = steps[index];
  if (step && timeMs.value - step.atMs > 1) seek(step.atMs);
  else stepTo(index - 1);
}

function goNext(): void {
  if (activeStepIndex.value < 0) return;
  stepTo(activeStepIndex.value + 1);
}

function onSlider(event: Event): void {
  const target = event.target as HTMLInputElement;
  seek(Number(target.value));
}

function onVisibilityChange(): void {
  if (document.hidden) pause();
}

onMounted(() => {
  document.addEventListener("visibilitychange", onVisibilityChange);
});

onBeforeUnmount(() => {
  pause();
  document.removeEventListener("visibilitychange", onVisibilityChange);
});
</script>

<template>
  <div class="app">
    <header class="masthead">
      <p class="eyebrow">xivstrat-diagrams · 示例数据</p>
      <h1>动态站位图播放器</h1>
      <p class="lede">
        读取一份场景 JSON，按时间采样成画面。跳步骤就是直接采样那一步的时刻，不经过中间过程。
      </p>
    </header>

    <main v-if="!scene" class="invalid" role="alert">
      <h2>场景没有通过校验</h2>
      <ul>
        <li v-for="issue in issues" :key="`${issue.code}:${issue.path ?? ''}`">
          {{ issue.message }}
        </li>
      </ul>
    </main>

    <main v-else class="layout">
      <section class="stage-panel" aria-label="动画画面">
        <div class="stage" v-html="svg" />

        <div class="progress">
          <input
            class="slider"
            type="range"
            min="0"
            :max="duration"
            step="10"
            :value="timeMs"
            aria-label="时间轴"
            @input="onSlider"
          />
          <div class="progress-meta">
            <span>{{ formatTime(timeMs) }} / {{ formatTime(duration) }}</span>
            <span v-if="activeStep">
              步骤 {{ activeStepIndex + 1 }} / {{ steps.length }}
            </span>
            <span v-else>无步骤</span>
          </div>
        </div>

        <div class="transport">
          <button class="ghost" type="button" :disabled="prevDisabled" @click="goPrev">
            ← 上一步
          </button>
          <button class="primary" type="button" @click="togglePlay">
            {{ playing ? "暂停" : "播放" }}
          </button>
          <button class="ghost" type="button" :disabled="nextDisabled" @click="goNext">
            下一步 →
          </button>
        </div>
      </section>

      <aside class="steps-panel">
        <div v-if="activeStep" class="step-card">
          <p class="step-kicker">{{ activeStep.id }} · {{ formatTime(activeStep.atMs) }}</p>
          <h2>{{ activeStep.title }}</h2>
          <p v-if="activeStep.description" class="step-note">{{ activeStep.description }}</p>
        </div>

        <ol class="steps">
          <li v-for="(step, index) in steps" :key="step.id">
            <button
              type="button"
              class="step-button"
              :class="{ active: index === activeStepIndex }"
              :aria-current="index === activeStepIndex ? 'step' : undefined"
              @click="seek(step.atMs)"
            >
              <span class="step-index">{{ String(index + 1).padStart(2, "0") }}</span>
              <span class="step-body">
                <span class="step-title">{{ step.title }}</span>
                <span class="step-time">{{ formatTime(step.atMs) }}</span>
              </span>
            </button>
          </li>
        </ol>

        <p class="footnote">
          这是移植自旧原型的换边示例：8 名角色和 1 个圆形危险区，用来验证校验、采样与跳转，不是星轨链的正式图。
        </p>
      </aside>
    </main>
  </div>
</template>
