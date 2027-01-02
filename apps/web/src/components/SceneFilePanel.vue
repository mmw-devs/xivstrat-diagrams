<script setup lang="ts">
import { computed, ref, shallowRef } from "vue";
import { validateScene, type Issue, type Scene } from "@xivstrat/diagram-core";
import { ApiError, createScene } from "../api";
import { navigate, parseHashToken } from "../navigation";
import { createBlankScene, createStarterScene } from "../starter";
import {
  forgetRecentScene,
  getEditToken,
  getManageToken,
  getRecentScenes,
  rememberScene,
  saveEditToken,
  saveManageToken,
} from "../storage";
import UiIcon from "./UiIcon.vue";
import { useEditorContext } from "../composables/editorContext";

const props = defineProps<{ mode: "open" | "new" | "create" }>();
const { scene: draft } = useEditorContext();
const title = ref(props.mode === "create" ? draft.value?.title || "未命名场景" : "未命名场景");
const template = ref<"blank" | "starter">("blank");
const busy = ref(false);
const unsavedLinks = ref<{ edit: string; manage: string }>();
const error = ref("");
const issues = ref<Issue[]>([]);
const linkInput = ref("");
const fileInput = ref<HTMLInputElement | null>(null);
const importedScene = shallowRef<Scene | null>(null);
const importMessage = ref("");
const recent = ref(getRecentScenes());

const canCreate = computed(() => !busy.value && title.value.trim().length > 0);

async function createFromScene(scene: Scene): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  issues.value = [];
  try {
    const validation = validateScene(scene);
    if (!validation.ok) {
      issues.value = validation.issues;
      error.value = "场景校验未通过";
      return;
    }
    const result = await createScene(validation.scene);
    saveEditToken(result.id, result.editToken);
    saveManageToken(result.id, result.manageToken);
    rememberScene(result.id, result.scene.title ?? "未命名场景");
    const edit = `/e/${result.id}#${result.editToken}`;
    if (getManageToken(result.id) !== result.manageToken || getEditToken(result.id) !== result.editToken) {
      unsavedLinks.value = { edit, manage: `/m/${result.id}#${result.manageToken}` };
      return;
    }
    navigate(edit);
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "创建场景失败，请稍后重试";
    if (err instanceof ApiError && Array.isArray(err.issues)) issues.value = err.issues as Issue[];
  } finally {
    busy.value = false;
  }
}

function absoluteUrl(path: string) {
  return new URL(path, window.location.origin).href;
}

function createNew(): void {
  const nextTitle = title.value.trim().slice(0, 80) || "未命名场景";
  const scene =
    props.mode === "create" && draft.value
      ? { ...draft.value }
      : template.value === "starter"
        ? createStarterScene()
        : createBlankScene(nextTitle);
  scene.title = nextTitle;
  void createFromScene(scene);
}

function pickFile(): void {
  fileInput.value?.click();
}

async function onFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  importedScene.value = null;
  importMessage.value = "";
  error.value = "";
  issues.value = [];
  try {
    if (file.size > 1_000_000) throw new Error("文件超过 1 MB");
    const parsed = JSON.parse(await file.text()) as unknown;
    const validation = validateScene(parsed);
    if (!validation.ok) {
      issues.value = validation.issues;
      error.value = "文件里的场景校验未通过";
      return;
    }
    importedScene.value = validation.scene;
    importMessage.value = `已读取 ${file.name}：${validation.scene.objects.length} 个对象，${validation.scene.keyframes.length} 个关键帧，${(validation.scene.steps ?? []).length} 个步骤。`;
  } catch (err) {
    error.value = err instanceof SyntaxError ? "文件不是合法的 JSON" : String(err instanceof Error ? err.message : err);
  } finally {
    input.value = "";
  }
}

function createFromImport(): void {
  if (importedScene.value) void createFromScene(importedScene.value);
}

function openLink(): void {
  error.value = "";
  issues.value = [];
  const raw = linkInput.value.trim();
  if (!raw) return;
  let url: URL;
  try {
    url = new URL(raw, window.location.origin);
  } catch {
    error.value = "链接格式不正确";
    return;
  }
  const versionMatch = /^\/v\/([A-Za-z0-9_-]+)\/(\d+)\/?$/.exec(url.pathname);
  if (versionMatch) {
    navigate(`/v/${versionMatch[1]}/${versionMatch[2]}`);
    return;
  }
  const match = /^\/(s|e|m)\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname);
  if (match) {
    const kind = match[1]!;
    const id = match[2]!;
    const token = parseHashToken(url.hash);
    if (kind === "e") {
      if (token) saveEditToken(id, token);
      const effective = token || getEditToken(id) || "";
      if (!effective) {
        error.value = "这个编辑链接缺少编辑令牌，无法打开编辑器";
        return;
      }
      navigate(`/e/${id}#${effective}`);
      return;
    }
    if (kind === "m") {
      if (token) saveManageToken(id, token);
      const effective = token || "";
      if (!effective) {
        error.value = "这个管理链接缺少管理令牌";
        return;
      }
      navigate(`/m/${id}#${effective}`);
      return;
    }
    navigate(`/s/${id}`);
    return;
  }
  if (/^[A-Za-z0-9_-]{6,64}$/.test(raw)) {
    const token = getEditToken(raw);
    navigate(token ? `/e/${raw}#${token}` : `/s/${raw}`);
    return;
  }
  error.value = "无法识别这个链接。支持 /s/…、/v/…/版本号、/e/…#令牌、/m/…#令牌 或场景 ID。";
}

function openRecent(id: string): void {
  const token = getEditToken(id);
  navigate(token ? `/e/${id}#${token}` : `/s/${id}`);
}

function removeRecent(id: string): void {
  forgetRecentScene(id);
  recent.value = getRecentScenes();
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString("zh-CN", { hour12: false });
}
</script>

<template>
  <template v-if="unsavedLinks">
    <p class="alert" role="alert">场景已创建，浏览器未能保存凭证。请在离开前保存这两个链接，管理链接丢失后无法找回。</p>
    <label class="field">
      管理链接
      <input class="input mono" readonly :value="absoluteUrl(unsavedLinks.manage)" @focus="($event.target as HTMLInputElement).select()" />
    </label>
    <label class="field">
      编辑链接
      <input class="input mono" readonly :value="absoluteUrl(unsavedLinks.edit)" @focus="($event.target as HTMLInputElement).select()" />
    </label>
    <button class="btn primary" @click="navigate(unsavedLinks.edit)">已保存，进入编辑器</button>
  </template>
  <form v-else-if="mode !== 'open'" class="stack" @submit.prevent="canCreate && createNew()">
    <label class="field">
      场景标题
      <input id="scene-title" v-model="title" class="input" autofocus maxlength="80" placeholder="例如 P3 双坦换位" />
    </label>
    <label v-if="mode === 'new'" class="field">
      初始内容
      <select v-model="template" class="input">
        <option value="blank">空白场景（推荐）</option>
        <option value="starter">双组换位（示例数据）</option>
      </select>
    </label>
    <p class="muted">
      {{
        mode === 'create'
          ? '将当前草稿保存为新的在线场景。本地草稿保留在这个标签页。'
          : template === 'blank'
            ? '从空白场地和单个首帧新建在线场景。当前场景不受影响。'
            : '使用双组换位模板（示例数据）新建在线场景。当前场景不受影响。'
      }}
      创建后可在「分享」中获取只读、编辑和管理链接。
    </p>
    <button class="btn primary" type="submit" :disabled="!canCreate">
      {{ busy ? "正在创建…" : "创建并进入编辑器" }}
    </button>
  </form>
  <template v-else>
    <form class="row" @submit.prevent="openLink">
      <input v-model="linkInput" class="input grow" aria-label="场景链接或 ID" autofocus placeholder="粘贴场景链接或输入场景 ID" />
      <button class="btn primary" :disabled="!linkInput.trim() || busy">打开</button>
    </form>
    <hr />
    <div class="row">
      <button class="btn" type="button" :disabled="busy" @click="pickFile">
        <UiIcon name="upload" :size="16" />导入 JSON
      </button>
      <input ref="fileInput" type="file" accept="application/json,.json" hidden @change="onFileChange" />
      <span class="muted">最大 1 MB</span>
    </div>
    <p v-if="importMessage" class="muted">{{ importMessage }}</p>
    <button v-if="importedScene" class="btn primary" type="button" :disabled="busy" @click="createFromImport">用这份 JSON 新建协作场景</button>
  </template>
  <div v-if="error" role="alert" class="alert">
    {{ error }}
    <ul v-if="issues.length">
      <li v-for="(issue, index) in issues" :key="index">{{ issue.message }}</li>
    </ul>
  </div>
  <template v-if="mode === 'open' && !unsavedLinks">
    <hr />
    <h3>最近场景</h3>
    <div v-for="item in recent" :key="item.id" class="row recent">
      <button class="btn flat grow" type="button" @click="openRecent(item.id)">
        <span class="grow">{{ item.title }}</span>
        <small class="muted">{{ formatDate(item.savedAt) }}</small>
        {{ getEditToken(item.id) ? "编辑" : "查看" }}
      </button>
      <button class="btn icon flat" type="button" title="仅从最近场景移除" aria-label="从最近场景移除" @click="removeRecent(item.id)">
        <UiIcon name="close" :size="16" />
      </button>
    </div>
    <p v-if="!recent.length" class="muted">此浏览器还没有最近创建的协作场景。</p>
  </template>
</template>

<style scoped>
.row { flex-wrap: nowrap; }
.recent { gap: 2px; }
.recent .grow { text-align: left; overflow: hidden; text-overflow: ellipsis; }
.recent small { font-size: 11px; }
@media (max-width: 460px) { .recent small { display: none; } }
</style>
