<script setup lang="ts">
import { computed } from "vue";
import {
  effectiveLayer,
  renderObjectLocalSvg,
  type SampledFrame,
  type Scene,
} from "@xivstrat/diagram-core";
import { resolveActorIconUrls } from "../assets";

const props = withDefaults(
  defineProps<{
    scene: Scene;
    frame: SampledFrame;
    selectedIds?: readonly string[];
    primarySelectedId?: string;
    ariaLabel?: string;
  }>(),
  {
    selectedIds: () => [],
    primarySelectedId: "",
  },
);

const selectedSet = computed(() => new Set(props.selectedIds));

// 仅在对象定义或图标加载状态变化时重建对象局部 SVG，播放时只更新 transform/显隐。
const orderedObjects = computed(() =>
  props.scene.objects
    .map((object, index) => ({ object, index }))
    .sort((a, b) => effectiveLayer(a.object) - effectiveLayer(b.object) || a.index - b.index)
    .map(({ object }) => ({
      object,
      parts: renderObjectLocalSvg(object, { roleIconUrls: resolveActorIconUrls }),
    })),
);

function poseTransform(objectId: string): string {
  const pose = props.frame.poses[objectId];
  if (!pose) return "";
  return `translate(${round3(pose.x)} ${round3(pose.y)})`;
}

function rotationTransform(objectId: string): string | undefined {
  const rotation = props.frame.poses[objectId]?.rotation ?? 0;
  if (!rotation) return undefined;
  return `rotate(${round3(rotation)})`;
}

function round3(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}
</script>

<template>
  <svg
    class="scene-svg"
    xmlns="http://www.w3.org/2000/svg"
    :viewBox="`0 0 ${scene.arena.width} ${scene.arena.height}`"
    role="img"
    :aria-label="ariaLabel ?? scene.title ?? '站位图'"
    style="font-family: 'Noto Sans SC', 'Microsoft YaHei', sans-serif"
  >
    <!-- 外层 <g data-id> 不带 SVG transform，确保拖拽 style.transform 与 getBBox 协作选框坐标一致 -->
    <g
      v-for="entry in orderedObjects"
      :key="entry.object.id"
      :data-id="entry.object.id"
      :class="{
        'is-selected': selectedSet.has(entry.object.id),
        'is-primary': entry.object.id === primarySelectedId && selectedIds.length > 1,
        'is-locked': !!entry.object.locked,
      }"
      :style="{ display: frame.poses[entry.object.id]?.visible ? undefined : 'none' }"
    >
      <g :transform="poseTransform(entry.object.id)">
        <g
          v-if="entry.parts.rotatableSvg"
          :transform="rotationTransform(entry.object.id)"
          v-html="entry.parts.rotatableSvg"
        />
        <g v-if="entry.parts.uprightSvg" v-html="entry.parts.uprightSvg" />
      </g>
    </g>
  </svg>
</template>

<style scoped>
.scene-svg {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
}
</style>
