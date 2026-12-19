<script setup lang="ts">
import { useEditorContext } from "../composables/editorContext";

const editor = useEditorContext();
const {
  scene,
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
  onTitleChange,
  onNameChange,
  copyText,
  copyAgentPrompt,
} = editor;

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
  <header class="card editor-head">
    <div class="row head-row">
      <input
        class="input title-input"
        type="text"
        maxlength="80"
        placeholder="场景标题"
        :value="scene?.title ?? ''"
        @change="onTitleChange"
      />
      <span class="tag" :class="{ ok: synced, warn: !synced }">
        {{ synced ? "已连接实时房间" : connection === "connected" ? "正在同步…" : "正在重新连接…" }}
      </span>
      <span class="tag">最近落盘 {{ savedAt ? formatClock(savedAt) : "—" }}</span>
      <span class="tag ok">已校验版本 v{{ validatedVersion ?? "—" }}</span>
      <span class="spacer"></span>
      <button class="btn small" type="button" :disabled="!canUndo" title="Ctrl/⌘ + Z" @click="doUndo">撤销</button>
      <button class="btn small" type="button" :disabled="!canRedo" title="Ctrl/⌘ + Shift + Z" @click="doRedo">重做</button>
      <a class="btn small" :href="readUrl" target="_blank" rel="noopener">打开只读播放 ↗</a>
    </div>

    <details class="share">
      <summary>分享链接与在线成员（{{ members.length }} 人在线）</summary>
      <div class="share-body">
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
      </div>
    </details>

    <details class="share">
      <summary>Agent 接入（把你的 agent 接到当前场景）</summary>
      <div class="share-body">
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
    </details>
  </header>
</template>

<style scoped>
.editor-head { padding: 10px 14px; margin-bottom: 0; position: relative; z-index: 20; }
.head-row { gap: 8px; }
.title-input { flex: 1 1 220px; max-width: 420px; font-size: 15px; font-weight: 600; }
.spacer { flex: 1; }
.share { margin-top: 8px; }
.share summary { cursor: pointer; font-size: 13px; color: var(--accent); user-select: none; }
.share-body { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; position: absolute; left: 0; right: 0; top: 100%; z-index: 25; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow); }
.link-row .field { width: 100%; }
.members-row { align-items: flex-end; }
.member-chips { display: flex; gap: 6px; flex-wrap: wrap; padding-bottom: 4px; }
.member-chip { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--border); border-radius: 999px; padding: 2px 9px; font-size: 12px; }
@media (max-width: 820px) {
  .editor-head { position: static; }
}
</style>
