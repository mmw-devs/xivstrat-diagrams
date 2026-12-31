<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useEditorContext } from "../composables/editorContext";
import { objectDisplay } from "../composables/editorLabels";
import type { TrailMode } from "../trails";
import UiIcon from "./UiIcon.vue";

const props = defineProps<{
  focused: boolean;
  grid: boolean;
  stepIndex: number;
  routing: boolean;
  trailMode: TrailMode;
}>();

const emit = defineEmits<{
  focusMode: [];
  toggleGrid: [];
  toggleSnap: [];
  cycleTrail: [];
  steps: [];
  jump: [index: number];
}>();

const trailLabel = computed(() => {
  if (props.trailMode === "selected") return "选中";
  if (props.trailMode === "all") return "全员";
  return "关";
});

const {
  previewing: showPlayer,
  steps,
  addNewStep,
  structureBusy,
  selectedObject,
  path,
  dragging,
  snapEnabled,
} = useEditorContext();

const stepBar = ref<HTMLElement>();

watch(
  () => props.stepIndex,
  () => {
    stepBar.value?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  },
  { flush: "post" },
);
</script>

<template>
  <div class="canvas-bar" :class="{ 'path-bar': routing }">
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
      <nav ref="stepBar" class="step-bar" aria-label="攻略步骤">
        <button v-for="(step, index) in steps" :key="step.id" type="button" class="jump"
          :aria-current="stepIndex === index ? 'step' : undefined"
          :title="step.title + ' · ' + step.atMs + ' ms' + (showPlayer ? '' : ' · 跳到最近关键帧')" @click="emit('jump', index)">
          <b>{{ index + 1 }}</b><span>{{ step.title }}</span>
        </button>
        <button v-if="!showPlayer" class="btn flat icon" title="添加步骤" aria-label="添加步骤" :disabled="structureBusy" @click="addNewStep(); emit('steps')">
          <UiIcon name="plus" />
        </button>
      </nav>
      <span class="spacer"></span>
      <button v-if="showPlayer" class="btn small primary" @click="showPlayer = false">返回编辑</button>
      <button v-else class="btn small path-entry" :disabled="!!path.unavailable || dragging"
        :title="path.unavailable || '绘制选中对象在两帧之间的移动路径'" @click="path.begin">
        <UiIcon name="route" :size="16" />绘制路径
      </button>
    </template>
    <button v-if="!showPlayer" class="btn small snap-toggle" aria-label="网格吸附" :aria-pressed="snapEnabled"
      :title="snapEnabled ? '已开启网格吸附，按住 Alt 可自由移动' : '吸附到最近的网格交点'" @click="emit('toggleSnap')">
      <UiIcon name="magnet" :size="16" />吸附
    </button>
    <button v-if="routing" class="btn small primary" title="结束路径编辑（Esc）" @click="path.finish"><UiIcon name="check" :size="15" />完成</button>
    <template v-else>
      <button class="btn small trail-toggle" aria-label="运动尾迹" :aria-pressed="trailMode !== 'off'"
        :title="`运动尾迹：${trailLabel}（点击切换：选中 / 全员 / 关）`" @click="emit('cycleTrail')">
        <UiIcon name="trail" :size="15" /><span class="trail-text">{{ trailLabel }}</span>
      </button>
      <button class="btn flat icon" :class="{ active: grid }" :aria-pressed="grid" title="切换辅助线" aria-label="辅助线" @click="emit('toggleGrid')">
        <UiIcon name="grid" :size="17" />
      </button>
      <button class="btn flat icon focus-btn" :aria-pressed="focused" title="切换专注模式" aria-label="专注模式" @click="emit('focusMode')">
        <UiIcon :name="focused ? 'shrink' : 'expand'" />
      </button>
    </template>
  </div>
</template>

<style scoped>
.canvas-bar, .step-bar, .jump { display: flex; align-items: center; }
.canvas-bar { flex: none; padding: 0 12px; gap: 4px; background: #f6f2e8; border-bottom: 1px solid var(--border); }
.step-bar { min-width: 0; overflow-x: auto; gap: 5px; scrollbar-width: thin; }
.jump { padding: 0 10px; height: 46px; border: 0; cursor: pointer; background: transparent; gap: 7px; flex: none; font-size: 13px; }
.jump span { max-width: 10em; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.jump b { display: grid; place-items: center; min-width: 20px; height: 20px; padding: 0 4px; background: #e6e2d8; color: #646061; border-radius: 5px; font: 600 12px "Segoe UI", sans-serif; }
.jump:hover { color: var(--accent); }
.jump[aria-current] { color: var(--accent-strong); font-weight: 600; box-shadow: inset 0 -3px var(--accent); }
.jump[aria-current] b { background: var(--accent); color: white; }
.snap-toggle, .trail-toggle { color: var(--muted); background: transparent; }
.snap-toggle[aria-pressed=true], .trail-toggle[aria-pressed=true] { color: var(--accent-strong); background: var(--accent-soft); border-color: var(--accent-border); font-weight: 600; }
.curve-active { color: var(--accent-strong); background: var(--accent-soft); font-weight: 600; }
.path-entry { color: var(--accent-strong); border-color: var(--accent-border); }
.path-bar { height: 47px; gap: 6px; }
.route-info { display: flex; gap: 8px; align-items: center; white-space: nowrap; font-size: 12px; color: var(--muted); margin-right: 8px; min-width: 0; }
.route-info b { font-size: 13px; color: var(--accent-strong); max-width: 10em; overflow: hidden; text-overflow: ellipsis; }
.path-tools { display: flex; padding: 2px; background: #e7e3d9; border-radius: 7px; }
.path-tools .btn[aria-pressed=true] { background: var(--surface); color: var(--accent-strong); font-weight: 600; box-shadow: 0 1px 3px #291e1821; }
@container (max-width: 570px) {
  .route-info { display: none; }
  .path-bar { gap: 2px; }
  .path-bar .btn { padding: 4px 6px; gap: 4px; }
  .trail-text { display: none; }
}
@container (max-width: 380px) {
  .path-bar .btn :deep(svg) { display: none; }
  .path-bar .btn { padding: 4px; }
}
@media (max-width: 920px) {
  .path-bar { height: 41px; }
  .focus-btn { display: none; }
  .canvas-bar { padding: 0 5px; }
  .jump { padding: 0 6px; height: 40px; }
}
</style>
