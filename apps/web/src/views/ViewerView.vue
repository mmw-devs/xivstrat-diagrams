<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { Issue, Scene } from "@xivstrat/diagram-core";
import { validateScene } from "@xivstrat/diagram-core";
import { readScene } from "@xivstrat/diagram-editor";
import { ApiError, getScene, getVersion, type SceneView } from "../api";
import PlayerPanel from "../components/PlayerPanel.vue";
import { connectRoom, readMembers, setLocalAwareness, type MemberInfo, type RoomConnection } from "../realtime";
import { getName } from "../storage";

const props = defineProps<{ id: string; version?: number }>();

const scene = ref<Scene | null>(null);
const version = ref<number | null>(null);
const error = ref("");
const connection = ref<"connecting" | "connected" | "closed">("connecting");
const synced = ref(props.version === undefined);
const invalidIssues = ref<Issue[]>([]);
const members = ref<MemberInfo[]>([]);
const copied = ref("");
const usingPolling = ref(false);
const pageUrl = computed(() => window.location.href);
const fixedVersion = computed(() => props.version !== undefined);
const liveStatus = computed(() => {
  if (synced.value) return "实时预览中";
  if (connection.value === "connected") return "正在同步场景…";
  if (usingPolling.value) return "实时连接中断，已改用定时刷新";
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

/** 实时房间没连上或断线时，用 HTTP 定时拉取同一份服务端草稿作为兜底。 */
async function pollScene(): Promise<void> {
  if (fixedVersion.value || polling || disposed) return;
  polling = true;
  try {
    const view = await getScene(props.id);
    if (disposed || fixedVersion.value) return;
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
    await navigator.clipboard.writeText(pageUrl.value);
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
  <main class="page viewer">
    <div v-if="error" class="card panel">
      <h2>打不开这个场景</h2>
      <p class="alert" style="margin-top: 10px;">{{ error }}</p>
    </div>

    <template v-else>
      <div class="card panel head">
        <div class="grow">
          <h1>{{ scene?.title || "站位图" }}</h1>
          <div class="row" style="margin-top: 6px; gap: 8px;">
            <template v-if="fixedVersion">
              <span class="tag ok">固定版本 v{{ version ?? props.version }}</span>
              <span class="muted">此版本不会随后续编辑变化</span>
            </template>
            <template v-else>
              <span class="tag" :class="{ ok: synced, warn: !synced }">{{ liveStatus }}</span>
              <span v-if="version !== null" class="tag">自动校验版本 v{{ version }}</span>
              <span class="muted">实时预览 · 编辑者继续修改时画面会更新</span>
            </template>
          </div>
        </div>
        <div class="row">
          <button class="btn small" type="button" @click="copyLink">复制链接</button>
          <span v-if="copied" class="muted">{{ copied }}</span>
        </div>
      </div>

      <div v-if="invalidIssues.length" class="alert" style="margin-bottom: 12px;">
        当前协作草稿暂时未通过校验，画面保持在最近一次已校验版本：
        <ul>
          <li v-for="(issue, index) in invalidIssues.slice(0, 4)" :key="index">{{ issue.message }}</li>
        </ul>
      </div>

      <div class="layout">
        <section class="card panel grow">
          <PlayerPanel :scene="scene" />
        </section>
        <aside v-if="!fixedVersion" class="card panel members">
          <h2>在线成员（{{ members.length }}）</h2>
          <div v-if="members.length" class="member-list">
            <div v-for="member in members" :key="member.clientId" class="member">
              <span class="party-dot" :style="{ background: member.color }"></span>
              <span class="grow">{{ member.name }}</span>
              <span v-if="memberFrame(member)" class="muted">{{ memberFrame(member) }}</span>
              <span class="tag" :class="{ ok: member.role === 'editor' }">{{ member.role === "editor" ? "编辑" : "观看" }}</span>
            </div>
          </div>
          <p v-else class="muted" style="margin-top: 8px;">等待其他成员加入…</p>
        </aside>
      </div>
    </template>
  </main>
</template>

<style scoped>
.viewer { display: flex; flex-direction: column; gap: 14px; }
.panel { padding: 18px 20px; }
.head { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; }
.layout { display: grid; grid-template-columns: minmax(0, 1fr) 250px; gap: 14px; align-items: start; }
.members { position: sticky; top: 68px; }
.member-list { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
.member { display: flex; align-items: center; gap: 8px; font-size: 13px; }
@media (max-width: 900px) {
  .layout { grid-template-columns: 1fr; }
  .members { position: static; }
}
</style>
