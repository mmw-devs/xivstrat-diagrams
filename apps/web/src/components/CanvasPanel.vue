<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useEditorContext } from "../composables/editorContext";
import { findActiveStepIndex } from "@xivstrat/diagram-core";
import UiIcon from "./UiIcon.vue";
import TimelinePanel from "./TimelinePanel.vue";
import PlayerPanel from "./PlayerPanel.vue";
import PathOverlay from "./PathOverlay.vue";
import { GRID_DIVISIONS, snapPoint } from "../gridSnap";
import { MAX_WAYPOINTS } from "../pathGeometry";
import { objectDisplay } from "../composables/editorLabels";
import { ASSET_MIME } from "../assetDrag";
import { clamp } from "../composables/utils";

defineProps<{ focused: boolean }>();
const emit = defineEmits<{ focusMode: []; steps: []; keyframes: [] }>();

const editor = useEditorContext();
const {
  scene,
  previewing: showPlayer,
  localMode,
  localStored,
  synced,
  steps,
  addNewStep,
  structureBusy,
  sortedKeyframes,
  selectKeyframe,
  selectedKeyframeId,
  selectedKeyframe,
  canvasSvg,
  selectedObjectIds,
  selectedObject,
  path,
  members,
  room,
  dragging,
  snapEnabled,
  shouldSnap,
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
const assetDragOver = ref(false);
const grid = ref(true);
const routing = computed(() => !showPlayer.value && path.editing && !!path.segment);

function toggleSnap() {
  snapEnabled.value = !snapEnabled.value;
  if (snapEnabled.value) grid.value = true;
}

function toggleGrid() {
  grid.value = !grid.value;
  if (!grid.value) snapEnabled.value = false;
}

const player = ref<InstanceType<typeof PlayerPanel>>();
const stepBar = ref<HTMLElement>();

const stepIndex = computed(() => showPlayer.value
  ? player.value?.activeStepIndex ?? -1
  : scene.value ? findActiveStepIndex(scene.value, selectedKeyframe.value?.atMs ?? 0) : -1);

watch(stepIndex, () => {
  stepBar.value?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
}, { flush: "post" });

function jump(index: number) {
  if (showPlayer.value) return player.value?.jumpToStep(index);
  const target = steps.value[index].atMs;
  const closest = sortedKeyframes.value.reduce((best, item) =>
    Math.abs(item.atMs - target) < Math.abs(best.atMs - target) ? item : best);
  selectKeyframe(closest.id);
}

const previewStart = ref(0);
async function preview() {
  previewStart.value = path.previewStart ?? selectedKeyframe.value?.atMs ?? 0;
  showPlayer.value = true;
  await nextTick();
  player.value?.focus();
  player.value?.togglePlay();
}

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
  const [targetX, targetY] = shouldSnap(event) ? snapPoint([x, y], current.arena) : [x, y];
  await addObjectAt(kind, targetX, targetY);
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
  [canvasSvg, selectedObjectIds, showPlayer],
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
  <section class="canvas-column" :class="{ 'no-grid': !grid }">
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
        <button class="btn small flat" title="删除选中的途经点（Delete）" :disabled="path.selected < 0" @click="path.remove()">删除点</button>
        <button class="btn small flat" title="清空途经点并恢复直线移动" :disabled="!path.segment.via.length" @click="path.commit([])">清空</button>
        <span class="spacer"></span>
      </template>
      <template v-else>
        <nav ref="stepBar" class="step-bar" aria-label="攻略步骤">
          <button v-for="(step, index) in steps" :key="step.id" type="button" class="jump"
            :aria-current="stepIndex === index ? 'step' : undefined"
            :title="step.title + ' · ' + step.atMs + ' ms' + (showPlayer ? '' : ' · 跳到最近关键帧')" @click="jump(index)">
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
        :title="snapEnabled ? '已开启网格吸附，按住 Alt 可自由移动' : '吸附到最近的网格交点'" @click="toggleSnap">
        <UiIcon name="magnet" :size="16" />吸附
      </button>
      <button v-if="routing" class="btn small primary" title="结束路径编辑（Esc）" @click="path.finish"><UiIcon name="check" :size="15" />完成</button>
      <template v-else>
        <button class="btn flat icon" :class="{ active: grid }" :aria-pressed="grid" title="切换辅助线" aria-label="辅助线" @click="toggleGrid">
          <UiIcon name="grid" :size="17" />
        </button>
        <button class="btn flat icon focus-btn" :aria-pressed="focused" title="切换专注模式" aria-label="专注模式" @click="emit('focusMode')">
          <UiIcon :name="focused ? 'shrink' : 'expand'" />
        </button>
      </template>
    </div>
    <PlayerPanel v-if="showPlayer" ref="player" :scene="scene" :initial-time-ms="previewStart" :show-steps="false" />
    <template v-else>
      <div class="stage-area" :class="{ routing: path.editing }">
        <div class="stage-host" :style="{ '--arena-ratio': arenaRatio, '--grid-divisions': GRID_DIVISIONS }">
          <div
            ref="stageRef"
            class="stage-wrap editor-stage"
            :class="{ dragging, 'snap-grid': snapEnabled, routing: path.editing, 'no-drag': !canDrag, 'asset-over': assetDragOver }"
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
          <PathOverlay v-if="path.editing" />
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
      <div v-if="path.editing && path.segment" class="canvas-status path-status">
        <span v-if="path.unavailable">{{ path.unavailable }}</span>
        <span v-else-if="!path.segment.visible">上一帧对象已隐藏，试播时移动过程不可见</span>
        <span v-else-if="path.tool === 'draw'">按住拖动重画整段，松手设为终点</span>
        <span v-else-if="path.segment.via.length >= MAX_WAYPOINTS">已达上限，可拖动或删除编号点</span>
        <span v-else>点空白加点 · 点线段插入 · 拖动编号点或终点</span>
        <label class="point-count mono" title="重叠时可选择要拖动的点">
          {{ path.segment.via.length }}/{{ MAX_WAYPOINTS }}
          <template v-if="path.segment.via.length && path.tool === 'points'">
            <span aria-hidden="true">▾</span>
            <select v-model.number="path.selected" aria-label="选择路径控制点" @change="($event.target as HTMLSelectElement).blur()">
              <option :value="-1">终点</option>
              <option v-for="(point, i) in path.segment.via" :key="i" :value="i">途经点 {{ i + 1 }} ({{ point.join('，') }})</option>
            </select>
          </template>
        </label>
      </div>
      <div v-else class="canvas-status">
        <span class="mono">{{ scene?.arena.width }} × {{ scene?.arena.height }}</span>
        <span v-if="previewOffset">移动 {{ previewOffset.x }}, {{ previewOffset.y }}</span>
        <span v-else-if="selectedObjectIds.length > 1">已选 {{ selectedObjectIds.length }} 个对象</span>
        <span v-else-if="sameFrameEditors.length">{{ sameFrameEditors.length }} 位协作者在同一帧</span>
        <template v-else>
          <span v-if="selectedObject && sortedKeyframes.length < 2">添加关键帧后可绘制路径</span>
          <span v-else-if="snapEnabled" class="gesture">吸附到网格交点 · 按住 Alt 自由移动</span>
          <span v-else class="gesture">拖动对象调整站位 · Shift 多选</span>
          <span class="mobile-status">{{ localMode ? (localStored ? '本标签页暂存' : '无法暂存，请导出') : (synced ? '已连接' : '正在重连') }}</span>
        </template>
      </div>
      <TimelinePanel @preview="preview" @keyframes="emit('keyframes')" />
    </template>
  </section>
</template>

<style scoped>
.stage-area { flex: 1 1 0; min-height: 0; container-type: size; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.stage-host { position: relative; width: min(100cqw, calc(100cqh * var(--arena-ratio))); aspect-ratio: var(--arena-ratio); max-width: 100%; max-height: 100%; flex: 0 0 auto; }
.editor-stage { position: relative; }
.editor-stage :deep(g.is-selected) { filter: drop-shadow(0 0 1.3px white) drop-shadow(0 0 5px #81aaff); }
.editor-stage :deep(g.is-primary) { filter: drop-shadow(0 0 3px #1d4ed8) drop-shadow(0 0 7px rgba(29, 78, 216, 0.85)); }
.marquee { position: absolute; border: 1px dashed #2563eb; background: rgba(37, 99, 235, 0.12); pointer-events: none; }
.remote-layer { position: absolute; inset: 1px; pointer-events: none; overflow: hidden; border-radius: 11px; }
.remote-selection { position: absolute; border: 2px dashed; border-radius: 4px; box-sizing: border-box; }
.remote-selection-name { position: absolute; left: -2px; top: -20px; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 6px; border-radius: 4px 4px 4px 0; color: #fff; font-size: 11px; line-height: 16px; }
.remote-cursor { position: absolute; width: 0; height: 0; }
.remote-cursor-arrow { position: absolute; left: -1px; top: -1px; filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.25)); }
.remote-cursor-name { position: absolute; left: 13px; top: 14px; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 6px; border-radius: 4px 4px 4px 0; color: #fff; font-size: 11px; line-height: 16px; }
.canvas-column { container-type: inline-size; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.canvas-bar, .step-bar, .jump, .canvas-status { display: flex; align-items: center; }
.canvas-bar { flex: none; padding: 0 12px; gap: 4px; background: #f6f2e8; border-bottom: 1px solid var(--border); }
.step-bar { min-width: 0; overflow-x: auto; gap: 5px; scrollbar-width: thin; }
.jump { padding: 0 10px; height: 46px; border: 0; cursor: pointer; background: transparent; gap: 7px; flex: none; font-size: 13px; }
.jump span { max-width: 10em; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.jump b { display: grid; place-items: center; min-width: 20px; height: 20px; padding: 0 4px; background: #e6e2d8; color: #646061; border-radius: 5px; font: 600 12px "Segoe UI", sans-serif; }
.jump:hover { color: var(--accent); }
.jump[aria-current] { color: var(--accent-strong); font-weight: 600; box-shadow: inset 0 -3px var(--accent); }
.jump[aria-current] b { background: var(--accent); color: white; }
.stage-area { margin: 20px 20px 0; }
.canvas-status { justify-content: space-between; font-size: 12px; color: var(--muted); margin: 7px 16px; }
.editor-stage { cursor: crosshair; touch-action: none; user-select: none; }
.editor-stage :deep(g[data-id]) { cursor: grab; }
.editor-stage.dragging, .editor-stage.dragging :deep(g) { cursor: grabbing; }
.editor-stage.no-drag { cursor: default; }
.editor-stage.asset-over { outline: 3px dashed var(--accent); outline-offset: 2px; }
.stage-area.routing { margin: 16px 18px 11px; overflow: visible; }
.editor-stage.routing :deep(g[data-id]:not(.is-selected)) { opacity: .55; }
.snap-toggle { color: var(--muted); background: transparent; }
.snap-toggle[aria-pressed=true] { color: var(--accent-strong); background: var(--accent-soft); border-color: var(--accent-border); font-weight: 600; }
.path-entry { color: var(--accent-strong); border-color: var(--accent-border); }
.path-bar { height: 47px; gap: 6px; }
.route-info { display: flex; gap: 8px; align-items: center; white-space: nowrap; font-size: 12px; color: var(--muted); margin-right: 8px; min-width: 0; }
.route-info b { font-size: 13px; color: var(--accent-strong); max-width: 10em; overflow: hidden; text-overflow: ellipsis; }
.path-tools { display: flex; padding: 2px; background: #e7e3d9; border-radius: 7px; }
.path-tools .btn[aria-pressed=true] { background: var(--surface); color: var(--accent-strong); font-weight: 600; box-shadow: 0 1px 3px #291e1821; }
.path-status { gap: 5px; }
.point-count { position: relative; padding-inline: 4px; }
.point-count:has(select) { text-decoration: underline dotted; text-underline-offset: 3px; }
.point-count select { position: absolute; inset: -6px 0; width: 100%; height: calc(100% + 12px); opacity: 0; cursor: pointer; }
.point-count:focus-within { outline: 2px solid var(--accent); }
.path-status .mono { color: var(--accent-strong); white-space: nowrap; }
@container (max-width: 570px) {
  .route-info { display: none; }
  .path-bar { gap: 2px; }
  .path-bar .btn { padding: 4px 6px; gap: 4px; }
  .path-status { margin: 7px 10px; font-size: 11px; }
}
@container (max-width: 380px) {
  .path-bar .btn :deep(svg) { display: none; }
  .path-bar .btn { padding: 4px; }
}
.mobile-status { display: none; }
@media (max-width: 740px) { .mobile-status { display: inline; } }
@media (max-width: 920px) {
  .path-bar { height: 41px; }
  .stage-area.routing { margin-inline: 14px; }
  .focus-btn, .gesture { display: none; }
  .stage-area { margin: 10px 10px 0; }
  .canvas-bar { padding: 0 5px; }
  .jump { padding: 0 6px; height: 40px; }
}
@media (max-height: 540px) {
  .canvas-status { display: none; }
  .stage-area { margin: 6px; }
}
</style>
