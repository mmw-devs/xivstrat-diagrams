<script setup lang="ts">
import type { SampledFrame, Scene } from "@xivstrat/diagram-core";
import { GRID_DIVISIONS } from "../gridSnap";
import type { TrailMode } from "../trails";
import ArenaBackdropCanvas from "./ArenaBackdropCanvas.vue";
import MotionTrailCanvas from "./MotionTrailCanvas.vue";
import SceneSvgStage from "./SceneSvgStage.vue";

withDefaults(
  defineProps<{
    scene: Scene;
    frame: SampledFrame;
    timeMs: number;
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
    showGrid: true,
    showSnapGrid: false,
    gridDivisions: GRID_DIVISIONS,
    trailMode: "off",
    selectedIds: () => [],
    primarySelectedId: "",
    zoom: 1,
  },
);
</script>

<template>
  <div class="stage-wrap scene-stage">
    <ArenaBackdropCanvas
      :arena="scene.arena"
      :show-grid="showGrid"
      :show-snap-grid="showSnapGrid"
      :grid-divisions="gridDivisions"
      :zoom="zoom"
    />
    <MotionTrailCanvas
      :scene="scene"
      :time-ms="timeMs"
      :mode="trailMode"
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
