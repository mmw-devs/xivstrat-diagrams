<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { Issue, Scene } from "@xivstrat/diagram-core";
import { validateScene } from "@xivstrat/diagram-core";
import { readScene } from "@xivstrat/diagram-editor";
import { ApiError, getScene, getVersion, type SceneView } from "../api";
import ExportDialog from "../components/ExportDialog.vue";
import PlayerPanel from "../components/PlayerPanel.vue";
import UiIcon from "../components/UiIcon.vue";
import { connectRoom, readMembers, setLocalAwareness, type MemberInfo, type RoomConnection } from "../realtime";
import { getName } from "../storage";

const props = defineProps<{ id: string; version?: number }>();

const scene = ref<Scene | null>(null);
const version = ref<number | null>(null);
const error = ref("");
const connection = ref<"connecting" | "connected" | "closed">("connecting");
const synced = ref(false);
const invalidIssues = ref<Issue[]>([]);
const members = ref<MemberInfo[]>([]);
const copied = ref("");
const usingPolling = ref(false);
const exportOpen = ref(false);
const player = ref<InstanceType<typeof PlayerPanel> | null>(null);
const currentStepIndex = computed(() => player.value?.activeStepIndex ?? -1);
const currentStep = computed(() => scene.value?.steps?.[currentStepIndex.value]);
const currentTimeMs = computed(() => player.value?.timeMs ?? 0);
const currentTrailMode = computed(() => player.value?.trailMode ?? "active");
const fixedVersion = computed(() => props.version !== undefined);
const liveStatus = computed(() => {
  if (synced.value) return "实时同步";
  if (connection.value === "connected") return "正在同步场景…";
  if (usingPolling.value) return "实时连接中断，正在定时读取已校验版本";
  return "正在连接实时房间…";
});

const POLL_MS = 5000;

let room: RoomConnection | null = null;
let versionTimer = 0;
let disposed = false;
let polling = false;

function applyDoc(): void {
  if (!room) return;
  const raw = readScene(room.doc);
  if (!raw) return;
  const validation = validateScene(raw);
  if (validation.ok) {
    scene.value = validation.scene;
    invalidIssues.value = [];
    error.value = "";
  } else {
    invalidIssues.value = validation.issues;
  }
}

function applyView(view: SceneView): void {
  version.value = view.version;
  const validation = validateScene(view.scene);
  if (validation.ok) {
    scene.value = validation.scene;
    invalidIssues.value = [];
    error.value = "";
  } else {
    invalidIssues.value = validation.issues;
  }
}

function refreshMembers(): void {
  if (!room) return;
  members.value = readMembers(room.provider, room.doc.clientID);
}

async function refreshVersion(): Promise<void> {
  try {
    const view = await getScene(props.id);
    version.value = view.version;
  } catch {
    // 实时通道仍在工作时，版本号查询失败不打断观看。
  }
}

/** 实时房间没连上或断线时，用 HTTP 定时拉取最近的已校验版本。 */
async function pollScene(): Promise<void> {
  if (fixedVersion.value || polling || disposed) return;
  polling = true;
  try {
    const view = await getScene(props.id);
    if (disposed || fixedVersion.value || synced.value) return;
    applyView(view);
    usingPolling.value = true;
  } catch {
    // 保留当前画面；只有还没有任何场景时，初始读取的错误卡才继续可见。
  } finally {
    polling = false;
  }
}

async function copyLink(): Promise<void> {
  try {
    await navigator.clipboard.writeText(window.location.origin + window.location.pathname);
    copied.value = "已复制链接";
  } catch {
    copied.value = "无法自动复制，请手动复制地址栏里的链接";
  }
  window.setTimeout(() => (copied.value = ""), 2500);
}

function connectLive(): void {
  room = connectRoom(props.id, null);
  setLocalAwareness(room.provider, { name: getName(), role: "viewer" });
  refreshMembers();
  room.provider.awareness.on("change", refreshMembers);
  room.provider.on("status", (event: { status: string }) => {
    connection.value = event.status === "connected" ? "connected" : "connecting";
  });
  room.provider.on("connection-close", () => {
    connection.value = "closed";
    synced.value = false;
    void pollScene();
  });
  room.provider.on("sync", (isSynced: boolean) => {
    synced.value = isSynced;
    if (isSynced) {
      usingPolling.value = false;
      applyDoc();
      void refreshVersion();
    }
  });
  room.doc.on("update", applyDoc);
}

function memberFrame(member: MemberInfo): string {
  const current = scene.value;
  if (member.role !== "editor" || !current || !member.keyframeId) return "";
  const index = current.keyframes.findIndex((keyframe) => keyframe.id === member.keyframeId);
  return index < 0 ? "" : `关键帧 ${index + 1}`;
}

onMounted(async () => {
  if (props.version !== undefined) {
    try {
      const fixed = await getVersion(props.id, props.version);
      const validation = validateScene(fixed.scene);
      if (!validation.ok) throw new Error("这个版本未通过校验");
      scene.value = validation.scene;
      version.value = fixed.version;
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : err instanceof Error ? err.message : "读取场景失败";
    }
    return;
  }

  try {
    const view = await getScene(props.id);
    if (disposed) return;
    applyView(view);
  } catch (err) {
    if (disposed) return;
    error.value = err instanceof ApiError ? err.message : err instanceof Error ? err.message : "读取场景失败";
  }
  if (disposed) return;

  // 即使首次 HTTP 读取失败也继续连实时房间，房间给出合法草稿时仍可观看。
  connectLive();
  versionTimer = window.setInterval(() => {
    if (synced.value) void refreshVersion();
    else void pollScene();
  }, POLL_MS);
});

onBeforeUnmount(() => {
  disposed = true;
  window.clearInterval(versionTimer);
  if (room) {
    room.provider.awareness.off("change", refreshMembers);
    room.destroy();
    room = null;
  }
});
</script>

<template>
  <main v-if="error" class="page">
    <div class="alert" role="alert">
      <h2>无法打开场景</h2>
      <p>{{ error }}</p>
    </div>
  </main>

  <main v-else class="viewer">
    <section class="playback">
      <div v-if="invalidIssues.length" class="alert" role="alert">
        草稿未通过校验，保留最近一次有效画面。
        <ul>
          <li v-for="(issue, index) in invalidIssues.slice(0, 4)" :key="index">{{ issue.message }}</li>
        </ul>
      </div>
      <PlayerPanel ref="player" :scene="scene" />
    </section>

    <aside class="info">
      <header class="section summary">
        <h1>{{ scene?.title || "站位图" }}</h1>
        <div v-if="fixedVersion" class="status">
          <UiIcon name="lock" :size="14" />固定版本 v{{ version ?? props.version }}
        </div>
        <div v-else class="status" role="status">
          <span class="signal" :class="{ online: synced }"></span>
          {{ liveStatus }}
          <span v-if="version !== null">· 已校验 v{{ version }}</span>
        </div>
        <div class="summary-actions">
          <button class="btn" type="button" :disabled="!scene" @click="copyLink">
            <UiIcon name="link" />复制{{ fixedVersion ? "版本" : "预览" }}链接
          </button>
          <button class="btn primary" type="button" :disabled="!scene" @click="exportOpen = true">
            <UiIcon name="download" />导出
          </button>
        </div>
        <p v-if="copied" role="status" class="muted">{{ copied }}</p>
      </header>

      <section v-if="currentStep" class="section step-note">
        <div class="step-meta">
          <span>步骤 {{ currentStepIndex + 1 }} / {{ scene?.steps?.length }}</span>
          <span class="mono">{{ currentStep.atMs / 1000 }}s</span>
        </div>
        <h2>{{ currentStep.title }}</h2>
        <p v-if="currentStep.description" class="description">{{ currentStep.description }}</p>
      </section>

      <section v-if="!fixedVersion" class="section members">
        <h2><UiIcon name="users" />在线成员 <span class="muted">{{ members.length }}</span></h2>
        <div v-for="member in members" :key="member.clientId" class="member">
          <span class="party-dot" :style="{ background: member.color }"></span>
          <span class="grow">{{ member.name }}</span>
          <span v-if="memberFrame(member)" class="muted">{{ memberFrame(member) }}</span>
          <span class="member-role" :class="{ editor: member.role === 'editor' }">
            {{ member.role === "editor" ? "编辑" : "观看" }}
          </span>
        </div>
        <p v-if="!members.length" class="muted">暂无在线成员</p>
      </section>

      <footer class="section shortcuts">
        <span><kbd>空格</kbd>播放或暂停</span>
        <span><kbd>←</kbd><kbd>→</kbd>切换步骤</span>
      </footer>
    </aside>

    <ExportDialog
      v-if="scene"
      :open="exportOpen"
      :scene="scene"
      :initial-time-ms="currentTimeMs"
      :initial-trail-mode="currentTrailMode"
      :allow-json="true"
      @close="exportOpen = false"
    />
  </main>
</template>

<style scoped>
.viewer {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(270px, 22vw, 350px);
  grid-template-rows: minmax(0, 1fr);
  height: calc(100dvh - 52px);
  min-height: 360px;
}
.playback, .info { display: flex; flex-direction: column; min-width: 0; }
.playback .alert { margin: 10px; max-height: 25%; overflow: auto; }
.info {
  background: var(--surface);
  border-left: 1px solid var(--border);
  overflow: auto;
  overflow-wrap: anywhere;
  font-size: 13px;
}
.section { padding: 20px; }
.section + .section { border-top: 1px solid var(--border); }
.summary { display: grid; grid-template-columns: minmax(0, 1fr); gap: 9px; }
.summary h1 { font-size: 19px; line-height: 1.4; }
.summary-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.summary-actions .btn { flex: 1 1 auto; }
.status, .member, .members h2 { display: flex; align-items: center; gap: 8px; }
.status { flex-wrap: wrap; color: var(--muted); font-size: 12px; }
.signal { flex: 0 0 7px; height: 7px; background: var(--muted); border-radius: 50%; }
.signal.online { background: var(--ok); }
.step-meta { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: var(--accent-strong); margin-bottom: 9px; }
.step-note h2 { font-size: 16px; line-height: 1.5; }
.description { line-height: 1.8; white-space: pre-wrap; margin-top: 6px; }
.members h2 { font-size: 14px; margin-bottom: 12px; }
.member { min-height: 32px; }
.member-role { font-size: 12px; color: var(--muted); }
.member-role.editor { color: var(--accent-strong); }
.shortcuts {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
  color: var(--muted);
  font-size: 12px;
}
kbd { margin-right: 4px; border: 1px solid var(--border); background: var(--surface-soft); padding: 2px 4px; font: inherit; border-radius: 4px; }
@media (max-width: 820px) {
  .viewer { display: flex; flex-direction: column; height: auto; }
  .playback { height: clamp(310px, calc(100vw + 135px), max(310px, 100dvh - 52px)); }
  .info { border-left: 0; border-top: 1px solid var(--border); }
  .section { padding: 16px; }
  .summary { grid-template-columns: minmax(0, 1fr) auto; gap: 5px 12px; }
  .summary h1 { font-size: 16px; }
  .summary-actions { margin: 0; grid-area: 1 / 2 / 3; align-self: center; flex-wrap: nowrap; }
  .summary p { grid-column: 1 / -1; }
  .shortcuts { display: none; }
}
</style>
