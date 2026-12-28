<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { ApiError, deleteScene, getScene, listVersions, rotateEditToken, type VersionSummary } from "../api";
import { navigate, parseHashToken } from "../navigation";
import { forgetRecentScene, forgetSceneTokens, getManageToken, saveEditToken, saveManageToken } from "../storage";
import UiIcon from "../components/UiIcon.vue";

const props = defineProps<{ id: string }>();

const token = ref("");
const title = ref("");
const version = ref<number | null>(null);
const versions = ref<VersionSummary[]>([]);
const error = ref("");
const busy = ref(false);
const pending = ref<"rotate" | "delete" | null>(null);
const deleted = ref(false);
const editLink = ref("");
const copied = ref("");
const loading = ref(true);
let copyTimer = 0;
onBeforeUnmount(() => window.clearTimeout(copyTimer));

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
  } finally {
    loading.value = false;
  }
}

async function copyLink(url: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
    copied.value = `已复制${label}`;
  } catch {
    copied.value = "无法自动复制，请手动复制链接";
  }
  window.clearTimeout(copyTimer);
  copyTimer = window.setTimeout(() => (copied.value = ""), 2500);
}

function copyVersionLink(number: number): void {
  void copyLink(`${window.location.origin}/v/${props.id}/${number}`, `版本 v${number} 链接`);
}

async function rotate(): Promise<void> {
  if (!canManage.value || busy.value || pending.value !== "rotate") return;
  busy.value = true;
  error.value = "";
  try {
    const result = await rotateEditToken(props.id, token.value);
    saveEditToken(props.id, result.editToken);
    editLink.value = `${window.location.origin}/e/${props.id}#${result.editToken}`;
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "轮换失败";
  } finally {
    busy.value = false;
    pending.value = null;
  }
}

async function remove(): Promise<void> {
  if (!canManage.value || busy.value || pending.value !== "delete") return;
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
    pending.value = null;
  }
}

onMounted(() => {
  const fromHash = parseHashToken(window.location.hash);
  const stored = getManageToken(props.id);
  token.value = fromHash || stored || "";
  if (fromHash) saveManageToken(props.id, fromHash);
  if (!token.value) {
    loading.value = false;
    error.value = "这个管理链接缺少管理令牌，无法执行管理操作。请使用创建场景时得到的完整管理链接。";
    return;
  }
  void load();
});
</script>

<template>
  <main class="page manage">
    <section v-if="deleted" class="card removed" role="status">
      <h1>场景已删除</h1>
      <p class="muted">协作房间已关闭，所有版本已移除。</p>
      <button class="btn primary" type="button" @click="navigate('/')">返回首页</button>
    </section>

    <template v-else>
      <header class="page-head">
        <div class="grow">
          <h1>{{ title || "场景管理" }}</h1>
          <p class="muted">场景 ID <span class="mono">{{ id }}</span></p>
        </div>
        <a class="btn primary" :href="`/s/${id}`" target="_blank" rel="noopener">
          <UiIcon name="eye" />实时预览
        </a>
        <a v-if="version !== null" class="btn" :href="`/v/${id}/${version}`" target="_blank" rel="noopener">
          <UiIcon name="external" />最新固定版本 v{{ version }}
        </a>
      </header>
      <p v-if="loading" class="muted" role="status">正在读取场景…</p>
      <p v-if="error" class="alert" role="alert">{{ error }}</p>

      <div v-if="version !== null" class="grid">
        <section class="card versions">
          <header class="section-head">
            <h2><UiIcon name="history" />版本记录 <span class="muted">{{ versions.length }}</span></h2>
            <p class="muted">固定版本保留当时的站位和步骤，后续编辑不会改变它。</p>
          </header>
          <div v-if="versions.length" class="version-list">
            <div v-for="item in versions" :key="item.version" class="version-row">
              <strong class="mono">v{{ item.version }}</strong>
              <time class="muted" :datetime="item.createdAt">
                {{ new Date(item.createdAt).toLocaleString("zh-CN", { hour12: false }) }}
              </time>
              <a
                class="btn small" :href="`/v/${id}/${item.version}`" target="_blank" rel="noopener"
                :aria-label="`打开固定版本 v${item.version}`"
              ><UiIcon name="external" :size="14" />打开</a>
              <button
                class="btn small" type="button" :aria-label="`复制版本 v${item.version} 链接`"
                @click="copyVersionLink(item.version)"
              ><UiIcon name="copy" :size="14" />复制链接</button>
            </div>
          </div>
          <p v-else-if="!loading" class="muted empty">暂无版本记录</p>
        </section>

        <aside class="actions">
          <section class="card panel">
            <h2><UiIcon name="link" />编辑链接</h2>
            <p class="muted">生成新链接会使原链接立即失效，正在编辑的成员也会断开连接。</p>
            <template v-if="pending === 'rotate'">
              <p class="alert info" role="alert">确定让所有编辑者断开并更换链接吗？</p>
              <div class="row">
                <button class="btn" type="button" :disabled="busy" @click="pending = null">取消</button>
                <button class="btn primary" type="button" :disabled="busy" @click="rotate">
                  {{ busy ? "正在生成…" : "确认更换链接" }}
                </button>
              </div>
            </template>
            <button v-else class="btn" type="button" :disabled="busy || !canManage" @click="pending = 'rotate'">
              <UiIcon name="restart" />生成新的编辑链接
            </button>
            <template v-if="editLink">
              <p class="alert ok" role="status">编辑链接已更换。请将新链接发给协作者。</p>
              <input class="input mono" aria-label="新编辑链接" readonly :value="editLink" @focus="($event.target as HTMLInputElement).select()" />
              <button class="btn" type="button" @click="copyLink(editLink, '新编辑链接')">
                <UiIcon name="copy" />复制新编辑链接
              </button>
            </template>
          </section>
          <section class="card panel danger-zone">
            <h2><UiIcon name="trash" />删除场景</h2>
            <p class="muted">将关闭协作房间，永久移除场景及所有固定版本。</p>
            <template v-if="pending === 'delete'">
              <p class="alert" role="alert">确定删除「{{ title || id }}」吗？删除后无法恢复。</p>
              <div class="row">
                <button class="btn" type="button" :disabled="busy" @click="pending = null">取消</button>
                <button class="btn danger" type="button" :disabled="busy" @click="remove">
                  {{ busy ? "正在删除…" : "确认删除" }}
                </button>
              </div>
            </template>
            <button v-else class="btn danger" type="button" :disabled="busy || !canManage" @click="pending = 'delete'">
              删除这个场景
            </button>
          </section>
        </aside>
      </div>
      <p v-if="copied" class="copy-notice" role="status">{{ copied }}</p>
    </template>
  </main>
</template>

<style scoped>
.manage { max-width: 1100px; display: flex; flex-direction: column; gap: 20px; overflow-wrap: anywhere; }
.removed { padding: 32px; text-align: center; }
.removed p { margin: 8px 0 18px; }
.page-head { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding: 10px 0; }
.page-head h1 { line-height: 1.4; font-size: 22px; margin-bottom: 4px; }
.grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(300px, 32%); gap: 16px; align-items: start; }
.actions { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
h2 { display: flex; align-items: center; gap: 9px; line-height: 1.5; font-size: 16px; }
h2 :deep(svg) { color: var(--accent); }
.danger-zone h2, .danger-zone h2 :deep(svg) { color: var(--danger); }
.panel, .section-head { padding: 20px; }
.panel { display: flex; flex-direction: column; align-items: start; gap: 12px; }
.section-head p { margin-top: 8px; }
.muted { line-height: 1.65; }
.version-row {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(44px, auto) minmax(0, 1fr) auto auto;
  border-top: 1px solid var(--border);
  padding: 12px 20px;
  gap: 8px;
  font-size: 13px;
}
.version-row:hover { background: var(--surface-soft); }
.version-row time { font-variant-numeric: tabular-nums; }
.empty { padding: 0 20px 20px; }
.copy-notice {
  position: fixed;
  inset: auto auto 24px 50%;
  transform: translateX(-50%);
  padding: 8px 16px;
  border-radius: var(--radius-sm);
  background: var(--text);
  color: var(--surface);
  font-size: 13px;
  width: max-content;
  max-width: 90%;
  pointer-events: none;
}
@media (max-width: 800px) {
  .grid { grid-template-columns: minmax(0, 1fr); }
  .page-head .grow { flex-basis: 100%; }
  .version-list { max-height: 46dvh; overflow-y: auto; }
}
@media (max-width: 510px) {
  .page-head .btn { padding-inline: 9px; }
  .panel, .section-head, .version-row { padding: 14px; }
  .version-row { grid-template-columns: minmax(0, 1fr) auto auto; gap: 2px 6px; }
  .version-row time { grid-column: 1; grid-row: 2; font-size: 11px; }
  .version-row .btn { grid-row: 1 / 3; }
}
</style>
