<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useEditorContext } from "../composables/editorContext";
import TimelinePanel from "./TimelinePanel.vue";
import PlayerPanel from "./PlayerPanel.vue";
import { ASSET_MIME } from "../assetDrag";
import { clamp } from "../composables/utils";

const editor = useEditorContext();
const {
  scene,
  selectedKeyframeId,
  selectedKeyframe,
  canvasSvg,
  selectedObjectIds,
  members,
  room,
  dragging,
  marqueeRect,
  previewOffset,
  canDrag,
  addObjectAt,
  onCanvasPointerDown,
  onCanvasPointerMove,
  onCanvasPointerUp,
  onCanvasPointerLeave,
} = editor;

const stageRef = ref<HTMLElement | null>(null);
const showPlayer = ref(false);
const assetDragOver = ref(false);

const selfClientId = computed(() => room.value?.doc.clientID ?? -1);

/** 场地宽高比，用来在编辑区可用空间内等比缩放画布。 */
const arenaRatio = computed(() => {
  const arena = scene.value?.arena;
  if (!arena || arena.width <= 0 || arena.height <= 0) return 1;
  return arena.width / arena.height;
});

/** 与本地停在同一个关键帧的编辑者，才渲染他们的光标和选中框。 */
const sameFrameEditors = computed(() => {
  const current = selectedKeyframeId.value;
  if (!current) return [];
  return members.value.filter(
    (member) =>
      member.clientId !== selfClientId.value &&
      member.role === "editor" &&
      member.keyframeId === current,
  );
});

function clampPercent(value: number, total: number): number {
  if (!(total > 0)) return 0;
  return Math.min(100, Math.max(0, (value / total) * 100));
}

const remoteCursors = computed(() => {
  const current = scene.value;
  if (!current) return [];
  return sameFrameEditors.value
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
  sameFrameEditors.value
    .map((member) => `${member.clientId}:${member.selectedObjectIds.join(",")}`)
    .join("|"),
);

/** 选中框由 SVG 图元的实际包围盒换算成百分比，缩放画布不需要重算。 */
function refreshRemoteBoxes(): void {
  const stage = stageRef.value;
  const current = scene.value;
  const svg = stage?.querySelector("svg");
  if (!stage || !current || !svg || showPlayer.value) {
    remoteBoxes.value = [];
    return;
  }
  const boxes: RemoteBox[] = [];
  for (const member of sameFrameEditors.value) {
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

function onAssetDragOver(event: DragEvent): void {
  if (!event.dataTransfer?.types.includes(ASSET_MIME)) return;
  event.dataTransfer.dropEffect = "copy";
  assetDragOver.value = true;
}

async function onAssetDrop(event: DragEvent): Promise<void> {
  assetDragOver.value = false;
  const raw = event.dataTransfer?.getData(ASSET_MIME);
  const current = scene.value;
  const stage = stageRef.value;
  if (!raw || !current || !stage || showPlayer.value) return;
  let kind = "";
  try {
    kind = String((JSON.parse(raw) as { kind?: unknown }).kind ?? "");
  } catch {
    return;
  }
  if (!kind) return;
  const rect = stage.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  const x = clamp(((event.clientX - rect.left) / rect.width) * current.arena.width, 0, current.arena.width);
  const y = clamp(((event.clientY - rect.top) / rect.height) * current.arena.height, 0, current.arena.height);
  await addObjectAt(kind, x, y);
}

/** v-html 渲染的 SVG 不在 Vue 模板里，选中态通过给 <g data-id> 加类名同步。 */
function syncSelectionClasses(): void {
  const svg = stageRef.value?.querySelector("svg");
  if (!svg) return;
  const ids = selectedObjectIds.value;
  const primary = ids[ids.length - 1] ?? "";
  svg.querySelectorAll<SVGGElement>("g[data-id]").forEach((group) => {
    const id = group.getAttribute("data-id") ?? "";
    group.classList.toggle("is-selected", ids.includes(id));
    group.classList.toggle("is-primary", id === primary && ids.length > 1);
  });
}

watch(
  [canvasSvg, selectedObjectIds],
  async () => {
    await nextTick();
    syncSelectionClasses();
  },
  { immediate: true, flush: "post" },
);

watch(
  [canvasSvg, selectedKeyframeId, remoteSelectionSignature, showPlayer],
  async () => {
    await nextTick();
    refreshRemoteBoxes();
  },
  { immediate: true, flush: "post" },
);
</script>

<template>
  <section class="canvas-column">
    <div class="card canvas-card">
      <div class="canvas-bar">
        <div class="row">
          <strong>关键帧 {{ selectedKeyframe ? Math.round(selectedKeyframe.atMs) + " ms" : "—" }}</strong>
          <span class="muted">画布展示这一帧的姿态</span>
          <span v-if="selectedObjectIds.length > 1" class="tag">已选 {{ selectedObjectIds.length }} 个</span>
          <span v-if="sameFrameEditors.length" class="tag">
            {{ sameFrameEditors.length }} 位协作者在同一关键帧
          </span>
          <span v-if="previewOffset" class="muted mono">移动 {{ previewOffset.x }}, {{ previewOffset.y }}</span>
          <span v-if="showPlayer" class="tag">试播预览</span>
        </div>
        <div class="row">
          <span v-if="!showPlayer" class="muted">点选对象；Shift 点击加选/取消；空白处拖动框选；拖动时松手才写入</span>
          <button class="btn small" type="button" @click="showPlayer = !showPlayer">
            {{ showPlayer ? "返回编辑画布" : "试播预览" }}
          </button>
        </div>
      </div>
      <PlayerPanel v-if="showPlayer" :scene="scene" :show-steps="false" />
      <div v-if="!showPlayer" class="stage-area">
      <div class="stage-host" :style="{ '--arena-ratio': arenaRatio }">
        <div
          ref="stageRef"
          class="stage-wrap editor-stage"
          :class="{ dragging, 'no-drag': !canDrag, 'asset-over': assetDragOver }"
          v-html="canvasSvg"
          @dragover.prevent="onAssetDragOver"
          @dragleave="assetDragOver = false"
          @drop.prevent="onAssetDrop"
          @pointerdown="onCanvasPointerDown"
          @pointermove="onCanvasPointerMove"
          @pointerup="onCanvasPointerUp"
          @pointercancel="onCanvasPointerUp"
          @lostpointercapture="onCanvasPointerUp"
          @pointerleave="onCanvasPointerLeave"
        ></div>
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
        <div
          v-if="marqueeRect"
          class="marquee"
          :style="{
            left: marqueeRect.left + 'px',
            top: marqueeRect.top + 'px',
            width: marqueeRect.width + 'px',
            height: marqueeRect.height + 'px',
          }"
        ></div>
      </div>
      </div>
      <p class="muted canvas-note">
        提示：对象位置通常改选中帧；要让它“从上一帧移动到这一帧”，请把本帧的过渡设为 linear。拖动松手或数值修改后会实时同步给其他在线成员。
        快捷键：Delete 删除、方向键微移（Shift 为 10）、Ctrl/Cmd+D 复制、Esc 取消确认/取消选择、Ctrl/Cmd+Z 撤销。
      </p>
    </div>
    <TimelinePanel />
  </section>
</template>

<style scoped>
.stage-area { flex: 1 1 0; min-height: 0; container-type: size; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.stage-host { position: relative; width: min(100cqw, calc(100cqh * var(--arena-ratio))); aspect-ratio: var(--arena-ratio); max-width: 100%; max-height: 100%; flex: 0 0 auto; }
.editor-stage { position: relative; }
.editor-stage :deep(g.is-selected) { filter: drop-shadow(0 0 3px #2563eb) drop-shadow(0 0 5px rgba(37, 99, 235, 0.65)); }
.editor-stage :deep(g.is-primary) { filter: drop-shadow(0 0 3px #1d4ed8) drop-shadow(0 0 7px rgba(29, 78, 216, 0.85)); }
.marquee { position: absolute; border: 1px dashed #2563eb; background: rgba(37, 99, 235, 0.12); pointer-events: none; }
.remote-layer { position: absolute; inset: 1px; pointer-events: none; overflow: hidden; border-radius: 11px; }
.remote-selection { position: absolute; border: 2px dashed; border-radius: 4px; box-sizing: border-box; }
.remote-selection-name { position: absolute; left: -2px; top: -20px; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 6px; border-radius: 4px 4px 4px 0; color: #fff; font-size: 11px; line-height: 16px; }
.remote-cursor { position: absolute; width: 0; height: 0; }
.remote-cursor-arrow { position: absolute; left: -1px; top: -1px; filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.25)); }
.remote-cursor-name { position: absolute; left: 13px; top: 14px; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 6px; border-radius: 4px 4px 4px 0; color: #fff; font-size: 11px; line-height: 16px; }
.canvas-column { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.canvas-card { padding: 12px; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: auto; }
.canvas-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; font-size: 13px; }
.editor-stage { cursor: grab; touch-action: none; user-select: none; }
.editor-stage.dragging { cursor: grabbing; }
.editor-stage.no-drag { cursor: default; }
.editor-stage.asset-over { outline: 2px dashed var(--accent); outline-offset: -2px; }
.canvas-note { margin-top: 8px; }
.canvas-card :deep(.player .stage-wrap) { max-height: calc(100dvh - 250px); display: flex; align-items: center; justify-content: center; }
.canvas-card :deep(.player .stage-wrap svg) { max-height: calc(100dvh - 252px); width: auto; max-width: 100%; height: auto; }
@media (max-width: 980px) {
  .stage-area { container-type: normal; flex: 0 0 auto; overflow: visible; }
  .stage-host { width: 100%; aspect-ratio: auto; max-height: none; }
  .canvas-card { flex: 0 0 auto; overflow: visible; }
  .canvas-card :deep(.player .stage-wrap),
  .canvas-card :deep(.player .stage-wrap svg) { max-height: none; }
}
</style>
