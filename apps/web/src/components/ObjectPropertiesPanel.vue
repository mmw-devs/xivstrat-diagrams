<script setup lang="ts">
import { computed } from "vue";
import { TONES } from "@xivstrat/diagram-core";
import { ACTOR_ROLE_OPTIONS, resolveActorIconUrls } from "../assets";
import { objectDisplay, objectKindLabel, TONE_LABELS, TONE_SWATCHES } from "../composables/editorLabels";
import { useEditorContext } from "../composables/editorContext";
import UiIcon from "./UiIcon.vue";
import NumberStepper from "./NumberStepper.vue";

defineProps<{ compact?: boolean }>();

const editor = useEditorContext();
const {
  scene,
  selectedObject,
  selectedObjectId,
  selectedObjectIds,
  objects,
  selectedKeyframe,
  isFirstKeyframe,
  activePose,
  activeExplicitState,
  activeTransition,
  path,
  playback,
  transitionMode,
  canEditTransition,
  actorObject,
  labelObject,
  shapeObject,
  shapeNumber,
  round1,
  patchSelected,
  removeSelectedObject,
  duplicateSelectedObjects,
  structureBusy,
  setObjectLayer,
  setActorSize,
  setShapeNumber,
  setPoseX,
  setPoseY,
  setPoseRotation,
  onLabelChange,
  onRoleChange,
  onLabelTextChange,
  onLineArrowChange,
  onVisibleChange,
  onTransitionChange,
  onTransitionCurveChange,
  onTransitionEasingChange,
  selectGroup,
  setSelectedObjectGroup,
} = editor;

const livePose = computed(
  () => (selectedObjectId.value ? playback.displayFrame.value?.poses[selectedObjectId.value] : null) ?? activePose.value,
);
const isOnKeyframe = computed(() => !playback.playing.value && !playback.isBetweenKeyframes.value);
const canEditTransitionHere = computed(() => canEditTransition.value && isOnKeyframe.value);

const poseBadgeText = computed(() => {
  if (playback.playing.value) return `播放中 ${Math.round(playback.displayTimeMs.value)} ms`;
  if (playback.isBetweenKeyframes.value) {
    const nearby = playback.nearbyAutoSnapKeyframe.value;
    if (nearby) return `靠近 ${Math.round(nearby.atMs)} ms · 修改将吸附该帧`;
    return `插值 ${Math.round(playback.displayTimeMs.value)} ms · 修改将自动插帧`;
  }
  return selectedKeyframe.value ? `关键帧 ${Math.round(selectedKeyframe.value.atMs)} ms` : "";
});

const actorIcons = computed(() =>
  actorObject.value ? resolveActorIconUrls(actorObject.value.role) ?? [] : [],
);

function changeTransition(event: Event) {
  const select = event.target as HTMLSelectElement;
  if (select.value === "via") {
    select.value = transitionMode.value;
    path.begin();
    select.blur();
    return;
  }
  path.finish();
  onTransitionChange(event);
}
</script>

<template>
  <div v-if="selectedObject" :key="`props-${selectedObject.id}`" class="details-box">
    <p v-if="selectedObjectIds.length > 1" class="muted multi-hint">
      已选中 {{ selectedObjectIds.length }} 个对象，这里编辑主选中对象「{{ selectedObject.label ?? selectedObject.id }}」；画布拖动会同时移动全部选中对象。
    </p>
    <div class="object-head">
      <img v-if="actorIcons.length" :src="actorIcons[0]" class="actor-preview-icon" alt="" />
      <div class="grow">
        <h3 v-if="!compact">{{ objectDisplay(selectedObject) }}</h3>
        <span class="muted">{{ objectKindLabel(selectedObject) }}<template v-if="compact || objectDisplay(selectedObject) !== selectedObject.id"> · {{ selectedObject.id }}</template></span>
      </div>
      <button class="btn flat icon" title="复制所选对象" aria-label="复制所选对象" :disabled="structureBusy" @click="duplicateSelectedObjects"><UiIcon name="copy" :size="16" /></button>
      <button class="btn flat icon" title="删除对象" aria-label="删除对象" :disabled="structureBusy || objects.length <= 1" @click="removeSelectedObject"><UiIcon name="trash" :size="16" /></button>
    </div>
    <div v-if="selectedObject.group" class="group-strip">
      <span class="group-strip-name grow">编组：{{ selectedObject.group }}</span>
      <button
        type="button"
        class="btn flat small"
        @click="selectGroup(selectedObject.group!, { primaryId: selectedObject.id })"
      >
        选中整组
      </button>
      <button
        type="button"
        class="btn flat small"
        title="将此对象从编组移出"
        @click="setSelectedObjectGroup('')"
      >
        移出
      </button>
    </div>
    <button class="btn route-action" :disabled="!isOnKeyframe || !!path.unavailable"
      :title="isOnKeyframe ? (path.unavailable || '编辑主选对象的移动路径') : '请先停在关键帧上再编辑路径'"
      @click="path.editing ? path.finish() : path.begin()">
      <UiIcon name="route" :size="16" />
      {{ path.editing ? '结束路径编辑' : '在画布编辑路径' }}
      <span v-if="path.segment?.via.length">· {{ path.segment.via.length }} 个途经点</span>
    </button>
    <label class="field">
      显示名称
      <input class="input" maxlength="16" :value="selectedObject.label ?? ''" placeholder="留空不显示" @change="onLabelChange" />
    </label>
    <div class="field">
      <span class="field-label">颜色</span>
      <div class="tone-grid" role="group" aria-label="颜色语义">
        <button
          type="button"
          class="tone-chip"
          :class="{ active: !selectedObject.tone }"
          :aria-pressed="!selectedObject.tone"
          @click="patchSelected({ tone: undefined })"
        >
          <span class="tone-dot default-dot"></span>默认
        </button>
        <button
          v-for="tone in TONES"
          :key="tone"
          type="button"
          class="tone-chip"
          :class="{ active: selectedObject.tone === tone }"
          :aria-pressed="selectedObject.tone === tone"
          @click="patchSelected({ tone })"
        >
          <span class="tone-dot" :style="{ background: TONE_SWATCHES[tone] }"></span>{{ TONE_LABELS[tone] }}
        </button>
      </div>
    </div>
    <label class="field">
      层级
      <NumberStepper
        :value="selectedObject.layer ?? ''"
        :min="-999"
        :max="999"
        :step="1"
        placeholder="自动"
        @change="setObjectLayer($event)"
      />
    </label>

    <template v-if="actorObject">
      <label class="field">
        角色
        <select class="input" :value="actorObject.role" @change="onRoleChange">
          <option v-for="option in ACTOR_ROLE_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </label>
      <label class="field">
        尺寸
        <NumberStepper
          :value="actorObject.size ?? ''"
          :min="1"
          :step="5"
          placeholder="使用默认尺寸"
          @change="setActorSize($event)"
        />
      </label>
    </template>

    <template v-if="labelObject">
      <label class="field">
        文字内容（1–80 字，当前 {{ labelObject.text.length }} 字）
        <textarea class="input" rows="2" maxlength="80" :value="labelObject.text" @change="onLabelTextChange"></textarea>
      </label>
    </template>

    <template v-if="shapeObject">
      <template v-if="shapeObject.shape === 'circle'">
        <label class="field">
          半径
          <NumberStepper
            :value="shapeNumber('radius') ?? ''"
            :min="1"
            :step="5"
            @change="setShapeNumber('radius', $event)"
          />
        </label>
      </template>
      <template v-else-if="shapeObject.shape === 'ring'">
        <div class="two-col">
          <label class="field">
            内半径
            <NumberStepper
              :value="shapeNumber('innerRadius') ?? ''"
              :min="1"
              :step="5"
              @change="setShapeNumber('innerRadius', $event)"
            />
          </label>
          <label class="field">
            外半径
            <NumberStepper
              :value="shapeNumber('outerRadius') ?? ''"
              :min="1"
              :step="5"
              @change="setShapeNumber('outerRadius', $event)"
            />
          </label>
        </div>
      </template>
      <template v-else-if="shapeObject.shape === 'sector'">
        <div class="two-col">
          <label class="field">
            半径
            <NumberStepper
              :value="shapeNumber('radius') ?? ''"
              :min="1"
              :step="5"
              @change="setShapeNumber('radius', $event)"
            />
          </label>
          <label class="field">
            角度（0–360）
            <NumberStepper
              :value="shapeNumber('angle') ?? ''"
              :min="1"
              :max="360"
              :step="15"
              @change="setShapeNumber('angle', $event)"
            />
          </label>
        </div>
      </template>
      <template v-else-if="shapeObject.shape === 'line'">
        <div class="two-col">
          <label class="field">
            长度
            <NumberStepper
              :value="shapeNumber('length') ?? ''"
              :min="1"
              :step="5"
              @change="setShapeNumber('length', $event)"
            />
          </label>
          <label class="field">
            线宽
            <NumberStepper
              :value="shapeNumber('width') ?? ''"
              :min="1"
              :step="1"
              @change="setShapeNumber('width', $event)"
            />
          </label>
        </div>
        <label class="field-row">
          <input type="checkbox" :checked="shapeObject.arrow ?? false" @change="onLineArrowChange" />
          <span>末端带箭头</span>
        </label>
      </template>
    </template>

    <div v-if="selectedKeyframe && livePose" class="pose-box">
      <div class="panel-head">
        <h3>位置与朝向</h3>
        <span class="muted" :class="{ 'pose-badge-live': playback.playing.value || playback.isBetweenKeyframes.value }">
          {{ poseBadgeText }}
        </span>
      </div>
      <div class="pose-grid">
        <label class="field">
          X 坐标
          <NumberStepper
            :value="round1(path.editing && path.segment ? path.segment.end[0] : livePose.x)"
            :min="0"
            :max="scene?.arena.width"
            :step="1"
            @change="setPoseX($event)"
          />
        </label>
        <label class="field">
          Y 坐标
          <NumberStepper
            :value="round1(path.editing && path.segment ? path.segment.end[1] : livePose.y)"
            :min="0"
            :max="scene?.arena.height"
            :step="1"
            @change="setPoseY($event)"
          />
        </label>
        <label class="field">
          朝向（度）
          <NumberStepper
            :value="round1(livePose.rotation)"
            :step="15"
            @change="setPoseRotation($event)"
          />
        </label>
        <label class="field-row" style="align-self: end; padding-bottom: 6px;">
          <input type="checkbox" :checked="livePose.visible" @change="onVisibleChange" />
          <span>本帧可见</span>
        </label>
      </div>

      <label class="field">
        入场过渡
        <select class="input" :value="transitionMode" :disabled="!canEditTransitionHere" @change="changeTransition">
          <option value="hold">保持至帧末（hold）</option>
          <option value="cut">瞬间切换（cut）</option>
          <option value="linear">匀速移动（linear）</option>
          <option value="via" :disabled="!!path.unavailable">自定义路径（via）</option>
        </select>
      </label>
      <div v-if="canEditTransitionHere && (transitionMode === 'linear' || transitionMode === 'via')" class="two-col">
        <label class="field">
          速度曲线
          <select class="input" :value="activeTransition?.easing ?? 'linear'" @change="onTransitionEasingChange">
            <option value="linear">匀速（linear）</option>
            <option value="ease-in">缓入（ease-in）</option>
            <option value="ease-out">缓出（ease-out）</option>
            <option value="ease-in-out">缓入缓出（ease-in-out）</option>
          </select>
        </label>
        <label v-if="transitionMode === 'via'" class="field">
          路径形态
          <select class="input" :value="activeTransition?.curve ?? 'polyline'" @change="onTransitionCurveChange">
            <option value="polyline">折线（polyline）</option>
            <option value="smooth">平滑曲线（smooth）</option>
          </select>
        </label>
      </div>
      <p v-if="playback.isBetweenKeyframes.value" class="muted">
        当前在两帧之间，修改位置或朝向后将自动定位到关键帧，再调整入场过渡。
      </p>
      <p v-else-if="isFirstKeyframe" class="muted">首帧没有入场过渡。绘制路径将编辑到下一帧的移动。</p>
      <p v-else-if="!activeExplicitState" class="muted">当前沿用上一帧的位置，绘制路径时会自动补齐本帧坐标。</p>
      <p v-else-if="transitionMode === 'via'" class="muted">切换到其他过渡会移除本段的途经点。</p>
    </div>
  </div>
</template>

<style scoped>
.route-action { color: var(--accent-strong); background: var(--accent-soft); border-color: var(--accent-border); }
.multi-hint { margin: 0 0 6px; font-size: 12px; }
.details-box, .pose-box { display: flex; flex-direction: column; gap: 12px; }
.pose-box { border-top: 1px solid var(--paper-border); padding-top: 16px; margin-top: 4px; }
.pose-grid, .two-col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.panel-head { margin-bottom: 0; }
.panel-head h3 { font-size: 14px; }
.object-head { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; }
.object-head h3, .object-head span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.object-head .btn:last-child:hover { color: var(--danger); background: var(--danger-soft); }
.object-head .muted, .panel-head .muted { font-size: 12px; }
.group-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--paper-border);
  background: var(--paper-bg-soft);
  font-size: 12px;
}
.group-strip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.pose-badge-live { color: var(--accent-strong); font-weight: 500; }
.field-label { display: block; color: var(--muted); margin-bottom: 5px; font-size: 12px; }
.tone-grid { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 5px; }
.tone-chip { display: flex; align-items: center; justify-content: center; gap: 4px; border: 1px solid var(--paper-border); border-radius: 7px; background: rgba(255, 254, 249, 0.72); padding: 5px 0; font-size: 12px; cursor: pointer; white-space: nowrap; }
.tone-chip:hover { border-color: var(--accent-border); }
.tone-chip.active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-strong); }
.tone-dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; flex-shrink: 0; }
.tone-dot.default-dot { border: 1px dashed #94a3b8; }
.actor-preview-icon { width: 34px; height: 34px; object-fit: contain; margin-right: 4px; }
</style>
