<script setup lang="ts">
import { computed, ref } from "vue";
import type { SampledFrame, Scene } from "@xivstrat/diagram-core";
import {
  DEFAULT_STAGE_THEME,
  resolveStageSurface,
  type StageTheme,
} from "../canvas/theme";
import { GRID_DIVISIONS } from "../gridSnap";
import type { TrailMode } from "../trails";
import ArenaBackdropCanvas from "./ArenaBackdropCanvas.vue";
import MotionTrailCanvas from "./MotionTrailCanvas.vue";
import SceneSvgStage from "./SceneSvgStage.vue";

const props = withDefaults(
  defineProps<{
    scene: Scene;
    frame: SampledFrame;
    timeMs: number;
    theme?: StageTheme;
    showGrid?: boolean;
    showSnapGrid?: boolean;
    gridDivisions?: number;
    trailMode?: TrailMode;
    selectedIds?: readonly string[];
    primarySelectedId?: string;
    activeWindowMs?: number;
    zoom?: number;
    ariaLabel?: string;
  }>(),
  {
    theme: DEFAULT_STAGE_THEME,
    showGrid: true,
    showSnapGrid: false,
    gridDivisions: GRID_DIVISIONS,
    trailMode: "off",
    selectedIds: () => [],
    primarySelectedId: "",
    zoom: 1,
  },
);

const hasBackgroundImage = ref(false);
const surface = computed(() => resolveStageSurface(props.theme, hasBackgroundImage.value));

function onBackgroundLoaded(loaded: boolean): void {
  hasBackgroundImage.value = loaded;
}
</script>

<template>
  <div class="stage-wrap scene-stage" :data-stage-surface="surface">
    <ArenaBackdropCanvas
      :arena="scene.arena"
      :theme="theme"
      :show-grid="showGrid"
      :show-snap-grid="showSnapGrid"
      :grid-divisions="gridDivisions"
      :zoom="zoom"
      @background-loaded="onBackgroundLoaded"
    />
    <MotionTrailCanvas
      :scene="scene"
      :time-ms="timeMs"
      :mode="trailMode"
      :surface="surface"
      :selected-ids="selectedIds"
      :active-window-ms="activeWindowMs"
      :zoom="zoom"
    />
    <SceneSvgStage
      :scene="scene"
      :frame="frame"
      :selected-ids="selectedIds"
      :primary-selected-id="primarySelectedId"
      :aria-label="ariaLabel"
    />
  </div>
</template>

<style scoped>
.scene-stage {
  position: relative;
  width: 100%;
  height: 100%;
}
</style>
