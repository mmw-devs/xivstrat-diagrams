<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import UiIcon from "./UiIcon.vue";
import BrandLink from "./BrandLink.vue";
import ExportDialog from "./ExportDialog.vue";
import FilePanelSlot from "../platform/FilePanelSlot.vue";
import { IS_LITE } from "../platform/edition";
import { fileNameFromPath } from "../platform/recentFiles";
import { useEditorContext } from "../composables/editorContext";
import { formatShortcut } from "../composables/useContextMenu";

const baseShortcutGroups = [
  {
    title: "播放与时间轴",
    items: [
      ["Space", "播放 / 暂停（按住拖动可平移画布）"],
      ["Shift+Space", "循环播放当前段落"],
      [", / .", "跳转到上一帧 / 下一帧（同 PageUp / PageDown）"],
      ["Home / End", "回到开头 / 跳到末尾"],
      ["K / Shift+K", "在当前中间时刻插入过渡帧 / 新建步骤"],
    ],
  },
  {
    title: "画布与视图",
    items: [
      ["+ / - / 0", "缩放画布与重置视图（同 Mod + 滚轮 / + - 0）"],
      ["Space + 拖动", "平移画布（同右键拖动 / 鼠标中键拖动）"],
      ["G / Shift+G", "切换辅助网格 / 切换网格吸附"],
      ["P", "进入 / 退出路径编辑"],
      ["Shift + 旋转手柄", "角度吸附 15°"],
    ],
  },
  {
    title: "对象编辑与层级",
    items: [
      ["Shift + 点击", "加选或取消选择"],
      ["Alt + 点击 / 双击", "选中编组中的单个对象"],
      ["Mod+G / Mod+Shift+G", "编组所选对象 / 取消编组"],
      ["Mod+A", "全选本帧可见对象"],
      ["Mod+C / Mod+V", "复制 / 粘贴当前站位（支持跨帧）"],
      ["Mod+D", "复制所选对象"],
      ["Mod+Shift+H", "本帧隐藏 / 显示所选对象"],
      ["Mod+Shift+L", "锁定 / 解锁所选对象（防误触）"],
      ["Mod+[ / Mod+]", "下移 / 上移一层（加 Shift 置底 / 置顶）"],
      ["方向键", "微调位置，按住 Shift 移动 10 单位"],
      ["Delete", "删除选中途经点或主选对象"],
      ["Mod+Z / Mod+Shift+Z", "撤销 / 重做（同 Mod+Y）"],
      ["?", "打开或关闭操作指南与快捷键"],
      ["Esc", "关闭菜单、暂停播放、退出路径编辑或清空选区"],
    ],
  },
] as const;

const shortcutGroups = IS_LITE
  ? [
      {
        title: "本地文件",
        items: [
          ["Mod+N", "新建本地场景"],
          ["Mod+O", "打开本地 JSON 场景"],
          ["Mod+S", "保存当前场景"],
          ["Mod+Shift+S", "另存为新文件"],
          ["Mod+E", "打开导出面板（PNG / GIF / JSON）"],
        ],
      } as const,
      ...baseShortcutGroups,
    ]
  : baseShortcutGroups;

const editor = useEditorContext();
const {
  scene,
  isLite,
  isDirty,
  filePath,
  saveCurrentScene: runSaveCurrentScene,
  liteUiRequest,
  localMode,
  localStored,
  downloadDraft,
  issues,
  selectedKeyframeId,
  synced,
  connection,
  savedAt,
  validatedVersion,
  formatClock,
  canUndo,
  canRedo,
  doUndo,
  doRedo,
  readUrl,
  editUrl,
  manageUrl,
  agentSkillUrl,
  agentApiUrl,
  agentPrompt,
  members,
  selfName,
  copyNotice,
  helpOpen,
  cursorTrailsEnabled,
  toggleCursorTrails,
  floatingPanels,
  grid,
  playback,
  onTitleChange,
  onNameChange,
  copyText,
  copyAgentPrompt,
} = editor;

const exportOpen = ref(false);
const saving = ref(false);

const localDraftTitle = IS_LITE ? "" : "关闭标签页前请导出 JSON 或创建协作场景";
const createCollabLabel = IS_LITE ? "" : "创建协作场景";
const agentLabel = IS_LITE ? "" : "Agent 接入";
const localHelpIntro = IS_LITE
  ? "本地 Lite 模式不连接服务器。所有操作（含增删对象、关键帧与步骤）均支持撤销与重做，请及时保存或导出 JSON 文件。"
  : "本地草稿只在当前标签页暂存。关闭前请导出 JSON，或创建协作场景保存到服务器。";
const collabHelpIntro = IS_LITE
  ? ""
  : "修改会实时同步。仅分享只读链接即可让队友观看。编辑链接允许修改，管理链接可轮换编辑凭证或删除场景。";

const titles: Record<"open" | "new" | "create" | "share" | "agent" | "help", string> = IS_LITE
  ? {
      open: "打开场景",
      new: "新建场景",
      create: "新建场景",
      share: "",
      agent: "",
      help: "操作指南",
    }
  : {
      open: "打开场景",
      new: "新建协作场景",
      create: "将草稿转为协作场景",
      share: "分享与协作",
      agent: "Agent 接入",
      help: "操作指南",
    };
const dialog = ref<HTMLDialogElement>();
const panel = ref<keyof typeof titles>();

async function saveCurrentScene(): Promise<void> {
  if (!scene.value || saving.value) return;
  saving.value = true;
  try {
    await runSaveCurrentScene();
  } finally {
    saving.value = false;
  }
}

function saveButtonTitle(): string {
  const fileNote = filePath.value ? `（${fileNameFromPath(filePath.value)}）` : "";
  return isDirty.value
    ? `保存当前场景${fileNote} · Mod+S（有未保存修改）`
    : `保存当前场景${fileNote} · Mod+S`;
}

function statusTitle(): string {
  const fileNote = filePath.value ? ` · ${fileNameFromPath(filePath.value)}` : "";
  return (isDirty.value ? "当前有未保存修改" : "当前内容已保存") + fileNote;
}

watch(liteUiRequest, (req) => {
  if (!req || !isLite) return;
  if (req.kind === "export") {
    if (scene.value) exportOpen.value = true;
    return;
  }
  void show(req.kind);
});

async function show(name: keyof typeof titles) {
  panel.value = name;
  if (name === "help") helpOpen.value = true;
  await nextTick();
  if (!dialog.value?.open) dialog.value?.showModal();
}

function onDialogClose(): void {
  if (panel.value === "help") helpOpen.value = false;
  panel.value = undefined;
}

watch(helpOpen, async (open) => {
  if (open && panel.value !== "help") {
    panel.value = "help";
    await nextTick();
    if (!dialog.value?.open) dialog.value?.showModal();
  } else if (!open && panel.value === "help" && dialog.value?.open) {
    dialog.value.close();
  }
});

function onSelfNameInput(event: Event): void {
  selfName.value = (event.target as HTMLInputElement).value;
}

function memberLocation(member: { role: string; keyframeId: string }): string {
  const current = scene.value;
  if (member.role !== "editor" || !current || !member.keyframeId) return "";
  const index = current.keyframes.findIndex((keyframe) => keyframe.id === member.keyframeId);
  if (index < 0) return "";
  const keyframe = current.keyframes[index];
  const same = member.keyframeId === selectedKeyframeId.value;
  return `关键帧 ${index + 1}（${Math.round(keyframe.atMs)} ms）${same ? " · 同帧" : ""}`;
}
</script>

<template>
  <header class="topbar editor-head">
    <BrandLink />
    <label class="scene-name" title="点击修改场景标题">
      <input type="text" maxlength="80" aria-label="场景标题" placeholder="未命名场景" :value="scene?.title ?? ''" @change="onTitleChange" />
      <UiIcon name="pencil" :size="14" />
    </label>
    <div class="tools">
      <button class="btn flat" :title="isLite ? '新建场景' : '新建协作场景'" aria-label="新建场景" @click="show('new')"><UiIcon name="new" /><span>新建</span></button>
      <button class="btn flat" :title="isLite ? '打开本地 JSON 场景' : '打开链接、导入 JSON 或查看最近场景'" aria-label="打开场景" @click="show('open')"><UiIcon name="open" /><span>打开</span></button>
      <button v-if="isLite" class="btn flat" :title="saveButtonTitle()" aria-label="保存" :disabled="!scene || saving" @click="saveCurrentScene"><UiIcon name="save" /><span>保存</span></button>
      <button class="btn flat" title="导出 GIF / PNG / JSON" aria-label="导出" :disabled="!scene" @click="exportOpen = true"><UiIcon name="download" /><span>导出</span></button>
      <i class="divider"></i>
      <button class="btn flat icon" :disabled="!canUndo" title="撤销 Ctrl/⌘ + Z" aria-label="撤销" @click="doUndo"><UiIcon name="undo" /></button>
      <button class="btn flat icon" :disabled="!canRedo" title="重做 Ctrl/⌘ + Shift + Z" aria-label="重做" @click="doRedo"><UiIcon name="redo" /></button>
      <button
        v-if="floatingPanels.hasCustomLayout.value"
        class="btn flat small reset-layout-btn"
        type="button"
        title="将所有悬浮窗恢复默认位置并展开"
        @click="floatingPanels.resetAllPanels()"
      >复位布局</button>
    </div>
    <span class="spacer"></span>
    <span v-if="isLite" class="status" :class="{ warn: isDirty }" :title="statusTitle()">
      <i></i>{{ isDirty ? "未保存" : "已保存" }}
    </span>
    <span v-else-if="!IS_LITE && localMode" class="status" :class="{ warn: !localStored }" :title="localDraftTitle">
      <i></i>{{ localStored ? "本标签页暂存" : "无法暂存，请导出" }}
    </span>
    <span v-else-if="!IS_LITE" class="status" :class="{ warn: !synced }" :title="savedAt ? '最近保存 ' + formatClock(savedAt) : '等待保存'">
      <i></i>{{ synced ? '已连接 · v' + (validatedVersion ?? '—') : connection === 'connected' ? '同步中' : '正在重连' }}
    </span>
    <button class="btn flat icon" title="操作指南与快捷键" aria-label="操作指南" @click="show('help')"><UiIcon name="help" :size="19" /></button>
    <template v-if="!IS_LITE">
      <template v-if="!localMode">
        <a class="btn flat icon" :href="readUrl" target="_blank" rel="noopener" title="打开只读预览" aria-label="打开只读预览"><UiIcon name="external" /></a>
        <button class="btn flat" :title="agentLabel" :aria-label="agentLabel" @click="show('agent')"><UiIcon name="agent" /><span>Agent</span></button>
      </template>
      <button v-if="localMode" class="btn primary" :disabled="!!issues.length" @click="show('create')">
        <UiIcon name="users" :size="17" />{{ createCollabLabel }}
      </button>
      <button v-else class="btn primary" @click="show('share')">
        <UiIcon name="users" :size="17" />分享 · {{ members.length }} 人
      </button>
    </template>
  </header>

  <dialog ref="dialog" aria-labelledby="dialog-title" @close="onDialogClose" @click.self="dialog?.close()">
    <section v-if="panel" class="dialog-body stack">
      <header class="row">
        <h2 id="dialog-title" class="grow">{{ titles[panel] }}</h2>
        <button class="btn icon flat" aria-label="关闭" @click="dialog?.close()"><UiIcon name="close" /></button>
      </header>
      <FilePanelSlot v-if="panel === 'open' || panel === 'new' || panel === 'create'" :mode="panel" @done="dialog?.close()" />
      <div v-else-if="!IS_LITE && panel === 'share'" class="share-body">
        <div class="link-row">
          <label class="field grow">
            只读链接（任何人都能看，改不了）
            <div class="row">
              <input class="input mono" readonly :value="readUrl" />
              <button class="btn small" type="button" @click="copyText(readUrl, '只读链接')">复制</button>
            </div>
          </label>
        </div>
        <div class="link-row">
          <label class="field grow">
            编辑链接（持有令牌即可同时编辑）
            <div class="row">
              <input class="input mono" readonly :value="editUrl" />
              <button class="btn small" type="button" @click="copyText(editUrl, '编辑链接')">复制</button>
            </div>
          </label>
        </div>
        <div v-if="manageUrl" class="link-row">
          <label class="field grow">
            管理链接（只能轮换编辑令牌或删除场景，请只交给可信管理员）
            <div class="row">
              <input class="input mono" readonly :value="manageUrl" />
              <button class="btn small" type="button" @click="copyText(manageUrl, '管理链接')">复制</button>
            </div>
          </label>
        </div>
        <p v-else class="muted">管理链接只在创建场景或打开管理链接的浏览器里保存；换了设备请使用创建时保存的管理链接。</p>
        <span v-if="copyNotice" class="tag ok">{{ copyNotice }}</span>
        <div class="row members-row">
          <label class="field" style="max-width: 190px;">
            我的显示名
            <input
              class="input"
              maxlength="20"
              :value="selfName"
              @input="onSelfNameInput"
              @change="onNameChange"
            />
          </label>
          <div class="member-chips">
            <span v-for="member in members" :key="member.clientId" class="member-chip">
              <span class="party-dot" :style="{ background: member.color }"></span>
              {{ member.name }}
              <span class="muted">{{ member.role === "editor" ? "编辑" : "观看" }}</span>
              <span v-if="memberLocation(member)" class="muted">{{ memberLocation(member) }}</span>
            </span>
          </div>
        </div>
        <label class="field-row collab-trail-toggle">
          <input type="checkbox" :checked="cursorTrailsEnabled" @change="toggleCursorTrails" />
          <span>显示协作者光标尾迹</span>
        </label>
      </div>
      <div v-else-if="!IS_LITE && panel === 'agent'" class="share-body">
        <p class="muted">
          复制下面的接入指令发给你的 agent。它会读取技能文档，通过 Agent 接口读取并修改当前实时草稿，修改会实时出现在这个编辑器里。
        </p>
        <div class="link-row">
          <label class="field grow">
            技能文档地址（读取后即可知道怎么改这个场景 JSON）
            <div class="row">
              <input class="input mono" readonly :value="agentSkillUrl" />
              <button class="btn small" type="button" @click="copyText(agentSkillUrl, '技能文档地址')">复制</button>
            </div>
          </label>
        </div>
        <label class="field">
          接入指令（含编辑令牌，只发给信任的 agent）
          <textarea class="input mono" rows="8" readonly :value="agentPrompt"></textarea>
        </label>
        <div class="row">
          <button class="btn small primary" type="button" @click="copyAgentPrompt">复制接入指令</button>
          <span class="muted">Agent JSON 接口：{{ agentApiUrl }}</span>
        </div>
        <span v-if="copyNotice" class="tag ok">{{ copyNotice }}</span>
      </div>
      <template v-else>
        <p v-if="IS_LITE || localMode">{{ localHelpIntro }}</p>
        <p v-else>{{ collabHelpIntro }}</p>
        <p>拖动素材到场地，或点击素材放到中心。点选对象可修改属性，拖动空白处可框选。添加关键帧后移动对象，在属性中设置进入该帧的过渡。</p>
        <p>开启「吸附」后，拖动对象、放置素材和编辑路径会对齐网格交点。多选拖动保持队形。按住 Alt 临时关闭吸附，方向键仍可微调。</p>
        <p>选中对象后点击「绘制路径」。点空白追加途经点，点线段插入，拖动编号点或终点可调整路线。切到「手绘」按住拖动，松手会重画整段。点「曲线」可在折线与平滑样条间切换，属性面板支持设置缓动曲线。每次修改都可撤销。</p>
        <p>选中圆形、环形、扇形或直线范围时，可直接拖动边缘手柄调整半径/长度，拖动黄色手柄旋转朝向（按住 Shift 吸附 15°）。画布上方工具栏「场地」下拉面板可设置辅助网格、高分辨率副本背景图与比例尺。</p>
        <p>步骤控制讲解顺序。编辑时点击步骤会选择最近的关键帧，试播时则跳到步骤的准确时间。</p>
        <hr />
        <div v-for="group in shortcutGroups" :key="group.title" class="shortcut-group">
          <h3 class="shortcut-title">{{ group.title }}</h3>
          <div v-for="[keys, action] in group.items" :key="keys" class="row shortcut-row">
            <span class="grow">{{ action }}</span><kbd>{{ formatShortcut(keys) }}</kbd>
          </div>
        </div>
      </template>
    </section>
  </dialog>

  <ExportDialog
    v-if="scene"
    :open="exportOpen"
    :scene="scene"
    :initial-time-ms="playback.playheadMs.value"
    :initial-show-grid="grid"
    :allow-json="true"
    :on-download-json="downloadDraft"
    @close="exportOpen = false"
  />
</template>

<style scoped>
.editor-head {
  position: relative;
  z-index: 30;
  flex: none;
  gap: 8px;
  height: 50px;
  margin: 10px var(--dock-gap) 0;
  padding: 0 14px;
  border-radius: var(--paper-radius);
  background: var(--paper-bg);
  backdrop-filter: var(--paper-blur);
  -webkit-backdrop-filter: var(--paper-blur);
  border: 1px solid var(--paper-border);
  box-shadow: var(--paper-shadow-sm);
}
.editor-head .brand { margin-right: 10px; }
.scene-name { min-width: 0; display: flex; align-items: center; gap: 4px; color: var(--muted); padding: 0 12px; border-left: 1px solid var(--border); }
.scene-name input { width: clamp(130px, 13vw, 235px); min-width: 0; padding: 5px 4px; font-weight: 600; color: var(--text); border-radius: 4px; border: 0; background: transparent; text-overflow: ellipsis; }
.scene-name input:hover, .scene-name input:focus { background: var(--surface-soft); }
.tools, .status { display: flex; align-items: center; gap: 3px; }
.status { gap: 6px; color: var(--muted); font-size: 12px; white-space: nowrap; }
.status i { width: 7px; height: 7px; border-radius: 50%; background: #319968; }
.status.warn i { background: #cf7925; }
.divider { height: 20px; margin: 0 6px; border-left: 1px solid var(--border); }
dialog {
  width: min(92vw, 510px);
  padding: 0;
  background: var(--paper-bg-strong);
  backdrop-filter: var(--paper-blur);
  -webkit-backdrop-filter: var(--paper-blur);
  color: var(--text);
  max-height: 88dvh;
  border: 1px solid var(--paper-border);
  border-radius: var(--paper-radius);
  box-shadow: var(--paper-shadow);
}
dialog::backdrop { background: rgba(37, 31, 27, 0.34); backdrop-filter: blur(2px); }
.dialog-body { padding: 20px 24px 24px; font-size: 13px; }
.share-body { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.link-row .row { flex-wrap: nowrap; }
.link-row input { flex: 1; }
.member-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.member-chip { display: flex; align-items: center; gap: 6px; font-size: 13px; }
kbd { background: var(--surface-soft); border: 1px solid var(--border); border-radius: 4px; padding: 2px 6px; font-size: 11px; white-space: nowrap; }
.shortcut-group { display: flex; flex-direction: column; gap: 6px; }
.shortcut-group + .shortcut-group { margin-top: 8px; }
.shortcut-title { font-size: 12px; color: var(--muted); font-weight: 600; margin: 0; }
.shortcut-row { gap: 10px; }
@media (max-width: 1160px) {
  .editor-head { padding: 0 10px; gap: 4px; }
  .editor-head .flat span { display: none; }
}
@media (max-width: 885px) {
  .scene-name svg { display: none; }
  .scene-name { padding: 0 4px; }
  .editor-head .brand { margin: 0; font-size: 17px; }
}
@media (max-width: 740px) {
  .editor-head { flex-wrap: wrap; height: auto; margin: 8px 8px 0; padding: 7px 8px; row-gap: 4px; border-radius: 14px; }
  .scene-name { flex: 1; }
  .scene-name input { width: 100%; }
  .status, .editor-head .spacer { display: none; }
  .editor-head .btn.primary { padding: 5px 8px; }
  .tools { order: 1; width: 100%; justify-content: space-evenly; }
  .tools .btn.flat span { display: inline; }
  .tools .btn { padding: 5px; }
  .dialog-body { padding: 15px; }
}
@media (max-width: 420px) {
  .scene-name { border: 0; padding: 0; }
  .editor-head .btn.flat { padding: 3px; }
  .editor-head .btn.primary { font-size: 12px; }
}
</style>
