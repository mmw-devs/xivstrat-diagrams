<script setup lang="ts">
import { computed } from "vue";
import { TONES } from "@xivstrat/diagram-core";
import { ACTOR_ROLE_OPTIONS, actorRoleLabel, resolveActorIconUrls } from "../assets";
import { TONE_LABELS, TONE_SWATCHES } from "../composables/editorLabels";
import { useEditorContext } from "../composables/editorContext";
import NumberStepper from "./NumberStepper.vue";

const editor = useEditorContext();
const {
  scene,
  selectedObject,
  selectedObjectIds,
  objects,
  selectedKeyframe,
  isFirstKeyframe,
  activePose,
  activeExplicitState,
  activeTransition,
  transitionMode,
  canEditTransition,
  actorObject,
  labelObject,
  shapeObject,
  shapeNumber,
  round1,
  patchSelected,
  removeSelectedObject,
  pendingDelete,
  confirmDelete,
  cancelDelete,
  onLabelChange,
  onToneChange,
  onLayerChange,
  onRoleChange,
  onSizeChange,
  onLabelTextChange,
  onShapeNumberChange,
  onLineArrowChange,
  onPoseXChange,
  onPoseYChange,
  onPoseRotationChange,
  onVisibleChange,
  onTransitionChange,
} = editor;

const actorIcons = computed(() =>
  actorObject.value ? resolveActorIconUrls(actorObject.value.role) ?? [] : [],
);

/** 复用按 Event 读取输入值的处理器：把步进组件回调的值包成带 target.value 的事件对象。 */
function inputEvent(value: string): Event {
  return { target: { value } } as unknown as Event;
}
</script>

<template>
  <div v-if="selectedObject" :key="`props-${selectedObject.id}`" class="details-box">
    <p v-if="selectedObjectIds.length > 1" class="muted multi-hint">
      已选中 {{ selectedObjectIds.length }} 个对象，这里编辑主选中对象「{{ selectedObject.label ?? selectedObject.id }}」；画布拖动会同时移动全部选中对象。
    </p>
    <div class="panel-head">
      <h3>对象属性</h3>
      <button class="btn small danger" type="button" :disabled="objects.length <= 1" @click="removeSelectedObject">删除对象</button>
    </div>
    <div v-if="pendingDelete?.kind === 'object'" class="alert confirm-bar">
      <span>将删除对象「{{ pendingDelete.label }}」。删除属于结构操作，不进入本地撤销（Ctrl/Cmd+Z），删除后无法在编辑器内恢复。</span>
      <div class="row confirm-actions">
        <button class="btn small danger" type="button" @click="confirmDelete">确认删除</button>
        <button class="btn small" type="button" @click="cancelDelete">取消</button>
      </div>
    </div>
    <label class="field">
      显示名称（可选，最多 16 字）
      <input class="input" maxlength="16" :value="selectedObject.label ?? ''" placeholder="留空不显示" @change="onLabelChange" />
    </label>
    <div class="field">
      <span class="field-label">颜色语义</span>
      <div class="tone-grid" role="radiogroup" aria-label="颜色语义">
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
      层级（-999…999）
      <NumberStepper
        :value="selectedObject.layer ?? ''"
        :min="-999"
        :max="999"
        :step="1"
        placeholder="自动"
        @change="onLayerChange(inputEvent($event))"
      />
    </label>

    <template v-if="actorObject">
      <div class="actor-preview">
        <img
          v-for="url in actorIcons"
          :key="url"
          class="actor-preview-icon"
          :src="url"
          :alt="actorRoleLabel(actorObject.role)"
          draggable="false"
        />
        <span class="muted">{{ actorRoleLabel(actorObject.role) }}</span>
        <span v-if="!actorIcons.length" class="muted">（这个角色没有内置图标）</span>
      </div>
      <label class="field">
        角色
        <select class="input" :value="actorObject.role" @change="onRoleChange">
          <option v-for="option in ACTOR_ROLE_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </label>
      <label class="field">
        尺寸（可选，大于 0）
        <NumberStepper
          :value="actorObject.size ?? ''"
          :min="1"
          :step="5"
          placeholder="使用默认尺寸"
          @change="onSizeChange(inputEvent($event))"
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
          半径（> 0）
          <NumberStepper
            :value="shapeNumber('radius') ?? ''"
            :min="1"
            :step="5"
            @change="onShapeNumberChange(inputEvent($event), 'radius')"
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
              @change="onShapeNumberChange(inputEvent($event), 'innerRadius')"
            />
          </label>
          <label class="field">
            外半径
            <NumberStepper
              :value="shapeNumber('outerRadius') ?? ''"
              :min="1"
              :step="5"
              @change="onShapeNumberChange(inputEvent($event), 'outerRadius')"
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
              @change="onShapeNumberChange(inputEvent($event), 'radius')"
            />
          </label>
          <label class="field">
            角度（0–360）
            <NumberStepper
              :value="shapeNumber('angle') ?? ''"
              :min="1"
              :max="360"
              :step="15"
              @change="onShapeNumberChange(inputEvent($event), 'angle')"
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
              @change="onShapeNumberChange(inputEvent($event), 'length')"
            />
          </label>
          <label class="field">
            线宽
            <NumberStepper
              :value="shapeNumber('width') ?? ''"
              :min="1"
              :step="1"
              @change="onShapeNumberChange(inputEvent($event), 'width')"
            />
          </label>
        </div>
        <label class="field-row">
          <input type="checkbox" :checked="shapeObject.arrow ?? false" @change="onLineArrowChange" />
          <span>末端带箭头</span>
        </label>
      </template>
    </template>

    <div v-if="selectedKeyframe && activePose" class="pose-box">
      <div class="panel-head">
        <h3>当前帧姿态</h3>
        <span class="muted">关键帧 {{ Math.round(selectedKeyframe.atMs) }} ms</span>
      </div>
      <div class="pose-grid">
        <label class="field">
          x（0–{{ scene?.arena.width }}）
          <NumberStepper
            :value="round1(activePose.x)"
            :min="0"
            :max="scene?.arena.width"
            :step="1"
            @change="onPoseXChange(inputEvent($event))"
          />
        </label>
        <label class="field">
          y（0–{{ scene?.arena.height }}）
          <NumberStepper
            :value="round1(activePose.y)"
            :min="0"
            :max="scene?.arena.height"
            :step="1"
            @change="onPoseYChange(inputEvent($event))"
          />
        </label>
        <label class="field">
          朝向（度）
          <NumberStepper
            :value="round1(activePose.rotation)"
            :step="15"
            @change="onPoseRotationChange(inputEvent($event))"
          />
        </label>
        <label class="field-row" style="align-self: end; padding-bottom: 6px;">
          <input type="checkbox" :checked="activePose.visible" @change="onVisibleChange" />
          <span>在这一帧显示</span>
        </label>
      </div>

      <label class="field">
        从上一帧进入本帧的过渡
        <select class="input" :value="transitionMode" :disabled="!canEditTransition" @change="onTransitionChange">
          <option value="hold">hold（保持到上一帧结束，再跳到本帧）</option>
          <option value="cut">cut（在帧边界瞬间切换）</option>
          <option value="linear">linear（在上一帧到本帧之间匀速移动）</option>
          <option v-if="activeTransition?.mode === 'via'" value="via">via（保留原有途经点；改成其他模式会丢失途经点）</option>
        </select>
      </label>
      <p v-if="isFirstKeyframe" class="muted">第一帧没有“进入本帧”的过渡。</p>
      <p v-else-if="!activeExplicitState" class="muted">这个对象在本帧没有独立姿态，沿用了上一帧。修改位置、朝向或显隐后会写入本帧，之后才能设置过渡。</p>
      <p v-else class="muted">修改上述姿态会写在本帧上；对象在本帧没有独立姿态时，播放时沿用上一帧。</p>
    </div>
  </div>
</template>

<style scoped>
.multi-hint { margin: 0 0 6px; font-size: 12px; }
.confirm-bar { display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
.confirm-actions { gap: 6px; }
.panel-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.panel-head h2, .panel-head h3 { margin: 0; }
.details-box, .pose-box { border-top: 1px solid var(--border); margin-top: 10px; padding-top: 10px; display: flex; flex-direction: column; gap: 8px; }
.pose-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.field-label { font-size: 12px; color: var(--muted); }
.tone-grid { display: flex; flex-wrap: wrap; gap: 4px; }
.tone-chip { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface); padding: 2px 8px; font-size: 12px; cursor: pointer; color: inherit; }
.tone-chip:hover { border-color: #9db4d6; }
.tone-chip.active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-strong); font-weight: 600; }
.tone-dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; flex-shrink: 0; }
.tone-dot.default-dot { border: 1px dashed #94a3b8; }
.actor-preview { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface-soft); }
.actor-preview-icon { width: 34px; height: 34px; object-fit: contain; }
</style>
