<script setup lang="ts">
import { computed, ref } from "vue";
import { validateScene, type Issue, type Scene } from "@xivstrat/diagram-core";
import { ApiError, createScene } from "../api";
import { navigate, parseHashToken } from "../navigation";
import { createStarterScene } from "../starter";
import {
  forgetRecentScene,
  getEditToken,
  getRecentScenes,
  rememberScene,
  saveEditToken,
  saveManageToken,
} from "../storage";

const title = ref("未命名场景");
const busy = ref(false);
const error = ref("");
const issues = ref<Issue[]>([]);
const linkInput = ref("");
const fileInput = ref<HTMLInputElement | null>(null);
const importedScene = ref<Scene | null>(null);
const importedName = ref("");
const importMessage = ref("");
const recent = ref(getRecentScenes());

const canCreate = computed(() => !busy.value && title.value.trim().length > 0);

async function createFromScene(scene: Scene): Promise<void> {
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
    navigate(`/e/${result.id}#${result.editToken}`);
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "创建场景失败，请稍后重试";
    if (err instanceof ApiError && Array.isArray(err.issues)) issues.value = err.issues as Issue[];
  } finally {
    busy.value = false;
  }
}

function createNew(): void {
  const scene = createStarterScene();
  scene.title = title.value.trim().slice(0, 60) || "未命名场景";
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
    importedName.value = file.name;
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
  <main class="page home">
    <section class="hero card">
      <div>
        <p class="eyebrow">多人实时协作的战术站位图</p>
        <h1>把“谁在什么时候站到哪里”画成可以播放的图</h1>
        <p class="muted hero-text">
          场景由场地、对象、关键帧和步骤组成。关键帧记录每个对象在某个时刻的位置，步骤说明这一帧在战术里意味着什么。
          把链接发给队友，对方可以在线观看播放过程；有编辑令牌的人可以同时修改。
        </p>
      </div>
      <div class="create-row">
        <label class="field grow" for="scene-title">
          新场景标题
          <input id="scene-title" v-model="title" class="input" maxlength="60" placeholder="例如：P3 双坦换位" @keyup.enter="canCreate && createNew()" />
        </label>
        <button class="btn primary" type="button" :disabled="!canCreate" @click="createNew">
          {{ busy ? "正在创建…" : "新建场景并开始编辑" }}
        </button>
      </div>
      <p class="muted">新建的场景会带一份可以直接动手改的双队模板。编辑器地址只在创建时保存令牌，浏览器会记住它。</p>
      <div v-if="error" class="alert">
        {{ error }}
        <ul v-if="issues.length">
          <li v-for="(issue, index) in issues" :key="`${issue.code}-${index}`">{{ issue.message }}</li>
        </ul>
      </div>
    </section>

    <div class="grid">
      <section class="card panel">
        <h2>打开已有场景</h2>
        <p class="muted">粘贴只读链接、编辑链接、管理链接，或者直接填场景 ID。</p>
        <div class="row" style="margin-top: 10px;">
          <input v-model="linkInput" class="input grow" placeholder="/e/abc123#编辑令牌" @keyup.enter="openLink" />
          <button class="btn" type="button" @click="openLink">打开</button>
        </div>

        <h2 style="margin-top: 22px;">导入本地 JSON</h2>
        <p class="muted">导入后会在服务端新建一个线上场景，原始文件不会被修改。</p>
        <div class="row" style="margin-top: 10px;">
          <button class="btn" type="button" @click="pickFile">选择 JSON 文件</button>
          <input ref="fileInput" type="file" accept="application/json,.json" hidden @change="onFileChange" />
          <button v-if="importedScene" class="btn primary" type="button" :disabled="busy" @click="createFromImport">用这份 JSON 新建场景</button>
        </div>
        <p v-if="importMessage" class="muted" style="margin-top: 6px;">{{ importMessage }}</p>
      </section>

      <section class="card panel">
        <h2>浏览器里记住的场景</h2>
        <p class="muted">这里只是本机快捷入口，清掉浏览器数据后仍可用完整链接回来。</p>
        <div v-if="recent.length" class="recent-list">
          <div v-for="item in recent" :key="item.id" class="recent-item">
            <div class="grow">
              <div class="recent-title">{{ item.title }}</div>
              <div class="muted mono">{{ item.id }} · {{ formatDate(item.savedAt) }}</div>
            </div>
            <button class="btn small" type="button" @click="openRecent(item.id)">
              {{ getEditToken(item.id) ? "编辑" : "查看" }}
            </button>
            <button class="btn small danger" type="button" @click="removeRecent(item.id)">移除</button>
          </div>
        </div>
        <p v-else class="muted" style="margin-top: 12px;">还没有记录。新建一个场景，或者在本地自己创建的场景会出现在这里。</p>
      </section>
    </div>

    <section class="card panel help">
      <h2>三种链接各做什么</h2>
      <div class="help-grid">
        <div><span class="tag">实时预览</span><p><b>/s/场景 ID</b><br />任何人拿到都能观看实时预览，编辑者继续修改时画面会更新。</p></div>
        <div><span class="tag">固定版本</span><p><b>/v/场景 ID/版本号</b><br />每次草稿通过校验且内容变化时生成，链接不会随后续编辑变化。</p></div>
        <div><span class="tag ok">编辑</span><p><b>/e/场景 ID#编辑令牌</b><br />能进入编辑器，多人同时改会实时合并。管理员可以轮换令牌，让旧链接失效。</p></div>
        <div><span class="tag warn">管理</span><p><b>/m/场景 ID#管理令牌</b><br />只能轮换编辑令牌或删除场景，不能编辑内容。创建时只显示一次，请妥善保存。</p></div>
      </div>
    </section>
  </main>
</template>

<style scoped>
.home { display: flex; flex-direction: column; gap: 18px; }
.hero { padding: 26px 28px; display: flex; flex-direction: column; gap: 14px; }
.eyebrow { color: var(--accent); font-weight: 650; font-size: 13px; letter-spacing: 0.04em; margin-bottom: 6px; }
.hero-text { max-width: 720px; font-size: 14px; }
.create-row { display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; }
.create-row .field { min-width: 220px; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
.panel { padding: 20px 22px; }
.panel h2 { margin-bottom: 4px; }
.recent-list { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
.recent-item { display: flex; gap: 8px; align-items: center; border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; }
.recent-title { font-size: 14px; font-weight: 600; }
.help-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-top: 12px; }
.help-grid p { margin-top: 8px; font-size: 13px; color: #394655; }
@media (max-width: 860px) {
  .grid, .help-grid { grid-template-columns: 1fr; }
  .hero { padding: 20px; }
}
</style>
