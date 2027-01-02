<script setup lang="ts">
import RemotePresenceLayer from "../components/RemotePresenceLayer.vue";
import type { MemberInfo } from "../realtime";

const props = withDefaults(
  defineProps<{
    stageAreaElement: HTMLElement | null;
    stageElement: HTMLElement | null;
    showPlayer: boolean;
    sameFrameEditors: MemberInfo[];
    showCursorTrails?: boolean;
    zoom?: number;
    panX?: number;
    panY?: number;
  }>(),
  {
    showCursorTrails: true,
    zoom: 1,
    panX: 0,
    panY: 0,
  },
);
</script>

<template>
  <RemotePresenceLayer v-bind="props" />
</template>
