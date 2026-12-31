<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useEditorContext } from "../composables/editorContext";
import type { MemberInfo } from "../realtime";

const props = defineProps<{
  stageElement: HTMLElement | null;
  showPlayer: boolean;
  sameFrameEditors: MemberInfo[];
}>();

const { scene, canvasSvg, selectedKeyframeId } = useEditorContext();

function clampPercent(value: number, total: number): number {
  if (!(total > 0)) return 0;
  return Math.min(100, Math.max(0, (value / total) * 100));
}

const remoteCursors = computed(() => {
  const current = scene.value;
  if (!current) return [];
  return props.sameFrameEditors
    .filter((member) => member.cursor)
    .map((member) => ({
      clientId: member.clientId,
      name: member.name,
      color: member.color,
      left: `${clampPercent(member.cursor!.x, current.arena.width)}%`,
      top: `${clampPercent(member.cursor!.y, current.arena.height)}%`,
    }));
});

interface RemoteBox {
  key: string;
  name: string;
  color: string;
  left: string;
  top: string;
  width: string;
  height: string;
}

const remoteBoxes = ref<RemoteBox[]>([]);
const remoteSelectionSignature = computed(() =>
  props.sameFrameEditors
    .map((member) => `${member.clientId}:${member.selectedObjectIds.join(",")}`)
    .join("|"),
);

/** 选中框由 SVG 图元的实际包围盒换算成百分比，缩放画布不需要重算。 */
function refreshRemoteBoxes(): void {
  const stage = props.stageElement;
  const current = scene.value;
  const svg = stage?.querySelector("svg");
  if (!stage || !current || !svg || props.showPlayer) {
    remoteBoxes.value = [];
    return;
  }
  const boxes: RemoteBox[] = [];
  for (const member of props.sameFrameEditors) {
    for (const id of member.selectedObjectIds) {
      const group = svg.querySelector<SVGGElement>(`g[data-id="${CSS.escape(id)}"]`);
      if (!group) continue;
      let bbox: DOMRect;
      try {
        bbox = group.getBBox();
      } catch {
        continue;
      }
      const left = clampPercent(bbox.x, current.arena.width);
      const right = clampPercent(bbox.x + bbox.width, current.arena.width);
      const top = clampPercent(bbox.y, current.arena.height);
      const bottom = clampPercent(bbox.y + bbox.height, current.arena.height);
      if (right <= left || bottom <= top) continue;
      boxes.push({
        key: `${member.clientId}:${id}`,
        name: member.name,
        color: member.color,
        left: `${left}%`,
        top: `${top}%`,
        width: `${right - left}%`,
        height: `${bottom - top}%`,
      });
    }
  }
  remoteBoxes.value = boxes;
}

watch(
  [canvasSvg, selectedKeyframeId, remoteSelectionSignature, () => props.showPlayer, () => props.stageElement],
  async () => {
    await nextTick();
    refreshRemoteBoxes();
  },
  { immediate: true, flush: "post" },
);
</script>

<template>
  <div class="remote-layer" aria-hidden="true">
    <div
      v-for="box in remoteBoxes"
      :key="box.key"
      class="remote-selection"
      :style="{
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        borderColor: box.color,
      }"
    >
      <span class="remote-selection-name" :style="{ backgroundColor: box.color }">{{ box.name }}</span>
    </div>
    <div
      v-for="cursor in remoteCursors"
      :key="cursor.clientId"
      class="remote-cursor"
      :style="{ left: cursor.left, top: cursor.top }"
    >
      <svg class="remote-cursor-arrow" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path
          d="M1 1l5.2 12.6 1.9-5.1 5.1-1.9z"
          :fill="cursor.color"
          stroke="#ffffff"
          stroke-width="1"
        ></path>
      </svg>
      <span class="remote-cursor-name" :style="{ backgroundColor: cursor.color }">{{ cursor.name }}</span>
    </div>
  </div>
</template>

<style scoped>
.remote-layer { position: absolute; inset: 1px; pointer-events: none; overflow: hidden; border-radius: 11px; }
.remote-selection { position: absolute; border: 2px dashed; border-radius: 4px; box-sizing: border-box; }
.remote-selection-name { position: absolute; left: -2px; top: -20px; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 6px; border-radius: 4px 4px 4px 0; color: #fff; font-size: 11px; line-height: 16px; }
.remote-cursor { position: absolute; width: 0; height: 0; }
.remote-cursor-arrow { position: absolute; left: -1px; top: -1px; filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.25)); }
.remote-cursor-name { position: absolute; left: 13px; top: 14px; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 6px; border-radius: 4px 4px 4px 0; color: #fff; font-size: 11px; line-height: 16px; }
</style>
