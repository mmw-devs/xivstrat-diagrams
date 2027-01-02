<script setup lang="ts">
import { computed } from "vue";
import {
  DEFAULT_AOE_OPACITY,
  SHAPE_COLOR_PRESETS,
  TONE_STYLES,
} from "@xivstrat/diagram-core";
import { resolveActorIconUrls } from "../assets";
import { objectDisplay, objectKindLabel } from "../composables/editorLabels";
import { useEditorContext } from "../composables/editorContext";
import UiIcon from "./UiIcon.vue";
import ScrubNumberInput from "./ScrubNumberInput.vue";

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
  removeSelectedObject,
  duplicateSelectedObjects,
  structureBusy,
  setObjectLayer,
  setActorSize,
  setShapeNumber,
  setShapeColor,
  setShapeOpacity,
  onShapeHollowChange,
  onTriangleRightChange,
  onEyeInvertChange,
  onRotateDirectionChange,
  setPoseX,
  setPoseY,
  setPoseRotation,
  onLabelChange,
  onLabelTextChange,
  onLineArrowChange,
  setVisible,
  onTransitionChange,
  onTransitionCurveChange,
  onTransitionEasingChange,
  selectGroup,
  toggleObjectLock,
  setSelectedObjectGroup,
} = editor;

const isLocked = computed(() => !!selectedObject.value?.locked);
const activeShapeColor = computed(() => {
  const obj = shapeObject.value;
  if (!obj) return "";
  return (obj.color ?? TONE_STYLES[obj.tone ?? "danger"].fill).toLowerCase();
});

const livePose = computed(
  () => (selectedObjectId.value ? playback.displayFrame.value?.poses[selectedObjectId.value] : null) ?? activePose.value,
);
const isOnKeyframe = computed(() => !playback.playing.value && !playback.isBetweenKeyframes.value);
const canEditTransitionHere = computed(() => canEditTransition.value && isOnKeyframe.value);

const poseBadgeText = computed(() => {
  if (playback.playing.value) return `播放 ${Math.round(playback.displayTimeMs.value)}ms`;
  if (playback.isBetweenKeyframes.value) {
    const nearby = playback.nearbyAutoSnapKeyframe.value;
    if (nearby) return `吸附 ${Math.round(nearby.atMs)}ms`;
    return `插值 ${Math.round(playback.displayTimeMs.value)}ms`;
  }
  return selectedKeyframe.value ? `帧 ${Math.round(selectedKeyframe.value.atMs)}ms` : "";
});

const transitionHint = computed(() => {
  if (playback.isBetweenKeyframes.value) return "改位置后自动定位关键帧再调过渡";
  if (isFirstKeyframe.value) return "首帧无入场过渡，路径作用于下一帧";
  if (!activeExplicitState.value) return "沿用上帧位置，编辑路径将补齐坐标";
  if (transitionMode.value === "via") return "切换过渡将移除本段途经点";
  return "";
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
  <div v-if="selectedObject" :key="`props-${selectedObject.id}`" class="props-compact">
    <!-- 顶部识别与快捷操作行 -->
    <div class="obj-bar">
      <img v-if="actorIcons.length" :src="actorIcons[0]" class="actor-icon" alt="" />
      <div class="obj-meta grow">
        <strong v-if="!compact" class="obj-title">{{ objectDisplay(selectedObject) }}</strong>
        <span class="obj-sub">
          {{ objectKindLabel(selectedObject) }}<template v-if="compact || objectDisplay(selectedObject) !== selectedObject.id"> · {{ selectedObject.id }}</template>
        </span>
      </div>
      <span v-if="selectedObjectIds.length > 1" class="multi-pill" :title="`共选中 ${selectedObjectIds.length} 个对象，拖动将同步移动；当前编辑主选对象`">
        ×{{ selectedObjectIds.length }}
      </span>
      <button
        v-if="selectedKeyframe && livePose"
        type="button"
        class="icon-btn"
        :class="{ 'is-hidden-active': !livePose.visible }"
        :disabled="isLocked"
        :aria-pressed="livePose.visible"
        :title="livePose.visible ? '隐藏对象' : '显示对象'"
        :aria-label="livePose.visible ? '隐藏对象' : '显示对象'"
        @click="setVisible(!livePose.visible)"
      >
        <UiIcon :name="livePose.visible ? 'eye' : 'eyeOff'" :size="13" />
      </button>
      <button
        type="button"
        class="icon-btn"
        :class="{ 'is-lock-active': isLocked }"
        :title="isLocked ? '解锁对象（Ctrl/⌘ + Shift + L）' : '锁定对象以防误触（Ctrl/⌘ + Shift + L）'"
        :aria-label="isLocked ? '解锁对象' : '锁定对象'"
        :aria-pressed="isLocked"
        :disabled="structureBusy"
        @click="toggleObjectLock(selectedObject.id)"
      >
        <UiIcon :name="isLocked ? 'lock' : 'unlock'" :size="13" />
      </button>
      <button type="button" class="icon-btn" title="复制所选对象" aria-label="复制所选对象" :disabled="structureBusy" @click="duplicateSelectedObjects">
        <UiIcon name="copy" :size="13" />
      </button>
      <button type="button" class="icon-btn danger-hover" title="删除对象" aria-label="删除对象" :disabled="structureBusy || isLocked || objects.length <= 1" @click="removeSelectedObject">
        <UiIcon name="trash" :size="13" />
      </button>
    </div>

    <div v-if="selectedObject.group" class="group-strip">
      <span class="group-strip-name grow">编组：{{ selectedObject.group }}</span>
      <button
        type="button"
        class="strip-btn"
        @click="selectGroup(selectedObject.group!, { primaryId: selectedObject.id })"
      >
        整组
      </button>
      <button
        type="button"
        class="strip-btn"
        :disabled="isLocked"
        title="将此对象从编组移出"
        @click="setSelectedObjectGroup('')"
      >
        移出
      </button>
    </div>

    <!-- 第一区块：变换（2 列行内前缀，可拖调微调） -->
    <section v-if="selectedKeyframe && livePose" class="prop-section">
      <div class="sec-head">
        <span class="sec-title">变换</span>
        <span class="sec-badge" :class="{ live: playback.playing.value || playback.isBetweenKeyframes.value }">
          {{ poseBadgeText }}
        </span>
      </div>
      <div class="grid-2">
        <ScrubNumberInput
          label="X"
          :value="round1(path.editing && path.segment ? path.segment.end[0] : livePose.x)"
          :min="0"
          :max="scene?.arena.width"
          :step="1"
          :disabled="isLocked"
          aria-label="X 坐标"
          @change="setPoseX($event)"
        />
        <ScrubNumberInput
          label="Y"
          :value="round1(path.editing && path.segment ? path.segment.end[1] : livePose.y)"
          :min="0"
          :max="scene?.arena.height"
          :step="1"
          :disabled="isLocked"
          aria-label="Y 坐标"
          @change="setPoseY($event)"
        />
      </div>

      <div v-if="actorObject" class="grid-2">
        <ScrubNumberInput
          label="朝向"
          suffix="°"
          :value="round1(livePose.rotation)"
          :step="15"
          :disabled="isLocked"
          aria-label="朝向"
          @change="setPoseRotation($event)"
        />
        <ScrubNumberInput
          label="尺寸"
          :value="actorObject.size ?? ''"
          :min="1"
          :step="5"
          :disabled="isLocked"
          placeholder="默认"
          @change="setActorSize($event)"
        />
      </div>

      <div v-else-if="shapeObject && shapeObject.shape === 'circle'" class="grid-2">
        <ScrubNumberInput
          label="朝向"
          suffix="°"
          :value="round1(livePose.rotation)"
          :step="15"
          :disabled="isLocked"
          aria-label="朝向"
          @change="setPoseRotation($event)"
        />
        <ScrubNumberInput
          label="半径"
          :value="shapeNumber('radius') ?? ''"
          :min="1"
          :step="5"
          :disabled="isLocked"
          @change="setShapeNumber('radius', $event)"
        />
      </div>

      <template v-else-if="shapeObject && shapeObject.shape === 'ring'">
        <div class="grid-2">
          <ScrubNumberInput
            label="内径"
            :value="shapeNumber('innerRadius') ?? ''"
            :min="1"
            :step="5"
            :disabled="isLocked"
            aria-label="内半径"
            @change="setShapeNumber('innerRadius', $event)"
          />
          <ScrubNumberInput
            label="外径"
            :value="shapeNumber('outerRadius') ?? ''"
            :min="1"
            :step="5"
            :disabled="isLocked"
            aria-label="外半径"
            @change="setShapeNumber('outerRadius', $event)"
          />
        </div>
        <div class="grid-2">
          <ScrubNumberInput
            label="朝向"
            suffix="°"
            :value="round1(livePose.rotation)"
            :step="15"
            :disabled="isLocked"
            aria-label="朝向"
            @change="setPoseRotation($event)"
          />
          <ScrubNumberInput
            label="层级"
            :value="selectedObject.layer ?? ''"
            :min="-999"
            :max="999"
            :step="1"
            :disabled="isLocked"
            placeholder="自动"
            @change="setObjectLayer($event)"
          />
        </div>
      </template>

      <template v-else-if="shapeObject && shapeObject.shape === 'sector'">
        <div class="grid-2">
          <ScrubNumberInput
            label="半径"
            :value="shapeNumber('radius') ?? ''"
            :min="1"
            :step="5"
            :disabled="isLocked"
            @change="setShapeNumber('radius', $event)"
          />
          <ScrubNumberInput
            label="角度"
            suffix="°"
            :value="shapeNumber('angle') ?? ''"
            :min="1"
            :max="360"
            :step="15"
            :disabled="isLocked"
            @change="setShapeNumber('angle', $event)"
          />
        </div>
        <div class="grid-2">
          <ScrubNumberInput
            label="朝向"
            suffix="°"
            :value="round1(livePose.rotation)"
            :step="15"
            :disabled="isLocked"
            aria-label="朝向"
            @change="setPoseRotation($event)"
          />
          <ScrubNumberInput
            label="层级"
            :value="selectedObject.layer ?? ''"
            :min="-999"
            :max="999"
            :step="1"
            :disabled="isLocked"
            placeholder="自动"
            @change="setObjectLayer($event)"
          />
        </div>
      </template>

      <template v-else-if="shapeObject && shapeObject.shape === 'line'">
        <div class="grid-2">
          <ScrubNumberInput
            label="长度"
            :value="shapeNumber('length') ?? ''"
            :min="1"
            :step="5"
            :disabled="isLocked"
            @change="setShapeNumber('length', $event)"
          />
          <ScrubNumberInput
            label="线宽"
            :value="shapeNumber('width') ?? ''"
            :min="1"
            :step="1"
            :disabled="isLocked"
            @change="setShapeNumber('width', $event)"
          />
        </div>
        <div class="grid-2">
          <ScrubNumberInput
            label="朝向"
            suffix="°"
            :value="round1(livePose.rotation)"
            :step="15"
            :disabled="isLocked"
            aria-label="朝向"
            @change="setPoseRotation($event)"
          />
          <ScrubNumberInput
            label="层级"
            :value="selectedObject.layer ?? ''"
            :min="-999"
            :max="999"
            :step="1"
            :disabled="isLocked"
            placeholder="自动"
            @change="setObjectLayer($event)"
          />
        </div>
      </template>

      <template v-else-if="shapeObject && (shapeObject.shape === 'rect' || shapeObject.shape === 'triangle' || shapeObject.shape === 'line-stack' || shapeObject.shape === 'line-knockback' || shapeObject.shape === 'line-knock-away')">
        <div class="grid-2">
          <ScrubNumberInput
            label="宽度"
            :value="shapeNumber('width') ?? ''"
            :min="1"
            :step="5"
            :disabled="isLocked"
            @change="setShapeNumber('width', $event)"
          />
          <ScrubNumberInput
            label="高度"
            :value="shapeNumber('height') ?? ''"
            :min="1"
            :step="5"
            :disabled="isLocked"
            @change="setShapeNumber('height', $event)"
          />
        </div>
        <div class="grid-2">
          <ScrubNumberInput
            label="朝向"
            suffix="°"
            :value="round1(livePose.rotation)"
            :step="15"
            :disabled="isLocked"
            aria-label="朝向"
            @change="setPoseRotation($event)"
          />
          <ScrubNumberInput
            label="层级"
            :value="selectedObject.layer ?? ''"
            :min="-999"
            :max="999"
            :step="1"
            :disabled="isLocked"
            placeholder="自动"
            @change="setObjectLayer($event)"
          />
        </div>
      </template>

      <template v-else-if="shapeObject && shapeObject.shape === 'arc'">
        <div class="grid-2">
          <ScrubNumberInput
            label="内径"
            :value="shapeNumber('innerRadius') ?? ''"
            :min="1"
            :step="5"
            :disabled="isLocked"
            aria-label="内半径"
            @change="setShapeNumber('innerRadius', $event)"
          />
          <ScrubNumberInput
            label="外径"
            :value="shapeNumber('outerRadius') ?? ''"
            :min="1"
            :step="5"
            :disabled="isLocked"
            aria-label="外半径"
            @change="setShapeNumber('outerRadius', $event)"
          />
        </div>
        <div class="grid-2">
          <ScrubNumberInput
            label="角度"
            suffix="°"
            :value="shapeNumber('angle') ?? ''"
            :min="1"
            :max="360"
            :step="15"
            :disabled="isLocked"
            @change="setShapeNumber('angle', $event)"
          />
          <ScrubNumberInput
            label="朝向"
            suffix="°"
            :value="round1(livePose.rotation)"
            :step="15"
            :disabled="isLocked"
            aria-label="朝向"
            @change="setPoseRotation($event)"
          />
        </div>
      </template>

      <template v-else-if="shapeObject && shapeObject.shape === 'polygon'">
        <div class="grid-2">
          <ScrubNumberInput
            label="半径"
            :value="shapeNumber('radius') ?? ''"
            :min="1"
            :step="5"
            :disabled="isLocked"
            @change="setShapeNumber('radius', $event)"
          />
          <ScrubNumberInput
            label="边数"
            :value="shapeNumber('sides') ?? ''"
            :min="3"
            :max="12"
            :step="1"
            :disabled="isLocked"
            @change="setShapeNumber('sides', $event)"
          />
        </div>
        <div class="grid-2">
          <ScrubNumberInput
            label="朝向"
            suffix="°"
            :value="round1(livePose.rotation)"
            :step="15"
            :disabled="isLocked"
            aria-label="朝向"
            @change="setPoseRotation($event)"
          />
          <ScrubNumberInput
            label="层级"
            :value="selectedObject.layer ?? ''"
            :min="-999"
            :max="999"
            :step="1"
            :disabled="isLocked"
            placeholder="自动"
            @change="setObjectLayer($event)"
          />
        </div>
      </template>

      <template v-else-if="shapeObject && (shapeObject.shape === 'stack' || shapeObject.shape === 'tower')">
        <div class="grid-2">
          <ScrubNumberInput
            label="半径"
            :value="shapeNumber('radius') ?? ''"
            :min="1"
            :step="5"
            :disabled="isLocked"
            @change="setShapeNumber('radius', $event)"
          />
          <ScrubNumberInput
            label="人数"
            :value="shapeNumber('count') ?? 1"
            :min="1"
            :max="4"
            :step="1"
            :disabled="isLocked"
            @change="setShapeNumber('count', $event)"
          />
        </div>
      </template>

      <template v-else-if="shapeObject && shapeObject.shape === 'exaflare'">
        <div class="grid-2">
          <ScrubNumberInput
            label="半径"
            :value="shapeNumber('radius') ?? ''"
            :min="1"
            :step="5"
            :disabled="isLocked"
            @change="setShapeNumber('radius', $event)"
          />
          <ScrubNumberInput
            label="节数"
            :value="shapeNumber('length') ?? ''"
            :min="1"
            :max="12"
            :step="1"
            :disabled="isLocked"
            @change="setShapeNumber('length', $event)"
          />
        </div>
        <div class="grid-2">
          <ScrubNumberInput
            label="间距"
            suffix="%"
            :value="shapeNumber('spacing') ?? 50"
            :min="20"
            :max="200"
            :step="5"
            :disabled="isLocked"
            @change="setShapeNumber('spacing', $event)"
          />
          <ScrubNumberInput
            label="朝向"
            suffix="°"
            :value="round1(livePose.rotation)"
            :step="15"
            :disabled="isLocked"
            aria-label="朝向"
            @change="setPoseRotation($event)"
          />
        </div>
      </template>

      <template v-else-if="shapeObject && shapeObject.shape === 'starburst'">
        <div class="grid-2">
          <ScrubNumberInput
            label="半径"
            :value="shapeNumber('radius') ?? ''"
            :min="1"
            :step="5"
            :disabled="isLocked"
            @change="setShapeNumber('radius', $event)"
          />
          <ScrubNumberInput
            label="条数"
            :value="shapeNumber('spokes') ?? ''"
            :min="3"
            :max="16"
            :step="1"
            :disabled="isLocked"
            @change="setShapeNumber('spokes', $event)"
          />
        </div>
        <div class="grid-2">
          <ScrubNumberInput
            label="线宽"
            :value="shapeNumber('spokeWidth') ?? ''"
            :min="1"
            :step="2"
            :disabled="isLocked"
            @change="setShapeNumber('spokeWidth', $event)"
          />
          <ScrubNumberInput
            label="朝向"
            suffix="°"
            :value="round1(livePose.rotation)"
            :step="15"
            :disabled="isLocked"
            aria-label="朝向"
            @change="setPoseRotation($event)"
          />
        </div>
      </template>

      <div v-else-if="shapeObject && shapeObject.shape === 'rotate'" class="grid-2">
        <ScrubNumberInput
          label="半径"
          :value="shapeNumber('radius') ?? ''"
          :min="1"
          :step="5"
          :disabled="isLocked"
          @change="setShapeNumber('radius', $event)"
        />
        <label class="inline-field">
          <span class="inline-label">方向</span>
          <select class="inline-input inline-select" aria-label="旋转方向" :disabled="isLocked" :value="shapeObject.direction" @change="onRotateDirectionChange">
            <option value="cw">顺时针</option>
            <option value="ccw">逆时针</option>
          </select>
        </label>
      </div>

      <div v-else-if="shapeObject && (shapeObject.shape === 'knockback' || shapeObject.shape === 'proximity' || shapeObject.shape === 'eye')" class="grid-2">
        <ScrubNumberInput
          label="半径"
          :value="shapeNumber('radius') ?? ''"
          :min="1"
          :step="5"
          :disabled="isLocked"
          @change="setShapeNumber('radius', $event)"
        />
        <ScrubNumberInput
          label="层级"
          :value="selectedObject.layer ?? ''"
          :min="-999"
          :max="999"
          :step="1"
          :disabled="isLocked"
          placeholder="自动"
          @change="setObjectLayer($event)"
        />
      </div>

      <div v-else class="grid-2">
        <ScrubNumberInput
          label="朝向"
          suffix="°"
          :value="round1(livePose.rotation)"
          :step="15"
          :disabled="isLocked"
          aria-label="朝向"
          @change="setPoseRotation($event)"
        />
        <ScrubNumberInput
          label="层级"
          :value="selectedObject.layer ?? ''"
          :min="-999"
          :max="999"
          :step="1"
          :disabled="isLocked"
          placeholder="自动"
          @change="setObjectLayer($event)"
        />
      </div>
    </section>

    <!-- 仅范围对象显示：紧凑样式区块（12 色板 + 透明度 + 空心） -->
    <section v-if="shapeObject" class="prop-section">
      <div class="sec-head">
        <span class="sec-title">样式</span>
      </div>
      <div class="swatch-row" role="radiogroup" aria-label="范围颜色">
        <button
          v-for="preset in SHAPE_COLOR_PRESETS"
          :key="preset.value"
          type="button"
          class="swatch-dot"
          :class="{ active: activeShapeColor === preset.value }"
          :style="{ backgroundColor: preset.value }"
          :disabled="isLocked"
          :title="preset.label"
          :aria-label="preset.label"
          :aria-checked="activeShapeColor === preset.value"
          role="radio"
          @click="setShapeColor(preset.value)"
        ></button>
      </div>
      <div class="grid-style-row">
        <ScrubNumberInput
          label="透明"
          suffix="%"
          :value="shapeObject.opacity ?? DEFAULT_AOE_OPACITY"
          :min="0"
          :max="100"
          :step="5"
          :disabled="isLocked"
          aria-label="透明度"
          @change="setShapeOpacity($event)"
        />
        <label class="check-pill" :class="{ disabled: isLocked }" title="仅保留描边">
          <input type="checkbox" :checked="!!shapeObject.hollow" :disabled="isLocked" @change="onShapeHollowChange" />
          <span>空心</span>
        </label>
      </div>
    </section>

    <!-- 第二区块：基础信息 -->
    <section class="prop-section">
      <div class="sec-head">
        <span class="sec-title">基础</span>
      </div>

      <div v-if="actorObject || (shapeObject && (shapeObject.shape === 'circle' || shapeObject.shape === 'arc' || shapeObject.shape === 'stack' || shapeObject.shape === 'tower' || shapeObject.shape === 'exaflare' || shapeObject.shape === 'starburst' || shapeObject.shape === 'rotate'))" class="grid-name-layer">
        <label class="inline-field">
          <span class="inline-label">名称</span>
          <input class="inline-input" maxlength="16" :disabled="isLocked" :value="selectedObject.label ?? ''" placeholder="无" aria-label="显示名称" @change="onLabelChange" />
        </label>
        <ScrubNumberInput
          label="层级"
          :value="selectedObject.layer ?? ''"
          :min="-999"
          :max="999"
          :step="1"
          :disabled="isLocked"
          placeholder="自动"
          @change="setObjectLayer($event)"
        />
      </div>

      <div v-else-if="shapeObject && shapeObject.shape === 'line'" class="grid-name-pill">
        <label class="inline-field">
          <span class="inline-label">名称</span>
          <input class="inline-input" maxlength="16" :disabled="isLocked" :value="selectedObject.label ?? ''" placeholder="无" aria-label="显示名称" @change="onLabelChange" />
        </label>
        <label class="check-pill" :class="{ disabled: isLocked }" title="直线末端显示箭头">
          <input type="checkbox" :checked="shapeObject.arrow ?? false" :disabled="isLocked" @change="onLineArrowChange" />
          <span>箭头</span>
        </label>
      </div>

      <div v-else-if="shapeObject && shapeObject.shape === 'triangle'" class="grid-name-pill">
        <label class="inline-field">
          <span class="inline-label">名称</span>
          <input class="inline-input" maxlength="16" :disabled="isLocked" :value="selectedObject.label ?? ''" placeholder="无" aria-label="显示名称" @change="onLabelChange" />
        </label>
        <label class="check-pill" :class="{ disabled: isLocked }" title="切换为直角三角形">
          <input type="checkbox" :checked="!!shapeObject.right" :disabled="isLocked" @change="onTriangleRightChange" />
          <span>直角</span>
        </label>
      </div>

      <div v-else-if="shapeObject && shapeObject.shape === 'eye'" class="grid-name-pill">
        <label class="inline-field">
          <span class="inline-label">名称</span>
          <input class="inline-input" maxlength="16" :disabled="isLocked" :value="selectedObject.label ?? ''" placeholder="无" aria-label="显示名称" @change="onLabelChange" />
        </label>
        <label class="check-pill" :class="{ disabled: isLocked }" title="切换为面向/疑惑视线标记">
          <input type="checkbox" :checked="!!shapeObject.invert" :disabled="isLocked" @change="onEyeInvertChange" />
          <span>面向</span>
        </label>
      </div>

      <template v-else-if="labelObject">
        <label class="inline-field">
          <span class="inline-label">名称</span>
          <input class="inline-input" maxlength="16" :disabled="isLocked" :value="selectedObject.label ?? ''" placeholder="无" aria-label="显示名称" @change="onLabelChange" />
        </label>
        <textarea
          class="ctextarea"
          rows="2"
          maxlength="80"
          :disabled="isLocked"
          :aria-label="`文字内容（${labelObject.text.length}/80）`"
          :placeholder="`文字内容（${labelObject.text.length}/80）`"
          :value="labelObject.text"
          @change="onLabelTextChange"
        ></textarea>
      </template>

      <label v-else class="inline-field">
        <span class="inline-label">名称</span>
        <input class="inline-input" maxlength="16" :disabled="isLocked" :value="selectedObject.label ?? ''" placeholder="无" aria-label="显示名称" @change="onLabelChange" />
      </label>
    </section>

    <!-- 第三区块：过渡 -->
    <section v-if="selectedKeyframe && livePose" class="prop-section">
      <div class="sec-head">
        <span class="sec-title">过渡</span>
      </div>
      <div class="grid-transition">
        <select class="cselect" aria-label="入场过渡" :value="transitionMode" :disabled="isLocked || !canEditTransitionHere" @change="changeTransition">
          <option value="hold">保持 (hold)</option>
          <option value="cut">瞬切 (cut)</option>
          <option value="linear">匀速 (linear)</option>
          <option value="via" :disabled="!!path.unavailable">路径 (via)</option>
        </select>
        <button
          type="button"
          class="route-btn"
          :class="{ active: path.editing }"
          :disabled="isLocked || !isOnKeyframe || !!path.unavailable"
          :title="isLocked ? '对象已锁定，请先解锁' : (isOnKeyframe ? (path.unavailable || '编辑主选对象的移动路径') : '请先停在关键帧上再编辑路径')"
          @click="path.editing ? path.finish() : path.begin()"
        >
          <UiIcon name="route" :size="12" />
          <span>{{ path.editing ? '结束' : '路径' }}</span>
          <span v-if="path.segment?.via.length" class="route-count">{{ path.segment.via.length }}</span>
        </button>
      </div>
      <div v-if="!isLocked && canEditTransitionHere && (transitionMode === 'linear' || transitionMode === 'via')" class="grid-2">
        <label class="inline-field">
          <span class="inline-label">速度</span>
          <select class="inline-input inline-select" aria-label="速度曲线" :value="activeTransition?.easing ?? 'linear'" @change="onTransitionEasingChange">
            <option value="linear">匀速</option>
            <option value="ease-in">缓入</option>
            <option value="ease-out">缓出</option>
            <option value="ease-in-out">缓入出</option>
          </select>
        </label>
        <label v-if="transitionMode === 'via'" class="inline-field">
          <span class="inline-label">形态</span>
          <select class="inline-input inline-select" aria-label="路径形态" :value="activeTransition?.curve ?? 'polyline'" @change="onTransitionCurveChange">
            <option value="polyline">折线</option>
            <option value="smooth">平滑</option>
          </select>
        </label>
      </div>
      <p v-if="transitionHint" class="sec-hint">{{ transitionHint }}</p>
    </section>
  </div>
</template>

<style scoped>
.props-compact {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 11.5px;
}

.obj-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  min-height: 22px;
}
.actor-icon {
  width: 18px;
  height: 18px;
  object-fit: contain;
  flex: none;
}
.obj-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.15;
}
.obj-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.obj-sub {
  font-size: 10.5px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.multi-pill {
  flex: none;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  border: 1px solid var(--accent-border);
  font-size: 10px;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
}
.check-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 24px;
  padding: 0 6px;
  border-radius: 6px;
  border: 1px solid var(--paper-border);
  background: rgba(255, 254, 249, 0.72);
  font-size: 10.5px;
  color: var(--text);
  cursor: pointer;
  white-space: nowrap;
  flex: none;
  user-select: none;
}
.check-pill:hover {
  border-color: var(--accent-border);
}
.check-pill input[type="checkbox"] {
  width: 11px;
  height: 11px;
  margin: 0;
}
.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  flex: none;
}
.icon-btn:hover:not(:disabled) {
  background: rgba(60, 50, 41, 0.08);
  color: var(--text);
}
.icon-btn.danger-hover:hover:not(:disabled) {
  color: var(--danger);
  background: var(--danger-soft);
}
.icon-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.icon-btn.is-hidden-active {
  color: var(--accent-strong);
  background: var(--accent-soft);
}
.icon-btn.is-lock-active {
  color: #b45309;
  background: rgba(245, 158, 11, 0.14);
}
.check-pill.disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.group-strip {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 22px;
  padding: 0 4px 0 7px;
  border-radius: 6px;
  border: 1px solid var(--paper-border);
  background: var(--paper-bg-soft);
  font-size: 10.5px;
}
.group-strip-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
  color: var(--text);
}
.strip-btn {
  flex: none;
  height: 16px;
  padding: 0 5px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--accent-strong);
  font-size: 10px;
  cursor: pointer;
  white-space: nowrap;
}
.strip-btn:hover:not(:disabled) {
  background: var(--accent-soft);
}
.strip-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.prop-section {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 6px;
  border-top: 1px solid var(--paper-border);
}
.sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  line-height: 1.15;
}
.sec-title {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text);
  letter-spacing: 0.02em;
}
.sec-badge {
  font-size: 10px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.sec-badge.live {
  color: var(--accent-strong);
  font-weight: 600;
}

.grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}
.grid-name-layer {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 5px;
}
.grid-name-pill {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 5px;
  align-items: center;
}
.grid-transition {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 5px;
  align-items: center;
}
.grid-style-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 5px;
  align-items: center;
}
.swatch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2px;
  padding: 1px 0;
}
.swatch-dot {
  width: 14px;
  height: 14px;
  padding: 0;
  border-radius: 50%;
  border: 1px solid rgba(46, 36, 24, 0.24);
  cursor: pointer;
  flex: none;
  transition: transform 0.1s ease, box-shadow 0.1s ease;
}
.swatch-dot:hover:not(:disabled) {
  transform: scale(1.15);
}
.swatch-dot.active {
  box-shadow: 0 0 0 1.5px #fffef9, 0 0 0 3px var(--accent);
}
.swatch-dot:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.inline-field {
  display: flex;
  align-items: center;
  min-width: 0;
  height: 24px;
  padding: 0 5px 0 6px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: rgba(255, 254, 249, 0.78);
  transition: border-color 0.12s, box-shadow 0.12s, background 0.12s;
}
.inline-field:hover {
  border-color: var(--accent-border);
}
.inline-field:focus-within {
  border-color: var(--accent);
  background: #fffef9;
  box-shadow: 0 0 0 2px rgba(15, 118, 110, 0.28);
}
.inline-label {
  flex: none;
  padding-right: 5px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--muted);
  line-height: 1;
  white-space: nowrap;
  user-select: none;
}
.inline-input {
  flex: 1;
  min-width: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 11.5px;
}
.inline-input::placeholder {
  color: var(--muted);
  opacity: 0.7;
}
.inline-select {
  cursor: pointer;
}
.inline-select:disabled {
  color: var(--muted);
  cursor: not-allowed;
}

.cselect {
  width: 100%;
  min-width: 0;
  height: 24px;
  padding: 0 6px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: rgba(255, 254, 249, 0.78);
  color: var(--text);
  font-size: 11.5px;
  transition: border-color 0.12s, box-shadow 0.12s, background 0.12s;
}
.cselect:hover:not(:disabled) {
  border-color: var(--accent-border);
}
.cselect:focus {
  outline: 2px solid rgba(15, 118, 110, 0.3);
  border-color: var(--accent);
  background: #fffef9;
}
.cselect:disabled {
  background: var(--surface-soft);
  color: var(--muted);
  cursor: not-allowed;
}

.ctextarea {
  width: 100%;
  min-width: 0;
  height: 40px;
  min-height: 40px;
  padding: 4px 6px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: rgba(255, 254, 249, 0.78);
  color: var(--text);
  font-size: 11.5px;
  line-height: 1.3;
  resize: none;
}
.ctextarea:hover {
  border-color: var(--accent-border);
}
.ctextarea:focus {
  outline: 2px solid rgba(15, 118, 110, 0.3);
  border-color: var(--accent);
  background: #fffef9;
}

.route-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  height: 24px;
  padding: 0 7px;
  border: 1px solid var(--accent-border);
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
}
.route-btn:hover:not(:disabled) {
  filter: brightness(0.97);
}
.route-btn.active {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}
.route-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.route-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: 999px;
  background: rgba(65, 58, 171, 0.14);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
}
.route-btn.active .route-count {
  background: rgba(255, 255, 255, 0.25);
}

.sec-hint {
  margin: 0;
  font-size: 10px;
  color: var(--muted);
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
