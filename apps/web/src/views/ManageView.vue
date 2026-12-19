<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ApiError, deleteScene, getScene, listVersions, rotateEditToken, type VersionSummary } from "../api";
import { navigate, parseHashToken } from "../navigation";
import { forgetRecentScene, forgetSceneTokens, getManageToken, saveEditToken, saveManageToken } from "../storage";

const props = defineProps<{ id: string }>();

const token = ref("");
const title = ref("");
const version = ref<number | null>(null);
const versions = ref<VersionSummary[]>([]);
const error = ref("");
const message = ref("");
const busy = ref(false);
const confirmingDelete = ref(false);
const deleted = ref(false);
const editLink = ref("");
const copied = ref("");
const copiedVersion = ref<number | null>(null);

const editLinkUrl = computed(() => editLink.value);
const canManage = computed(() => token.value.length > 0);

async function load(): Promise<void> {
  try {
    const view = await getScene(props.id);
    title.value = view.title;
    version.value = view.version;
    const list = await listVersions(props.id);
    versions.value = list.versions;
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "读取场景失败";
  }
}

function copyVersionLink(version: number): void {
  navigator.clipboard
    .writeText(`${window.location.origin}/v/${props.id}/${version}`)
    .then(() => {
      copiedVersion.value = version;
      window.setTimeout(() => (copiedVersion.value = null), 2500);
    })
    .catch(() => {
      copiedVersion.value = null;
    });
}

function copyEditLink(): void {
  if (!editLinkUrl.value) return;
  navigator.clipboard
    .writeText(editLinkUrl.value)
    .then(() => {
      copied.value = "已复制新的编辑链接";
      window.setTimeout(() => (copied.value = ""), 2500);
    })
    .catch(() => {
      copied.value = "无法自动复制，请手动复制上面的链接";
    });
}

async function rotate(): Promise<void> {
  if (!canManage.value) return;
  busy.value = true;
  error.value = "";
  message.value = "";
  try {
    const result = await rotateEditToken(props.id, token.value);
    saveEditToken(props.id, result.editToken);
    editLink.value = `${window.location.origin}/e/${props.id}#${result.editToken}`;
    message.value = "已生成新的编辑链接，旧编辑链接立即失效。";
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "轮换失败";
  } finally {
    busy.value = false;
  }
}

async function remove(): Promise<void> {
  if (!canManage.value) return;
  if (!confirmingDelete.value) {
    confirmingDelete.value = true;
    return;
  }
  busy.value = true;
  error.value = "";
  try {
    await deleteScene(props.id, token.value);
    forgetSceneTokens(props.id);
    forgetRecentScene(props.id);
    deleted.value = true;
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "删除失败";
  } finally {
    busy.value = false;
    confirmingDelete.value = false;
  }
}

onMounted(() => {
  const fromHash = parseHashToken(window.location.hash);
  const stored = getManageToken(props.id);
  token.value = fromHash || stored || "";
  if (fromHash) saveManageToken(props.id, fromHash);
  if (!token.value) {
    error.value = "这个管理链接缺少管理令牌，无法执行管理操作。请使用创建场景时得到的完整管理链接。";
    return;
  }
  void load();
});
</script>

<template>
  <main class="page">
    <div v-if="deleted" class="card panel">
      <h2>场景已删除</h2>
      <p class="muted" style="margin: 8px 0 16px;">场景的实时房间已经关闭，数据库里的记录也已移除。</p>
      <button class="btn primary" type="button" @click="navigate('/')">回到首页</button>
    </div>

    <template v-else>
      <div class="card panel">
        <h1>{{ title || "管理场景" }}</h1>
        <p class="muted mono" style="margin-top: 4px;">{{ id }}<span v-if="version !== null"> · 最近已校验版本 v{{ version }}</span></p>
        <div class="row" style="margin-top: 10px; gap: 8px;">
          <a class="btn small" :href="`/s/${id}`" target="_blank" rel="noopener">打开实时预览</a>
          <a v-if="version !== null" class="btn small" :href="`/v/${id}/${version}`" target="_blank" rel="noopener">打开固定版本 v{{ version }}</a>
        </div>
        <p v-if="error" class="alert" style="margin-top: 12px;">{{ error }}</p>
        <p v-if="message" class="alert ok" style="margin-top: 12px;">{{ message }}</p>
      </div>

      <div class="grid">
        <section class="card panel">
          <h2>轮换编辑链接</h2>
          <p class="muted">生成一个新的编辑令牌后，旧的编辑链接立刻失效。已经打开的编辑者在下一次连接时会被拒绝。</p>
          <button class="btn" type="button" :disabled="busy || !canManage" @click="rotate">
            {{ busy ? "处理中…" : "生成新的编辑链接" }}
          </button>
          <div v-if="editLink" class="stack" style="margin-top: 12px;">
            <input class="input mono" readonly :value="editLink" />
            <div class="row">
              <button class="btn small" type="button" @click="copyEditLink">复制新编辑链接</button>
              <span v-if="copied" class="muted">{{ copied }}</span>
            </div>
            <p class="muted">这个链接也会保存在当前浏览器里，旧链接请不要再分发。</p>
          </div>
        </section>

        <section class="card panel">
          <h2>删除场景</h2>
          <p class="muted">删除会移除场景、所有已校验版本和实时房间，且不可恢复。</p>
          <button class="btn danger" type="button" :disabled="busy || !canManage" @click="remove">
            {{ confirmingDelete ? "确认删除（点击这里最终确认）" : "删除这个场景" }}
          </button>
          <p v-if="confirmingDelete" class="alert" style="margin-top: 10px;">请再次点击确认；所有在线观看者会看到房间关闭。</p>
        </section>
      </div>

      <section class="card panel" style="margin-top: 14px;">
        <h2>版本记录（{{ versions.length }}）</h2>
        <p class="muted">每次实时草稿通过校验且内容发生变化时生成一个不可修改的固定版本。链接 /v/场景 ID/版本号 不会随后续编辑变化。</p>
        <div v-if="versions.length" class="version-list">
          <div v-for="item in versions" :key="item.version" class="version-row">
            <span class="tag">v{{ item.version }}</span>
            <span class="muted">{{ new Date(item.createdAt).toLocaleString("zh-CN", { hour12: false }) }}</span>
            <a class="btn small" :href="`/v/${id}/${item.version}`" target="_blank" rel="noopener">打开固定版本</a>
            <button class="btn small" type="button" @click="copyVersionLink(item.version)">
              {{ copiedVersion === item.version ? "已复制链接" : "复制链接" }}
            </button>
          </div>
        </div>
        <p v-else class="muted" style="margin-top: 8px;">暂无版本记录</p>
      </section>
    </template>
  </main>
</template>

<style scoped>
.page { display: flex; flex-direction: column; gap: 14px; padding-top: 22px; }
.panel { padding: 20px 22px; }
.panel h2 { margin-bottom: 6px; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.version-list { display: flex; flex-direction: column; gap: 6px; margin-top: 12px; }
.version-row { display: flex; align-items: center; gap: 10px; font-size: 13px; }
@media (max-width: 800px) {
  .grid { grid-template-columns: 1fr; }
}
</style>
