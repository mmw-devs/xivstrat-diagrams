<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import type { SceneObject, Tone } from "@xivstrat/diagram-core";
import { TONES } from "@xivstrat/diagram-core";
import { ACTOR_ROLE_OPTIONS, resolveActorIconUrls } from "../assets";
import { TONE_LABELS } from "../composables/editorLabels";
import { objectDisplay, objectKindLabel } from "../composables/editorLabels";
import { useEditorContext } from "../composables/editorContext";
import { buildGroupContextMenu, buildObjectContextMenu } from "../composables/editorContextMenus";
import UiIcon from "./UiIcon.vue";

const editor = useEditorContext();
const {
  objects,
  frame,
  selectedObjectIds,
  selectObject,
  selectGroup,
  groupSelectedObjects,
  ungroupByName,
  renameGroup,
  toggleGroupVisibility,
  openObjectInspector,
  contextMenu,
  objectAddOpen,
  newKind,
  newLabel,
  newTone,
  addObjectFromForm,
  structureBusy,
} = editor;

type TreeEntry =
  | { kind: "group"; name: string; members: SceneObject[] }
  | { kind: "object"; object: SceneObject };

const collapsedGroups = ref<Set<string>>(new Set());
const renamingGroup = ref("");
const renameDraft = ref("");
const renameInputRef = ref<HTMLInputElement[] | HTMLInputElement | null>(null);

const treeEntries = computed<TreeEntry[]>(() => {
  const entries: TreeEntry[] = [];
  const groupMap = new Map<string, SceneObject[]>();
  for (const object of objects.value) {
    if (!object.group) {
      entries.push({ kind: "object", object });
      continue;
    }
    let bucket = groupMap.get(object.group);
    if (!bucket) {
      bucket = [];
      groupMap.set(object.group, bucket);
      entries.push({ kind: "group", name: object.group, members: bucket });
    }
    bucket.push(object);
  }
  return entries;
});

function isGroupCollapsed(name: string): boolean {
  return collapsedGroups.value.has(name);
}

function toggleGroupCollapse(name: string): void {
  const next = new Set(collapsedGroups.value);
  if (next.has(name)) next.delete(name);
  else next.add(name);
  collapsedGroups.value = next;
}

function isGroupSelected(members: SceneObject[]): boolean {
  return members.length > 0 && members.every((item) => selectedObjectIds.value.includes(item.id));
}

function isGroupPartial(members: SceneObject[]): boolean {
  const count = members.filter((item) => selectedObjectIds.value.includes(item.id)).length;
  return count > 0 && count < members.length;
}

function isGroupVisible(members: SceneObject[]): boolean {
  return members.some((item) => frame.value?.poses[item.id]?.visible ?? true);
}

function onGroupClick(event: MouseEvent, name: string): void {
  if (renamingGroup.value === name) return;
  selectGroup(name, {
    additive: event.shiftKey || event.metaKey || event.ctrlKey,
  });
  openObjectInspector();
}

function onGroupContextMenu(event: MouseEvent, name: string): void {
  contextMenu.openMenu(
    event.clientX,
    event.clientY,
    buildGroupContextMenu(editor, name, () => void startRenameGroup(name)),
  );
}

async function startRenameGroup(name: string): Promise<void> {
  renamingGroup.value = name;
  renameDraft.value = name;
  await nextTick();
  const raw = renameInputRef.value;
  const input = Array.isArray(raw) ? raw[0] : raw;
  input?.focus();
  input?.select();
}

function commitRenameGroup(oldName: string): void {
  if (renamingGroup.value !== oldName) return;
  const draft = renameDraft.value;
  renamingGroup.value = "";
  if (draft.trim() && draft.trim() !== oldName) {
    const next = renameGroup(oldName, draft);
    if (next && next !== oldName && collapsedGroups.value.has(oldName)) {
      const updated = new Set(collapsedGroups.value);
      updated.delete(oldName);
      updated.add(next);
      collapsedGroups.value = updated;
    }
  }
}

function cancelRenameGroup(): void {
  renamingGroup.value = "";
}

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
      <div class="action-buttons">
        <button
          v-if="selectedObjectIds.length >= 2"
          class="btn small"
          type="button"
          title="将当前选中对象编组（Ctrl/⌘ + G）"
          :disabled="structureBusy"
          @click="groupSelectedObjects()"
        >
          编组
        </button>
        <button class="btn small" type="button" @click="objectAddOpen = !objectAddOpen">
          <UiIcon :name="objectAddOpen ? 'close' : 'plus'" :size="15" />{{ objectAddOpen ? "收起" : "添加" }}
        </button>
      </div>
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
      <template v-for="entry in treeEntries" :key="entry.kind === 'group' ? `g:${entry.name}` : `o:${entry.object.id}`">
        <div v-if="entry.kind === 'group'" class="group-block">
          <div
            class="group-row"
            :class="{ selected: isGroupSelected(entry.members), partial: isGroupPartial(entry.members) }"
            @click="onGroupClick($event, entry.name)"
            @contextmenu.prevent="onGroupContextMenu($event, entry.name)"
          >
            <button
              type="button"
              class="group-chevron"
              :class="{ collapsed: isGroupCollapsed(entry.name) }"
              :aria-expanded="!isGroupCollapsed(entry.name)"
              :aria-label="isGroupCollapsed(entry.name) ? `展开编组 ${entry.name}` : `折叠编组 ${entry.name}`"
              @click.stop="toggleGroupCollapse(entry.name)"
            >
              ▾
            </button>
            <input
              v-if="renamingGroup === entry.name"
              ref="renameInputRef"
              v-model="renameDraft"
              type="text"
              maxlength="24"
              class="group-rename-input grow"
              @click.stop
              @keydown.enter.prevent="commitRenameGroup(entry.name)"
              @keydown.escape.prevent="cancelRenameGroup"
              @blur="commitRenameGroup(entry.name)"
            />
            <span
              v-else
              class="grow group-name"
              :title="`${entry.name}（双击重命名）`"
              @dblclick.stop="startRenameGroup(entry.name)"
            >
              {{ entry.name }}
            </span>
            <span class="muted group-count">{{ entry.members.length }}</span>
            <button
              type="button"
              class="group-action"
              :title="isGroupVisible(entry.members) ? '整组隐藏' : '整组显示'"
              :aria-label="isGroupVisible(entry.members) ? '整组隐藏' : '整组显示'"
              @click.stop="toggleGroupVisibility(entry.name)"
            >
              <UiIcon v-if="isGroupVisible(entry.members)" name="eye" :size="14" />
              <span v-else class="muted hidden-label">隐</span>
            </button>
            <button
              type="button"
              class="group-action ungroup-btn"
              title="解散编组"
              aria-label="解散编组"
              :disabled="structureBusy"
              @click.stop="ungroupByName(entry.name)"
            >
              <UiIcon name="close" :size="12" />
            </button>
          </div>
          <div v-if="!isGroupCollapsed(entry.name)" class="group-members">
            <button
              v-for="object in entry.members"
              :key="object.id"
              type="button"
              class="object-item is-member"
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

        <button
          v-else
          type="button"
          class="object-item"
          :class="{ selected: selectedObjectIds.includes(entry.object.id) }"
          :aria-pressed="selectedObjectIds.includes(entry.object.id)"
          :title="entry.object.id"
          @click="onObjectClick($event, entry.object.id)"
          @contextmenu.prevent="onObjectContextMenu($event, entry.object.id)"
        >
          <img
            v-if="entry.object.kind === 'actor' && resolveActorIconUrls(entry.object.role)?.[0]"
            class="object-icon"
            :src="resolveActorIconUrls(entry.object.role)?.[0]"
            alt=""
            draggable="false"
          />
          <span v-else-if="entry.object.kind === 'shape'" class="shape-dot"></span>
          <UiIcon v-else-if="entry.object.kind !== 'actor' || entry.object.role === 'waymark' || entry.object.role === 'marker'" name="frame" :size="20" />
          <span class="grow object-name">{{ objectDisplay(entry.object) }}</span>
          <span class="muted">{{ objectKindLabel(entry.object) }}</span>
          <UiIcon v-if="frame?.poses[entry.object.id]?.visible" name="eye" :size="15" />
          <span v-else class="muted">隐藏</span>
        </button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.object-panel-actions { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 8px; }
.action-buttons { display: flex; align-items: center; gap: 4px; }
.count-hint { font-size: 11px; }
.add-box { border: 1px dashed var(--paper-border); border-radius: 10px; padding: 10px; display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; background: var(--paper-bg-soft); }
.object-panel { padding: 10px 12px 12px; }
.object-list { display: flex; flex-direction: column; gap: 2px; }
.group-block { display: flex; flex-direction: column; gap: 1px; margin: 2px 0; }
.group-row {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 6px 5px 4px;
  border-radius: 7px;
  border: 1px solid var(--paper-border);
  background: var(--paper-bg-soft);
  cursor: pointer;
  font-size: 12px;
}
.group-row:hover { border-color: var(--accent-border); }
.group-row.selected { background: var(--accent-soft); color: var(--accent-strong); border-color: var(--accent-border); }
.group-row.partial { border-color: var(--accent-border); }
.group-chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  font-size: 12px;
  transition: transform 0.12s ease;
  flex-shrink: 0;
}
.group-chevron.collapsed { transform: rotate(-90deg); }
.group-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.group-rename-input {
  min-width: 0;
  font-size: 12px;
  font-weight: 600;
  padding: 1px 5px;
  border: 1px solid var(--accent);
  border-radius: 4px;
  background: var(--paper-bg-strong);
  color: var(--text);
}
.group-count { font-size: 11px; padding: 0 4px; }
.group-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 5px;
  padding: 0;
  background: transparent;
  color: #98938b;
  cursor: pointer;
  flex-shrink: 0;
}
.group-action:hover { background: rgba(60, 50, 41, 0.08); color: var(--text); }
.group-action.ungroup-btn:hover { color: var(--danger); background: var(--danger-soft); }
.hidden-label { font-size: 11px; }
.group-members { display: flex; flex-direction: column; gap: 1px; padding-left: 14px; border-left: 1px solid var(--paper-border); margin-left: 12px; }
.object-item { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; border: 1px solid transparent; background: transparent; border-radius: 6px; padding: 6px 8px; cursor: pointer; font-size: 13px; }
.object-item.is-member { padding: 5px 7px; gap: 8px; }
.object-item:hover { background: var(--surface-soft); }
.object-item.selected { background: var(--accent-soft); color: var(--accent-strong); border-color: var(--accent-border); }
.object-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.object-icon, .shape-dot { width: 21px; height: 21px; object-fit: contain; flex-shrink: 0; }
.shape-dot { background: #ffbf7c70; border: 1px solid #e67c2c; border-radius: 50%; }
.object-item .muted { font-size: 12px; }
.object-item svg { color: #98938b; }
</style>
