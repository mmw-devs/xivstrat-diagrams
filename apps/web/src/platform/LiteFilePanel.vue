<script setup lang="ts">
import { computed, ref, shallowRef } from "vue";
import { validateScene, type Issue, type Scene } from "@xivstrat/diagram-core";
import UiIcon from "../components/UiIcon.vue";
import { useEditorContext } from "../composables/editorContext";
import { useEditorHost } from "./host";

const props = defineProps<{ mode: "open" | "new" | "create" }>();
const emit = defineEmits<{ done: [] }>();

const host = useEditorHost();
const {
  isDirty,
  recentFiles,
  newBlankScene,
  loadScene,
  setSceneTitle,
  forgetRecentFile,
} = useEditorContext();

const title = ref("未命名场景");
const template = ref<"blank" | "starter">("blank");
const error = ref("");
const issues = ref<Issue[]>([]);
const busy = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const importedScene = shallowRef<Scene | null>(null);
const importedPath = ref<string | null>(null);
const importMessage = ref("");

const canCreate = computed(() => title.value.trim().length > 0);
const isNewMode = computed(() => props.mode !== "open");

function formatError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err.trim()) return err.trim();
  return fallback;
}

function confirmNew(): void {
  if (!canCreate.value) return;
  newBlankScene({
    title: title.value.trim().slice(0, 80) || "未命名场景",
    template: template.value,
  });
  emit("done");
}

async function pickFile(): Promise<void> {
  if (host.openSceneFile) {
    if (busy.value) return;
    busy.value = true;
    error.value = "";
    issues.value = [];
    importedScene.value = null;
    importedPath.value = null;
    importMessage.value = "";
    try {
      const opened = await host.openSceneFile();
      if (!opened) return;
      const validation = validateScene(opened.scene);
      if (!validation.ok) {
        issues.value = validation.issues;
        error.value = "文件里的场景校验未通过";
        return;
      }
      if (loadScene(validation.scene, { filePath: opened.filePath, markClean: true })) {
        emit("done");
      } else {
        error.value = "载入场景失败，请检查文件格式";
      }
    } catch (err) {
      error.value = formatError(err, "打开文件失败");
    } finally {
      busy.value = false;
    }
    return;
  }
  fileInput.value?.click();
}

async function onFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  importedScene.value = null;
  importedPath.value = null;
  importMessage.value = "";
  error.value = "";
  issues.value = [];
  try {
    if (file.size > 5_000_000) throw new Error("文件超过 5 MB");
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
    error.value = err instanceof SyntaxError ? "文件不是合法的 JSON" : formatError(err, "读取文件失败");
  } finally {
    input.value = "";
  }
}

function openImported(): void {
  if (!importedScene.value) return;
  if (loadScene(importedScene.value, { filePath: importedPath.value, markClean: true })) {
    emit("done");
  } else {
    error.value = "载入场景失败，请检查文件格式";
  }
}

async function openRecent(filePath: string): Promise<void> {
  if (!host.openSceneByPath || busy.value) return;
  busy.value = true;
  error.value = "";
  issues.value = [];
  try {
    const opened = await host.openSceneByPath(filePath);
    const validation = validateScene(opened.scene);
    if (!validation.ok) {
      issues.value = validation.issues;
      error.value = "文件里的场景校验未通过";
      return;
    }
    if (loadScene(validation.scene, { filePath: opened.filePath ?? filePath, markClean: true })) {
      emit("done");
    } else {
      error.value = "载入场景失败，请检查文件格式";
    }
  } catch (err) {
    const detail = formatError(err, "");
    error.value = detail
      ? `打开失败（文件可能已被移动或删除）：${detail}`
      : "打开最近文件失败，文件可能已被移动或删除";
  } finally {
    busy.value = false;
  }
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString("zh-CN", { hour12: false });
}
</script>

<template>
  <form v-if="isNewMode" class="stack" @submit.prevent="confirmNew">
    <p v-if="isDirty" class="alert" role="alert">
      当前场景有未保存修改，新建后将被替换。如需保留请先点击顶栏「保存」。
    </p>
    <label class="field">
      场景标题
      <input v-model="title" class="input" autofocus maxlength="80" placeholder="例如 P3 双坦换位" />
    </label>
    <label class="field">
      初始内容
      <select v-model="template" class="input">
        <option value="blank">空白场景（推荐）</option>
        <option value="starter">双组换位（示例数据）</option>
      </select>
    </label>
    <p class="muted">
      {{
        template === "blank"
          ? "从空白场地和单个首帧开始编排站位，可从左侧素材面板拖入角色与范围。"
          : "使用双组换位模板（示例数据）创建新的本地场景。"
      }}
      所有操作均支持撤销与重做，保存时写入 JSON 文件。
    </p>
    <button class="btn primary" type="submit" :disabled="!canCreate">
      创建并开始编辑
    </button>
  </form>
  <template v-else>
    <p v-if="isDirty" class="alert" role="alert">
      当前场景有未保存修改，打开新文件后会替换当前内容。如需保留请先点击顶栏「保存」。
    </p>
    <div class="row">
      <button class="btn" type="button" :disabled="busy" @click="pickFile">
        <UiIcon name="upload" :size="16" />{{ host.openSceneFile ? "打开场景文件" : "选择本地 JSON 文件" }}
      </button>
      <input ref="fileInput" type="file" accept="application/json,.json" hidden @change="onFileChange" />
      <span class="muted">支持 .xivstrat.json / .json，最大 5 MB</span>
    </div>
    <p v-if="importMessage" class="muted">{{ importMessage }}</p>
    <button v-if="importedScene" class="btn primary" type="button" :disabled="busy" @click="openImported">
      打开这份场景
    </button>

    <hr />
    <h3>最近打开的文件</h3>
    <div v-for="item in recentFiles" :key="item.filePath" class="row recent">
      <button
        class="btn flat grow"
        type="button"
        :disabled="busy || !host.openSceneByPath"
        :title="host.openSceneByPath ? item.filePath : '当前浏览器预览模式无法按路径直接重开'"
        @click="openRecent(item.filePath)"
      >
        <span class="grow recent-title">{{ item.title }} <small class="muted">{{ item.fileName }}</small></span>
        <small class="muted">{{ formatDate(item.openedAt) }}</small>
      </button>
      <button
        class="btn icon flat"
        type="button"
        title="从最近列表移除"
        aria-label="从最近列表移除"
        @click="forgetRecentFile(item.filePath)"
      >
        <UiIcon name="close" :size="16" />
      </button>
    </div>
    <p v-if="!recentFiles.length" class="muted">还没有最近打开或保存的本地文件记录。</p>
  </template>
  <div v-if="error" role="alert" class="alert">
    {{ error }}
    <ul v-if="issues.length">
      <li v-for="(issue, index) in issues" :key="index">{{ issue.message }}</li>
    </ul>
  </div>
</template>

<style scoped>
.row { flex-wrap: nowrap; gap: 10px; }
.recent { gap: 2px; }
.recent .grow { text-align: left; overflow: hidden; text-overflow: ellipsis; }
.recent-title { white-space: nowrap; }
.recent small { font-size: 11px; }
@media (max-width: 460px) { .recent small { display: none; } }
</style>
