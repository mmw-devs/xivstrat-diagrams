<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { getSceneDuration, type Scene } from "@xivstrat/diagram-core";
import {
  exportSceneGif,
  exportScenePng,
  type ExportProgress,
} from "../export/exportMedia";
import { useEditorHost } from "../platform/host";
import {
  buildExportFilename,
  buildRangeMarkers,
  estimateGifStats,
  formatTimeShort,
} from "../export/timeline";
import type { TrailMode } from "../trails";
import UiIcon from "./UiIcon.vue";

type ExportTab = "gif" | "png" | "json";

const props = withDefaults(
  defineProps<{
    open: boolean;
    scene: Scene;
    initialTimeMs?: number;
    initialShowGrid?: boolean;
    initialTrailMode?: TrailMode;
    allowJson?: boolean;
    onDownloadJson?: () => void;
  }>(),
  {
    initialTimeMs: 0,
    initialShowGrid: true,
    initialTrailMode: "active",
    allowJson: true,
  },
);

const emit = defineEmits<{ close: [] }>();
const host = useEditorHost();

const dialogRef = ref<HTMLDialogElement | null>(null);
const activeTab = ref<ExportTab>("gif");

const duration = computed(() => getSceneDuration(props.scene));
const isStaticScene = computed(() => duration.value <= 0);
const markers = computed(() => buildRangeMarkers(props.scene));

// GIF 参数
const rangeMode = ref<"full" | "custom">("full");
const rangeStartMs = ref(0);
const rangeEndMs = ref(0);
const gifWidth = ref(600);
const gifFps = ref(15);
const gifSpeed = ref(1);
const gifEndHoldMs = ref(1000);
const gifShowGrid = ref(true);
const gifTrailMode = ref<TrailMode>("active");
const gifShowHud = ref(true);

// PNG 参数
const pngTimeMs = ref(0);
const pngWidth = ref(800);
const pngShowGrid = ref(true);
const pngTrailMode = ref<TrailMode>("off");
const pngShowHud = ref(true);

// 状态与结果
const exporting = ref(false);
const progress = ref<ExportProgress | null>(null);
const errorMsg = ref("");
const warnings = ref<string[]>([]);

interface GeneratedPreview {
  kind: "gif" | "png";
  url: string;
  blob: Blob;
  filename: string;
  width: number;
  height: number;
  frameCount: number;
}

const preview = ref<GeneratedPreview | null>(null);
let abortController: AbortController | null = null;

function revokePreview(): void {
  if (preview.value) {
    URL.revokeObjectURL(preview.value.url);
    preview.value = null;
  }
}

function cancelExport(): void {
  abortController?.abort();
  abortController = null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const effectiveStartMs = computed(() => (rangeMode.value === "full" ? 0 : rangeStartMs.value));
const effectiveEndMs = computed(() =>
  rangeMode.value === "full" ? duration.value : Math.max(rangeStartMs.value, rangeEndMs.value),
);

const gifEstimate = computed(() =>
  estimateGifStats(props.scene, {
    startMs: effectiveStartMs.value,
    endMs: effectiveEndMs.value,
    outputWidth: gifWidth.value,
    fps: gifFps.value,
    speed: gifSpeed.value,
    endHoldMs: gifEndHoldMs.value,
    showHud: gifShowHud.value,
    trailMode: gifTrailMode.value,
  }),
);

const pngMarkerValue = computed(() => {
  const exact = markers.value.find((m) => m.atMs === Math.round(pngTimeMs.value));
  return exact ? String(exact.atMs) : "";
});

const progressPercent = computed(() => {
  const p = progress.value;
  if (!p) return 0;
  if (p.stage === "assets") return 5;
  if (p.stage === "encoding") return 96;
  if (p.total <= 0) return 0;
  return Math.min(95, Math.max(5, Math.round(5 + (p.completed / p.total) * 90)));
});

const progressText = computed(() => {
  const p = progress.value;
  if (!p) return "";
  if (p.stage === "assets") return "正在预加载素材…";
  if (p.stage === "encoding") return "正在压缩编码 GIF…";
  return `正在渲染第 ${p.completed} / ${p.total} 帧…`;
});

function initDefaults(): void {
  const dur = duration.value;
  rangeMode.value = "full";
  rangeStartMs.value = 0;
  rangeEndMs.value = dur;
  gifShowGrid.value = props.initialShowGrid;
  gifTrailMode.value = props.initialTrailMode === "selected" ? "active" : props.initialTrailMode;
  pngTimeMs.value = Math.min(dur, Math.max(0, Math.round(props.initialTimeMs)));
  pngShowGrid.value = props.initialShowGrid;
  pngTrailMode.value = "off";
  activeTab.value = dur <= 0 ? "png" : "gif";
  errorMsg.value = "";
  warnings.value = [];
  revokePreview();
}

function onSelectPngMarker(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  if (value !== "") pngTimeMs.value = Number(value);
}

function onSelectRangeStart(event: Event): void {
  const next = Number((event.target as HTMLSelectElement).value);
  rangeStartMs.value = next;
  if (rangeEndMs.value < next) rangeEndMs.value = next;
}

function onSelectRangeEnd(event: Event): void {
  const next = Number((event.target as HTMLSelectElement).value);
  rangeEndMs.value = next;
  if (rangeStartMs.value > next) rangeStartMs.value = next;
}

async function runExportGif(): Promise<void> {
  if (isStaticScene.value || exporting.value) return;
  cancelExport();
  revokePreview();
  errorMsg.value = "";
  warnings.value = [];
  exporting.value = true;
  progress.value = { stage: "assets", completed: 0, total: 1 };
  const controller = new AbortController();
  abortController = controller;

  try {
    const result = await exportSceneGif(props.scene, {
      startMs: effectiveStartMs.value,
      endMs: effectiveEndMs.value,
      outputWidth: gifWidth.value,
      fps: gifFps.value,
      speed: gifSpeed.value,
      endHoldMs: gifEndHoldMs.value,
      showGrid: gifShowGrid.value,
      showHud: gifShowHud.value,
      trailMode: gifTrailMode.value,
      loadBackgroundBlob: host.loadBackgroundBlob,
      signal: controller.signal,
      onProgress: (p) => {
        progress.value = p;
      },
    });
    warnings.value = result.warnings;
    const suffix = rangeMode.value === "custom"
      ? `${Math.round(effectiveStartMs.value / 100) / 10}s-${Math.round(effectiveEndMs.value / 100) / 10}s`
      : undefined;
    preview.value = {
      kind: "gif",
      url: URL.createObjectURL(result.blob),
      blob: result.blob,
      filename: buildExportFilename(props.scene, "gif", suffix),
      width: result.width,
      height: result.height,
      frameCount: result.frameCount,
    };
  } catch (err) {
    if ((err as { name?: string })?.name !== "AbortError") {
      errorMsg.value = err instanceof Error ? err.message : "导出 GIF 失败";
    }
  } finally {
    if (abortController === controller) abortController = null;
    exporting.value = false;
    progress.value = null;
  }
}

async function runExportPng(): Promise<void> {
  if (exporting.value) return;
  cancelExport();
  revokePreview();
  errorMsg.value = "";
  warnings.value = [];
  exporting.value = true;
  progress.value = { stage: "assets", completed: 0, total: 1 };
  const controller = new AbortController();
  abortController = controller;

  try {
    const result = await exportScenePng(props.scene, {
      timeMs: pngTimeMs.value,
      outputWidth: pngWidth.value,
      showGrid: pngShowGrid.value,
      showHud: pngShowHud.value,
      trailMode: pngTrailMode.value,
      loadBackgroundBlob: host.loadBackgroundBlob,
      signal: controller.signal,
    });
    warnings.value = result.warnings;
    const suffix = duration.value > 0 ? `${Math.round(pngTimeMs.value / 100) / 10}s` : undefined;
    preview.value = {
      kind: "png",
      url: URL.createObjectURL(result.blob),
      blob: result.blob,
      filename: buildExportFilename(props.scene, "png", suffix),
      width: result.width,
      height: result.height,
      frameCount: 1,
    };
  } catch (err) {
    if ((err as { name?: string })?.name !== "AbortError") {
      errorMsg.value = err instanceof Error ? err.message : "导出 PNG 失败";
    }
  } finally {
    if (abortController === controller) abortController = null;
    exporting.value = false;
    progress.value = null;
  }
}

async function downloadPreview(): Promise<void> {
  if (!preview.value) return;
  const ext = preview.value.kind;
  const filterName = ext === "gif" ? "GIF 动图" : "PNG 图片";
  try {
    await host.saveBlob(preview.value.blob, preview.value.filename, [
      { name: filterName, extensions: [ext] },
    ]);
  } catch (err) {
    errorMsg.value =
      err instanceof Error && err.message
        ? err.message
        : typeof err === "string" && err.trim()
          ? err.trim()
          : "保存导出文件失败";
  }
}

async function downloadJson(): Promise<void> {
  if (props.onDownloadJson) {
    props.onDownloadJson();
    return;
  }
  const blob = new Blob([JSON.stringify(props.scene, null, 2)], { type: "application/json" });
  try {
    await host.saveBlob(blob, buildExportFilename(props.scene, "json"), [
      { name: "JSON 文件", extensions: ["json"] },
    ]);
  } catch (err) {
    errorMsg.value =
      err instanceof Error && err.message
        ? err.message
        : typeof err === "string" && err.trim()
          ? err.trim()
          : "保存 JSON 文件失败";
  }
}

function switchTab(tab: ExportTab): void {
  if (exporting.value) return;
  activeTab.value = tab;
  errorMsg.value = "";
  if (tab === "png" && preview.value?.kind !== "png") {
    revokePreview();
    void runExportPng();
  } else if (tab === "gif" && preview.value?.kind !== "gif") {
    revokePreview();
  }
}

function closeDialog(): void {
  cancelExport();
  dialogRef.value?.close();
}

function onDialogClose(): void {
  cancelExport();
  revokePreview();
  emit("close");
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      initDefaults();
      await nextTick();
      if (!dialogRef.value?.open) dialogRef.value?.showModal();
      if (activeTab.value === "png") {
        void runExportPng();
      }
    } else if (dialogRef.value?.open) {
      dialogRef.value.close();
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  cancelExport();
  revokePreview();
});
</script>

<template>
  <dialog
    ref="dialogRef"
    class="export-dialog"
    aria-labelledby="export-dialog-title"
    @close="onDialogClose"
    @click.self="closeDialog"
  >
    <section class="export-body stack">
      <header class="row">
        <h2 id="export-dialog-title" class="grow">导出</h2>
        <button class="btn icon flat" type="button" aria-label="关闭" @click="closeDialog">
          <UiIcon name="close" />
        </button>
      </header>

      <nav class="export-tabs" role="tablist" aria-label="导出格式">
        <button
          type="button"
          role="tab"
          class="export-tab"
          :class="{ active: activeTab === 'gif' }"
          :aria-selected="activeTab === 'gif'"
          :disabled="exporting"
          @click="switchTab('gif')"
        >GIF 动图</button>
        <button
          type="button"
          role="tab"
          class="export-tab"
          :class="{ active: activeTab === 'png' }"
          :aria-selected="activeTab === 'png'"
          :disabled="exporting"
          @click="switchTab('png')"
        >PNG 静图</button>
        <button
          v-if="allowJson"
          type="button"
          role="tab"
          class="export-tab"
          :class="{ active: activeTab === 'json' }"
          :aria-selected="activeTab === 'json'"
          :disabled="exporting"
          @click="switchTab('json')"
        >JSON 文件</button>
      </nav>

      <!-- GIF Tab -->
      <div v-if="activeTab === 'gif'" class="stack export-pane">
        <div v-if="isStaticScene" class="alert info">
          当前场景时长为 0（仅包含 1 个关键帧），无法生成动图，已默认切换到静态 PNG。
          <div style="margin-top: 8px;">
            <button class="btn small primary" type="button" @click="switchTab('png')">前往导出 PNG</button>
          </div>
        </div>
        <template v-else>
          <div class="export-grid">
            <label class="field">
              导出范围
              <select v-model="rangeMode" class="input" :disabled="exporting">
                <option value="full">全程（0s – {{ formatTimeShort(duration) }}）</option>
                <option value="custom">自定义选段</option>
              </select>
            </label>
            <label class="field">
              画面宽度
              <select v-model.number="gifWidth" class="input" :disabled="exporting">
                <option :value="480">480 px（轻量）</option>
                <option :value="600">600 px（推荐）</option>
                <option :value="800">800 px（高清）</option>
              </select>
            </label>
          </div>

          <div v-if="rangeMode === 'custom'" class="export-grid">
            <label class="field">
              起始节点
              <select class="input" :value="rangeStartMs" :disabled="exporting" @change="onSelectRangeStart">
                <option v-for="m in markers" :key="m.id" :value="m.atMs">{{ m.label }}</option>
              </select>
            </label>
            <label class="field">
              结束节点
              <select class="input" :value="rangeEndMs" :disabled="exporting" @change="onSelectRangeEnd">
                <option v-for="m in markers" :key="m.id" :value="m.atMs">{{ m.label }}</option>
              </select>
            </label>
          </div>

          <div class="export-grid cols-3">
            <label class="field">
              帧率
              <select v-model.number="gifFps" class="input" :disabled="exporting">
                <option :value="12">12 fps</option>
                <option :value="15">15 fps</option>
                <option :value="20">20 fps</option>
                <option :value="25">25 fps</option>
              </select>
            </label>
            <label class="field">
              播放倍速
              <select v-model.number="gifSpeed" class="input" :disabled="exporting">
                <option :value="0.5">0.5×</option>
                <option :value="1">1×</option>
                <option :value="1.5">1.5×</option>
                <option :value="2">2×</option>
              </select>
            </label>
            <label class="field">
              末尾停顿
              <select v-model.number="gifEndHoldMs" class="input" :disabled="exporting">
                <option :value="0">无停顿</option>
                <option :value="1000">1.0 s</option>
                <option :value="2000">2.0 s</option>
              </select>
            </label>
          </div>

          <div class="export-grid">
            <label class="field">
              运动尾迹
              <select v-model="gifTrailMode" class="input" :disabled="exporting">
                <option value="active">短拖尾（推荐）</option>
                <option value="all">全程轨迹</option>
                <option value="off">关闭</option>
              </select>
            </label>
            <div class="toggle-group">
              <label class="check-row">
                <input v-model="gifShowGrid" type="checkbox" :disabled="exporting" />
                <span>显示辅助网格</span>
              </label>
              <label class="check-row">
                <input v-model="gifShowHud" type="checkbox" :disabled="exporting" />
                <span>显示步骤标题与进度条</span>
              </label>
            </div>
          </div>

          <p class="estimate muted">
            预计输出：<span class="mono">{{ gifEstimate.width }} × {{ gifEstimate.height }}</span> px ·
            约 <span class="mono">{{ gifEstimate.frameCount }}</span> 帧 ·
            时长 <span class="mono">{{ formatTimeShort(gifEstimate.outputDurationMs) }}</span>
          </p>
          <p v-if="gifEstimate.warning" class="alert info compact">{{ gifEstimate.warning }}</p>
        </template>
      </div>

      <!-- PNG Tab -->
      <div v-else-if="activeTab === 'png'" class="stack export-pane">
        <div class="export-grid">
          <label class="field">
            快速跳到步骤 / 关键帧
            <select class="input" :value="pngMarkerValue" :disabled="exporting" @change="onSelectPngMarker">
              <option value="">当前时刻（{{ formatTimeShort(pngTimeMs) }}）</option>
              <option v-for="m in markers" :key="m.id" :value="String(m.atMs)">{{ m.label }}</option>
            </select>
          </label>
          <label class="field">
            画面宽度
            <select v-model.number="pngWidth" class="input" :disabled="exporting">
              <option :value="600">600 px</option>
              <option :value="800">800 px（推荐）</option>
              <option :value="1200">1200 px（高清）</option>
            </select>
          </label>
        </div>

        <label v-if="duration > 0" class="field">
          精确时刻：<span class="mono">{{ formatTimeShort(pngTimeMs) }} / {{ formatTimeShort(duration) }}</span>
          <input
            v-model.number="pngTimeMs"
            type="range"
            class="time-slider"
            min="0"
            :max="duration"
            step="10"
            :disabled="exporting"
          />
        </label>

        <div class="export-grid">
          <label class="field">
            运动尾迹
            <select v-model="pngTrailMode" class="input" :disabled="exporting">
              <option value="off">关闭</option>
              <option value="active">短拖尾</option>
              <option value="all">全程轨迹</option>
            </select>
          </label>
          <div class="toggle-group">
            <label class="check-row">
              <input v-model="pngShowGrid" type="checkbox" :disabled="exporting" />
              <span>显示辅助网格</span>
            </label>
            <label class="check-row">
              <input v-model="pngShowHud" type="checkbox" :disabled="exporting" />
              <span>显示步骤标题与进度条</span>
            </label>
          </div>
        </div>
      </div>

      <!-- JSON Tab -->
      <div v-else class="stack export-pane">
        <p class="muted">
          下载当前场景的完整 JSON 文件，可用于备份、版本归档或通过「打开 → 导入文件」重新加载。
        </p>
        <div class="row">
          <button class="btn primary" type="button" @click="downloadJson">
            <UiIcon name="download" :size="16" />下载 JSON 文件
          </button>
        </div>
      </div>

      <!-- 进度与提示 -->
      <div v-if="exporting && activeTab !== 'json'" class="progress-box">
        <div class="progress-track">
          <div class="progress-fill" :style="{ width: `${progressPercent}%` }"></div>
        </div>
        <div class="row progress-meta">
          <span class="muted grow">{{ progressText }}</span>
          <button class="btn small" type="button" @click="cancelExport">取消</button>
        </div>
      </div>

      <p v-if="errorMsg" class="alert" role="alert">{{ errorMsg }}</p>
      <div v-if="warnings.length" class="alert info compact">
        <div v-for="(w, i) in warnings" :key="i">{{ w }}</div>
      </div>

      <!-- 预览与操作 -->
      <template v-if="activeTab !== 'json'">
        <div v-if="preview && preview.kind === activeTab" class="preview-box">
          <img :src="preview.url" :alt="preview.filename" class="preview-img" />
          <div class="row preview-meta">
            <span class="muted grow mono">
              {{ preview.width }} × {{ preview.height }} px ·
              <template v-if="preview.kind === 'gif'">{{ preview.frameCount }} 帧 · </template>
              {{ formatBytes(preview.blob.size) }}
            </span>
          </div>
        </div>

        <footer class="row export-actions">
          <button
            v-if="activeTab === 'gif'"
            class="btn"
            :class="{ primary: !preview }"
            type="button"
            :disabled="exporting || isStaticScene"
            @click="runExportGif"
          >
            {{ preview?.kind === "gif" ? "重新生成 GIF" : "生成 GIF 预览" }}
          </button>
          <button
            v-else
            class="btn"
            :class="{ primary: !preview }"
            type="button"
            :disabled="exporting"
            @click="runExportPng"
          >
            {{ preview?.kind === "png" ? "刷新 PNG 预览" : "生成 PNG 预览" }}
          </button>
          <button
            v-if="preview && preview.kind === activeTab"
            class="btn primary"
            type="button"
            @click="downloadPreview"
          >
            <UiIcon name="download" :size="16" />下载 {{ preview.kind.toUpperCase() }}
          </button>
        </footer>
      </template>
    </section>
  </dialog>
</template>

<style scoped>
.export-dialog {
  width: min(94vw, 560px);
  max-height: 90dvh;
  padding: 0;
  background: var(--paper-bg-strong);
  backdrop-filter: var(--paper-blur);
  -webkit-backdrop-filter: var(--paper-blur);
  color: var(--text);
  border: 1px solid var(--paper-border);
  border-radius: var(--paper-radius);
  box-shadow: var(--paper-shadow);
}
.export-dialog::backdrop {
  background: rgba(37, 31, 27, 0.34);
  backdrop-filter: blur(2px);
}
.export-body {
  padding: 18px 22px 22px;
  font-size: 13px;
  overflow: auto;
}
.export-tabs {
  display: flex;
  gap: 6px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 8px;
}
.export-tab {
  border: 1px solid transparent;
  background: transparent;
  border-radius: var(--radius-sm);
  padding: 5px 12px;
  font-size: 13px;
  color: var(--muted);
  cursor: pointer;
}
.export-tab:hover:not(:disabled) {
  background: var(--surface-soft);
  color: var(--text);
}
.export-tab.active {
  background: var(--accent-soft);
  border-color: var(--accent-border);
  color: var(--accent-strong);
  font-weight: 600;
}
.export-pane { gap: 12px; }
.export-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.export-grid.cols-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.toggle-group {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 7px;
  padding-top: 16px;
}
.check-row {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  color: var(--text);
  cursor: pointer;
}
.time-slider {
  width: 100%;
  accent-color: var(--accent);
  cursor: pointer;
}
.estimate { font-size: 12px; }
.alert.compact { padding: 6px 10px; font-size: 12px; }
.progress-box { display: flex; flex-direction: column; gap: 6px; }
.progress-track {
  height: 6px;
  border-radius: 999px;
  background: var(--surface-soft);
  overflow: hidden;
  border: 1px solid var(--border);
}
.progress-fill {
  height: 100%;
  background: var(--accent);
  transition: width 0.12s linear;
}
.progress-meta { gap: 8px; }
.preview-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  background: var(--surface-soft);
  border: 1px solid var(--border);
  border-radius: 10px;
}
.preview-img {
  display: block;
  max-width: 100%;
  max-height: 300px;
  margin: 0 auto;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: #f7f5ee;
}
.preview-meta { justify-content: center; font-size: 12px; }
.export-actions { justify-content: flex-end; gap: 8px; }

@media (max-width: 520px) {
  .export-body { padding: 14px 16px 18px; }
  .export-grid, .export-grid.cols-3 { grid-template-columns: minmax(0, 1fr); }
  .toggle-group { padding-top: 4px; }
}
</style>
