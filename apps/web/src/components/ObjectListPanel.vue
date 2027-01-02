<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import type { SceneObject, Tone } from "@xivstrat/diagram-core";
import { TONES } from "@xivstrat/diagram-core";
import { ACTOR_ROLE_OPTIONS, actorRoleLabel, resolveActorIconUrls } from "../assets";
import { TONE_LABELS } from "../composables/editorLabels";
import { objectDisplay, objectKindLabel } from "../composables/editorLabels";
import { useEditorContext } from "../composables/editorContext";
import { buildGroupContextMenu, buildObjectContextMenu } from "../composables/editorContextMenus";
import ShapePresetIcon from "./ShapePresetIcon.vue";
import UiIcon from "./UiIcon.vue";

const editor = useEditorContext();
const {
  objects,
  frame,
  playback,
  selectedObjectIds,
  selectObject,
  selectGroup,
  groupSelectedObjects,
  ungroupByName,
  renameGroup,
  toggleObjectVisibility,
  toggleGroupVisibility,
  toggleObjectLock,
  toggleGroupLock,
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
const searchQuery = ref("");

const isSearching = computed(() => searchQuery.value.trim().length > 0);

function clearSearch(event?: KeyboardEvent): void {
  searchQuery.value = "";
  if (event?.target instanceof HTMLElement) event.target.blur();
}

function isObjectVisible(objectId: string): boolean {
  return (playback.displayFrame.value ?? frame.value)?.poses[objectId]?.visible ?? true;
}

function objectMatchesQuery(object: SceneObject, query: string): boolean {
  const haystacks = [
    object.id,
    object.label ?? "",
    objectDisplay(object),
    objectKindLabel(object),
    object.group ?? "",
    object.locked ? "锁定 locked" : "",
    !isObjectVisible(object.id) ? "隐藏 hidden" : "",
    object.kind === "actor" ? `${object.role} ${actorRoleLabel(object.role)}` : "",
    object.kind === "label" ? object.text : "",
  ];
  return haystacks.some((text) => text.toLowerCase().includes(query));
}

const treeEntries = computed<TreeEntry[]>(() => {
  const query = searchQuery.value.trim().toLowerCase();
  const entries: TreeEntry[] = [];
  const groupMap = new Map<string, SceneObject[]>();
  for (const object of objects.value) {
    if (!object.group) {
      if (!query || objectMatchesQuery(object, query)) {
        entries.push({ kind: "object", object });
      }
      continue;
    }
    const groupMatched = query && object.group.toLowerCase().includes(query);
    if (query && !groupMatched && !objectMatchesQuery(object, query)) continue;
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
  return isSearching.value ? false : collapsedGroups.value.has(name);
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
  return members.some((item) => isObjectVisible(item.id));
}

function isGroupAllLocked(members: SceneObject[]): boolean {
  return members.length > 0 && members.every((item) => !!item.locked);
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
    <div class="panel-search">
      <input
        v-model="searchQuery"
        type="search"
        class="panel-search-input"
        placeholder="搜索对象或编组…"
        aria-label="搜索对象"
        @keydown.escape.prevent="clearSearch($event)"
      />
      <button
        v-if="searchQuery"
        type="button"
        class="panel-search-clear"
        aria-label="清空对象搜索"
        @click="clearSearch()"
      >
        ×
      </button>
    </div>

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
          <option value="arc">扇环</option>
          <option value="rect">矩形</option>
          <option value="line">直线</option>
          <option value="triangle">三角形</option>
          <option value="right-triangle">直角三角形</option>
          <option value="polygon">多边形</option>
          <option value="stack">分摊</option>
          <option value="line-stack">直线分摊</option>
          <option value="knockback">击退</option>
          <option value="line-knockback">直线击退</option>
          <option value="line-knock-away">双侧击退</option>
          <option value="proximity">距离衰减</option>
          <option value="tower">踩塔</option>
          <option value="eye">视线</option>
          <option value="exaflare">地火</option>
          <option value="starburst">星芒</option>
          <option value="rotate-cw">顺时针</option>
          <option value="rotate-ccw">逆时针</option>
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

    <div v-if="isSearching && treeEntries.length === 0" class="object-empty">
      <span>未找到匹配的对象</span>
      <button type="button" class="btn flat small" @click="clearSearch()">清空搜索</button>
    </div>

    <div class="object-list">
      <template v-for="entry in treeEntries" :key="entry.kind === 'group' ? `g:${entry.name}` : `o:${entry.object.id}`">
        <div v-if="entry.kind === 'group'" class="group-block">
          <div
            class="group-row"
            :class="{
              selected: isGroupSelected(entry.members),
              partial: isGroupPartial(entry.members),
              'is-locked': isGroupAllLocked(entry.members),
            }"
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
            <div class="row-actions">
              <button
                type="button"
                class="row-icon-btn"
                :class="{ 'is-hidden-active': !isGroupVisible(entry.members) }"
                :disabled="structureBusy || isGroupAllLocked(entry.members)"
                :aria-pressed="isGroupVisible(entry.members)"
                :title="isGroupAllLocked(entry.members) ? '整组已锁定，请先解锁' : (isGroupVisible(entry.members) ? '整组隐藏' : '整组显示')"
                :aria-label="isGroupVisible(entry.members) ? '整组隐藏' : '整组显示'"
                @click.stop="toggleGroupVisibility(entry.name)"
              >
                <UiIcon :name="isGroupVisible(entry.members) ? 'eye' : 'eyeOff'" :size="13" />
              </button>
              <button
                type="button"
                class="row-icon-btn"
                :class="{ 'is-lock-active': isGroupAllLocked(entry.members) }"
                :disabled="structureBusy"
                :aria-pressed="isGroupAllLocked(entry.members)"
                :title="isGroupAllLocked(entry.members) ? '解锁整组' : '锁定整组'"
                :aria-label="isGroupAllLocked(entry.members) ? '解锁整组' : '锁定整组'"
                @click.stop="toggleGroupLock(entry.name)"
              >
                <UiIcon :name="isGroupAllLocked(entry.members) ? 'lock' : 'unlock'" :size="13" />
              </button>
              <button
                type="button"
                class="row-icon-btn danger-hover"
                title="解散编组"
                aria-label="解散编组"
                :disabled="structureBusy"
                @click.stop="ungroupByName(entry.name)"
              >
                <UiIcon name="close" :size="12" />
              </button>
            </div>
          </div>
          <div v-if="!isGroupCollapsed(entry.name)" class="group-members">
            <div
              v-for="object in entry.members"
              :key="object.id"
              role="button"
              tabindex="0"
              class="object-item is-member"
              :class="{
                selected: selectedObjectIds.includes(object.id),
                'is-locked': !!object.locked,
                'is-hidden': !isObjectVisible(object.id),
              }"
              :aria-pressed="selectedObjectIds.includes(object.id)"
              :title="object.locked ? `${object.id}（已锁定）` : object.id"
              @click="onObjectClick($event, object.id)"
              @keydown.enter.self.prevent="onObjectClick($event as unknown as MouseEvent, object.id)"
              @keydown.space.self.prevent="onObjectClick($event as unknown as MouseEvent, object.id)"
              @contextmenu.prevent="onObjectContextMenu($event, object.id)"
            >
              <img
                v-if="object.kind === 'actor' && resolveActorIconUrls(object.role)?.[0]"
                class="object-icon"
                :src="resolveActorIconUrls(object.role)?.[0]"
                alt=""
                draggable="false"
              />
              <svg v-else-if="object.kind === 'actor' && object.role === 'waymark'" class="object-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 3 L21 12 L12 21 L3 12 Z" fill="#f59e0b" stroke="#b45309" stroke-width="1.5" stroke-linejoin="round" />
              </svg>
              <svg v-else-if="object.kind === 'actor' && object.role === 'marker'" class="object-icon" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="5" fill="#f59e0b" />
              </svg>
              <ShapePresetIcon v-else-if="object.kind === 'shape'" :object="object" :size="20" class="object-icon" />
              <UiIcon v-else name="frame" :size="20" />
              <span class="grow object-name">{{ objectDisplay(object) }}</span>
              <span class="muted object-kind">{{ objectKindLabel(object) }}</span>
              <div class="row-actions">
                <button
                  type="button"
                  class="row-icon-btn"
                  :class="{ 'is-hidden-active': !isObjectVisible(object.id) }"
                  :disabled="!!object.locked || structureBusy"
                  :aria-pressed="isObjectVisible(object.id)"
                  :title="object.locked ? '对象已锁定，请先解锁' : (isObjectVisible(object.id) ? '隐藏对象' : '显示对象')"
                  :aria-label="isObjectVisible(object.id) ? `隐藏 ${objectDisplay(object)}` : `显示 ${objectDisplay(object)}`"
                  @click.stop="toggleObjectVisibility(object.id)"
                >
                  <UiIcon :name="isObjectVisible(object.id) ? 'eye' : 'eyeOff'" :size="13" />
                </button>
                <button
                  type="button"
                  class="row-icon-btn"
                  :class="{ 'is-lock-active': !!object.locked }"
                  :disabled="structureBusy"
                  :aria-pressed="!!object.locked"
                  :title="object.locked ? '解锁对象' : '锁定对象'"
                  :aria-label="object.locked ? `解锁 ${objectDisplay(object)}` : `锁定 ${objectDisplay(object)}`"
                  @click.stop="toggleObjectLock(object.id)"
                >
                  <UiIcon :name="object.locked ? 'lock' : 'unlock'" :size="13" />
                </button>
              </div>
            </div>
          </div>
        </div>

        <div
          v-else
          role="button"
          tabindex="0"
          class="object-item"
          :class="{
            selected: selectedObjectIds.includes(entry.object.id),
            'is-locked': !!entry.object.locked,
            'is-hidden': !isObjectVisible(entry.object.id),
          }"
          :aria-pressed="selectedObjectIds.includes(entry.object.id)"
          :title="entry.object.locked ? `${entry.object.id}（已锁定）` : entry.object.id"
          @click="onObjectClick($event, entry.object.id)"
          @keydown.enter.self.prevent="onObjectClick($event as unknown as MouseEvent, entry.object.id)"
          @keydown.space.self.prevent="onObjectClick($event as unknown as MouseEvent, entry.object.id)"
          @contextmenu.prevent="onObjectContextMenu($event, entry.object.id)"
        >
          <img
            v-if="entry.object.kind === 'actor' && resolveActorIconUrls(entry.object.role)?.[0]"
            class="object-icon"
            :src="resolveActorIconUrls(entry.object.role)?.[0]"
            alt=""
            draggable="false"
          />
          <svg v-else-if="entry.object.kind === 'actor' && entry.object.role === 'waymark'" class="object-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3 L21 12 L12 21 L3 12 Z" fill="#f59e0b" stroke="#b45309" stroke-width="1.5" stroke-linejoin="round" />
          </svg>
          <svg v-else-if="entry.object.kind === 'actor' && entry.object.role === 'marker'" class="object-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="5" fill="#f59e0b" />
          </svg>
          <ShapePresetIcon v-else-if="entry.object.kind === 'shape'" :object="entry.object" :size="20" class="object-icon" />
          <UiIcon v-else name="frame" :size="20" />
          <span class="grow object-name">{{ objectDisplay(entry.object) }}</span>
          <span class="muted object-kind">{{ objectKindLabel(entry.object) }}</span>
          <div class="row-actions">
            <button
              type="button"
              class="row-icon-btn"
              :class="{ 'is-hidden-active': !isObjectVisible(entry.object.id) }"
              :disabled="!!entry.object.locked || structureBusy"
              :aria-pressed="isObjectVisible(entry.object.id)"
              :title="entry.object.locked ? '对象已锁定，请先解锁' : (isObjectVisible(entry.object.id) ? '隐藏对象' : '显示对象')"
              :aria-label="isObjectVisible(entry.object.id) ? `隐藏 ${objectDisplay(entry.object)}` : `显示 ${objectDisplay(entry.object)}`"
              @click.stop="toggleObjectVisibility(entry.object.id)"
            >
              <UiIcon :name="isObjectVisible(entry.object.id) ? 'eye' : 'eyeOff'" :size="13" />
            </button>
            <button
              type="button"
              class="row-icon-btn"
              :class="{ 'is-lock-active': !!entry.object.locked }"
              :disabled="structureBusy"
              :aria-pressed="!!entry.object.locked"
              :title="entry.object.locked ? '解锁对象' : '锁定对象'"
              :aria-label="entry.object.locked ? `解锁 ${objectDisplay(entry.object)}` : `锁定 ${objectDisplay(entry.object)}`"
              @click.stop="toggleObjectLock(entry.object.id)"
            >
              <UiIcon :name="entry.object.locked ? 'lock' : 'unlock'" :size="13" />
            </button>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.panel-search { position: relative; display: flex; align-items: center; margin-bottom: 8px; }
.panel-search-input {
  width: 100%;
  height: 26px;
  padding: 0 24px 0 8px;
  border: 1px solid var(--paper-border);
  border-radius: 7px;
  background: rgba(255, 254, 249, 0.78);
  font-size: 11.5px;
  color: var(--text);
}
.panel-search-input:focus { outline: 2px solid rgba(15, 118, 110, 0.24); border-color: var(--accent); background: #fffef9; }
.panel-search-input::-webkit-search-cancel-button { display: none; }
.panel-search-clear {
  position: absolute;
  right: 4px;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--muted);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}
.panel-search-clear:hover { background: rgba(60, 50, 41, 0.08); color: var(--text); }
.object-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 18px 8px;
  font-size: 12px;
  color: var(--muted);
}
.object-panel-actions { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 8px; }
.action-buttons { display: flex; align-items: center; gap: 4px; }
.count-hint { font-size: 11px; }
.add-box { border: 1px dashed var(--paper-border); border-radius: 10px; padding: 10px; display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; background: var(--paper-bg-soft); }
.object-panel { padding: var(--panel-body-padding); }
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
.group-row.is-locked { border-color: rgba(217, 119, 6, 0.55); }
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
.group-count { font-size: 11px; padding: 0 3px; flex-shrink: 0; }
.row-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}
.row-icon-btn {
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
  flex-shrink: 0;
  transition: opacity 0.12s ease, background 0.12s ease, color 0.12s ease;
}
.row-icon-btn:hover:not(:disabled) {
  background: rgba(60, 50, 41, 0.08);
  color: var(--text);
}
.row-icon-btn.danger-hover:hover:not(:disabled) {
  color: var(--danger);
  background: var(--danger-soft);
}
.row-icon-btn.is-hidden-active {
  color: var(--accent-strong);
  background: var(--accent-soft);
}
.row-icon-btn.is-lock-active {
  color: #b45309;
  background: rgba(245, 158, 11, 0.14);
}
.row-icon-btn:disabled {
  cursor: not-allowed;
}
.group-members { display: flex; flex-direction: column; gap: 1px; padding-left: 12px; border-left: 1px solid var(--paper-border); margin-left: 11px; }
.object-item { display: flex; align-items: center; gap: 6px; width: 100%; text-align: left; border: 1px solid transparent; background: transparent; border-radius: 6px; padding: 5px 6px; cursor: pointer; font-size: 12.5px; }
.object-item.is-member { padding: 4px 5px; gap: 6px; }
.object-item:hover { background: var(--surface-soft); }
.object-item.selected { background: var(--accent-soft); color: var(--accent-strong); border-color: var(--accent-border); }
.object-item.is-locked { border-color: rgba(217, 119, 6, 0.42); }
.object-item.is-locked .object-name { color: var(--muted); }
.object-item.is-hidden .object-name,
.object-item.is-hidden .object-icon,
.object-item.is-hidden .shape-dot { opacity: 0.58; }
.object-item .row-icon-btn,
.group-row .row-icon-btn { opacity: 0; }
.object-item:hover .row-icon-btn,
.group-row:hover .row-icon-btn,
.row-icon-btn:focus-visible { opacity: 1; }
.object-item:hover .row-icon-btn:disabled,
.group-row:hover .row-icon-btn:disabled,
.row-icon-btn:focus-visible:disabled { opacity: 0.42; }
.object-item .row-icon-btn.is-hidden-active,
.group-row .row-icon-btn.is-hidden-active,
.object-item .row-icon-btn.is-lock-active,
.group-row .row-icon-btn.is-lock-active { opacity: 1; }
.object-item .row-icon-btn.is-hidden-active:disabled,
.group-row .row-icon-btn.is-hidden-active:disabled { opacity: 0.65; }
@media (hover: none) {
  .object-item .row-icon-btn,
  .group-row .row-icon-btn { opacity: 1; }
  .object-item .row-icon-btn:disabled,
  .group-row .row-icon-btn:disabled { opacity: 0.42; }
  .object-item .row-icon-btn.is-hidden-active:disabled,
  .group-row .row-icon-btn.is-hidden-active:disabled { opacity: 0.65; }
}
.object-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.object-kind { flex-shrink: 0; font-size: 11px; }
.object-icon, .shape-dot { width: 20px; height: 20px; object-fit: contain; flex-shrink: 0; }
.shape-dot { background: #ffbf7c70; border: 1px solid #e67c2c; border-radius: 50%; }
.object-item > .ui-icon { color: #98938b; flex-shrink: 0; }
</style>
