<script setup lang="ts">
import type { Tone } from "@xivstrat/diagram-core";
import { TONES } from "@xivstrat/diagram-core";
import { ACTOR_ROLE_OPTIONS, resolveActorIconUrls } from "../assets";
import { TONE_LABELS } from "../composables/editorLabels";
import { objectDisplay, objectKindLabel } from "../composables/editorLabels";
import { useEditorContext } from "../composables/editorContext";
import { buildObjectContextMenu } from "../composables/editorContextMenus";
import UiIcon from "./UiIcon.vue";

const editor = useEditorContext();
const {
  objects,
  frame,
  selectedObjectIds,
  selectObject,
  openObjectInspector,
  contextMenu,
  objectAddOpen,
  newKind,
  newLabel,
  newTone,
  addObjectFromForm,
} = editor;

function onObjectClick(event: MouseEvent, objectId: string): void {
  selectObject(objectId, {
    additive: event.shiftKey || event.metaKey || event.ctrlKey,
  });
  openObjectInspector();
}

function onObjectContextMenu(event: MouseEvent, objectId: string): void {
  if (!selectedObjectIds.value.includes(objectId)) selectObject(objectId);
  contextMenu.openMenu(event.clientX, event.clientY, buildObjectContextMenu(editor, objectId));
}

function onKindChange(event: Event): void {
  newKind.value = (event.target as HTMLSelectElement).value;
}

function onLabelInput(event: Event): void {
  newLabel.value = (event.target as HTMLInputElement).value;
}

function onToneChange(event: Event): void {
  newTone.value = (event.target as HTMLSelectElement).value as Tone | "";
}
</script>

<template>
  <div class="object-panel">
    <div class="object-panel-actions">
      <span class="muted count-hint">点击对象在画布旁编辑</span>
      <button class="btn small" type="button" @click="objectAddOpen = !objectAddOpen">
        <UiIcon :name="objectAddOpen ? 'close' : 'plus'" :size="15" />{{ objectAddOpen ? "收起" : "添加" }}
      </button>
    </div>

    <div v-if="objectAddOpen" class="add-box">
      <label class="field">
        类型
        <select class="input" :value="newKind" @change="onKindChange">
          <option v-for="option in ACTOR_ROLE_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
          <option value="circle">圆形</option>
          <option value="ring">环形</option>
          <option value="sector">扇形</option>
          <option value="line">线段</option>
          <option value="label">文字</option>
        </select>
      </label>
      <label class="field">
        显示名称（可选，最多 16 字）
        <input
          class="input"
          maxlength="16"
          placeholder="例如 MT"
          :value="newLabel"
          @input="onLabelInput"
        />
      </label>
      <label class="field">
        颜色语义
        <select class="input" :value="newTone" @change="onToneChange">
          <option value="">默认</option>
          <option v-for="tone in TONES" :key="tone" :value="tone">{{ TONE_LABELS[tone] }}</option>
        </select>
      </label>
      <p class="muted">新对象会出现在当前选中的关键帧。如果当前不是第一帧，它在更早的帧里是隐藏的。</p>
      <button class="btn primary small" type="button" @click="addObjectFromForm">添加到当前关键帧</button>
    </div>

    <div class="object-list">
      <button
        v-for="object in objects"
        :key="object.id"
        type="button"
        class="object-item"
        :class="{ selected: selectedObjectIds.includes(object.id) }"
        :aria-pressed="selectedObjectIds.includes(object.id)"
        :title="object.id"
        @click="onObjectClick($event, object.id)"
        @contextmenu.prevent="onObjectContextMenu($event, object.id)"
      >
        <img
          v-if="object.kind === 'actor' && resolveActorIconUrls(object.role)?.[0]"
          class="object-icon"
          :src="resolveActorIconUrls(object.role)?.[0]"
          alt=""
          draggable="false"
        />
        <span v-else-if="object.kind === 'shape'" class="shape-dot"></span>
        <UiIcon v-else-if="object.kind !== 'actor' || object.role === 'waymark' || object.role === 'marker'" name="frame" :size="20" />
        <span class="grow object-name">{{ objectDisplay(object) }}</span>
        <span class="muted">{{ objectKindLabel(object) }}</span>
        <UiIcon v-if="frame?.poses[object.id]?.visible" name="eye" :size="15" />
        <span v-else class="muted">隐藏</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.object-panel-actions { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 8px; }
.count-hint { font-size: 11px; }
.add-box { border: 1px dashed var(--paper-border); border-radius: 10px; padding: 10px; display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; background: var(--paper-bg-soft); }
.object-panel { padding: 10px 12px 12px; }
.object-list { display: flex; flex-direction: column; gap: 2px; }
.object-item { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; border: 1px solid transparent; background: transparent; border-radius: 6px; padding: 6px 8px; cursor: pointer; font-size: 13px; }
.object-item:hover { background: var(--surface-soft); }
.object-item.selected { background: var(--accent-soft); color: var(--accent-strong); border-color: var(--accent-border); }
.object-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.object-icon, .shape-dot { width: 21px; height: 21px; object-fit: contain; flex-shrink: 0; }
.shape-dot { background: #ffbf7c70; border: 1px solid #e67c2c; border-radius: 50%; }
.object-item .muted { font-size: 12px; }
.object-item svg { color: #98938b; }
</style>
