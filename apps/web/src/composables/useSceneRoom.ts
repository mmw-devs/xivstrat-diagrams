import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import type { Issue, Scene } from "@xivstrat/diagram-core";
import { validateScene } from "@xivstrat/diagram-core";
import { createUndoManager, readScene, replaceScene, syncScene } from "@xivstrat/diagram-editor";
import type { Doc, UndoManager } from "yjs";
import { ApiError, applyStructure, getScene, verifyEditToken, type StructureOp } from "../api";
import { createLocalDraft, storeLocalDraft } from "../localDraft";
import { parseHashToken } from "../navigation";
import type { RecoveryDraft } from "../platform/host";
import type { RecentLocalFile } from "../platform/recentFiles";
import {
  connectRoom,
  readMembers,
  setLocalAwareness,
  setLocalPresence,
  type MemberInfo,
  type PresenceInfo,
  type RoomConnection,
} from "../realtime";
import {
  getEditToken,
  getManageToken,
  getName,
  saveEditToken,
  setName,
} from "../storage";

export function useSceneRoom(id: string) {
  const localMode = id === "";
  const localStored = ref(false);
  const fatalError = ref("");
  const loadingStage = ref(localMode ? "正在恢复本地草稿…" : "正在验证编辑链接…");
  const ready = ref(false);
  const connection = ref<"connecting" | "connected">("connecting");
  const synced = ref(false);
  // 场景对象来自校验后的普通 JS 对象；用浅层 ref 避免 Vue 深度代理干扰 Yjs 与撤销记录。
  const scene = shallowRef<Scene | null>(null);
  const issues = ref<Issue[]>([]);
  const uiError = ref("");
  const editToken = ref("");
  const manageToken = ref("");
  const members = ref<MemberInfo[]>([]);
  const selfName = ref(localMode ? "" : getName());
  const copyNotice = ref("");
  const validatedVersion = ref<number | null>(null);
  const savedAt = ref("");
  const draftRaw = ref<unknown>(null);
  const canUndo = ref(false);
  const canRedo = ref(false);
  const structureBusy = ref(false);
  const filePath = ref<string | null>(null);
  const isDirty = ref(false);
  const pendingRecovery = shallowRef<RecoveryDraft | null>(null);
  const recentFiles = ref<RecentLocalFile[]>([]);
  const liteUiRequest = shallowRef<{ kind: "new" | "open" | "export"; seq: number } | null>(null);
  const pendingCloseConfirm = ref(false);
  const pendingExternalOpen = shallowRef<{ filePath: string; fileName: string; scene: Scene } | null>(null);

  const room = shallowRef<RoomConnection | ReturnType<typeof createLocalDraft> | null>(null);
  let disposed = false;
  let undoManager: UndoManager | null = null;
  const origin = shallowRef<object>({ id: "local" });
  let copyTimer = 0;
  let metaTimer = 0;

  const readUrl = computed(() => `${window.location.origin}/s/${id}`);
  const editUrl = computed(() => `${window.location.origin}/e/${id}#${editToken.value}`);
  const manageUrl = computed(() =>
    manageToken.value ? `${window.location.origin}/m/${id}#${manageToken.value}` : "",
  );
  const agentSkillUrl = computed(() => `${window.location.origin}/api/agent/skill`);
  const agentApiUrl = computed(() => `${window.location.origin}/api/scenes/${id}/agent`);
  const agentPrompt = computed(() =>
    [
      "请先读取这份技能说明，并按其中的流程操作：",
      agentSkillUrl.value,
      "",
      "我已经打开了这个动态站位图编辑器，接入信息如下：",
      `- 服务地址：${window.location.origin}`,
      `- 场景 ID：${id}`,
      `- 编辑令牌：${editToken.value}`,
      `- Agent JSON 接口：${agentApiUrl.value}`,
      "",
      "我的需求：",
    ].join("\n"),
  );

  function applyDoc(): void {
    const currentRoom = room.value;
    if (!currentRoom) return;
    const raw = readScene(currentRoom.doc);
    if (!raw) return;
    draftRaw.value = raw;
    const validation = validateScene(raw);
    if (validation.ok) {
      scene.value = validation.scene;
      issues.value = [];
      if (localMode) localStored.value = storeLocalDraft(validation.scene);
    } else {
      // 保留上一份有效场景用于继续显示和恢复，同时展示当前草稿的校验问题。
      issues.value = validation.issues;
    }
  }

  function formatClock(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleTimeString("zh-CN", { hour12: false });
  }

  async function refreshMeta(): Promise<void> {
    if (localMode) return;
    try {
      const view = await getScene(id);
      validatedVersion.value = view.version;
      savedAt.value = view.updatedAt;
    } catch {
      // 元数据查询失败不打断编辑，实时通道仍可继续工作。
    }
  }

  function showStructureError(err: unknown, fallback: string): void {
    if (err instanceof ApiError) {
      const detail = Array.isArray(err.issues) && err.issues.length
        ? `：${(err.issues[0] as { message?: string }).message ?? ""}`
        : "";
      uiError.value = err.message + detail;
    } else {
      uiError.value = fallback;
    }
  }

  function downloadDraft(): void {
    if (draftRaw.value === null || draftRaw.value === undefined) return;
    const blob = new Blob([JSON.stringify(draftRaw.value, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${id || "stratboard"}-draft-${Date.now()}.json`;
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  function recoverToValid(): void {
    const currentRoom = room.value;
    if (!currentRoom || !scene.value) return;
    replaceScene(currentRoom.doc, structuredClone(scene.value));
    uiError.value = "已用最近一次通过的场景覆盖当前草稿";
  }

  function refreshMembers(): void {
    const currentRoom = room.value;
    if (!currentRoom?.provider) return;
    members.value = readMembers(currentRoom.provider, currentRoom.doc.clientID);
  }

  function refreshHistory(): void {
    canUndo.value = undoManager?.canUndo() ?? false;
    canRedo.value = undoManager?.canRedo() ?? false;
  }

  function doUndo(): void {
    if (!undoManager || !undoManager.canUndo()) return;
    undoManager.undo();
  }

  function doRedo(): void {
    if (!undoManager || !undoManager.canRedo()) return;
    undoManager.redo();
  }

  function onNameChange(): void {
    const next = selfName.value.trim().slice(0, 20) || "访客";
    selfName.value = next;
    setName(next);
    const currentRoom = room.value;
    if (currentRoom?.provider) setLocalAwareness(currentRoom.provider, { name: next, role: "editor" });
  }

  /** 更新本机广播的协作状态（所在关键帧、选中对象、光标）。 */
  function updatePresence(patch: Partial<PresenceInfo>): void {
    const currentRoom = room.value;
    if (!currentRoom?.provider) return;
    setLocalPresence(currentRoom.provider, patch);
  }

  async function copyText(text: string, label: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      copyNotice.value = "已复制" + label;
    } catch {
      copyNotice.value = "无法自动复制，请手动选中内容复制";
    }
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => (copyNotice.value = ""), 2500);
  }

  function copyAgentPrompt(): void {
    copyText(agentPrompt.value, "Agent 接入指令");
  }

  /** 只有首页本地草稿能直接应用已校验的规划。协作场景即使断线也必须由服务端协调。 */
  async function commitStructure(candidate: Scene, op: StructureOp): Promise<void> {
    if (localMode) {
      const draft = room.value;
      if (!draft || draft.provider) throw new Error("本地草稿不可用");
      syncScene(draft.doc, candidate);
      return;
    }
    await applyStructure(id, editToken.value, op);
  }

  function loadScene(
    _scene: Scene,
    _meta?: { filePath?: string | null; markClean?: boolean },
  ): boolean {
    return false;
  }

  function newBlankScene(_options?: { title?: string; template?: "blank" | "starter" }): void {}

  function markSaved(_filePath?: string | null): void {}

  function restoreRecovery(): void {}

  function dismissRecovery(): void {}

  async function saveCurrentScene(_options?: { saveAs?: boolean }): Promise<boolean> {
    return false;
  }

  function requestLiteUi(_kind: "new" | "open" | "export"): void {}

  function forgetRecentFile(_filePath: string): void {}

  async function confirmCloseWithSave(): Promise<void> {}

  async function confirmCloseDiscard(): Promise<void> {}

  function cancelCloseConfirm(): void {}

  async function saveAndOpenExternal(): Promise<void> {}

  function replaceWithExternal(): void {}

  function cancelExternalOpen(): void {}

  function bindDocument(doc: Doc): void {
    undoManager = createUndoManager(doc, origin.value);
    undoManager.on("stack-item-added", refreshHistory);
    undoManager.on("stack-item-popped", refreshHistory);
    undoManager.on("stack-cleared", refreshHistory);
    refreshHistory();
    doc.on("update", applyDoc);
  }

  onMounted(async () => {
    if (localMode) {
      room.value = createLocalDraft();
      bindDocument(room.value.doc);
      applyDoc();
      ready.value = true;
      return;
    }

    const fromHash = parseHashToken(window.location.hash);
    editToken.value = fromHash || getEditToken(id) || "";
    if (fromHash) saveEditToken(id, fromHash);
    manageToken.value = getManageToken(id) || "";
    selfName.value = getName();

    if (!editToken.value) {
      fatalError.value = "这个地址里没有编辑令牌。请使用创建场景时得到的编辑链接（/e/场景 ID#令牌），或者先在首页打开场景。";
      return;
    }

    loadingStage.value = "正在验证编辑链接…";
    try {
      const result = await verifyEditToken(id, editToken.value);
      if (disposed) return;
      if (!result.valid) {
        fatalError.value = "编辑令牌无效，或者已经被管理员轮换失效。请向管理员要最新的编辑链接。";
        return;
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        fatalError.value = "场景不存在，可能已经被删除。";
      } else {
        fatalError.value = err instanceof ApiError ? err.message : "验证编辑链接失败";
      }
      return;
    }

    loadingStage.value = "正在读取最近通过校验的场景…";
    try {
      const view = await getScene(id);
      if (disposed) return;
      const valid = validateScene(view.scene);
      if (valid.ok) scene.value = valid.scene;
      validatedVersion.value = view.version;
      savedAt.value = view.updatedAt;
    } catch (err) {
      fatalError.value = err instanceof ApiError ? err.message : "读取场景失败";
      return;
    }

    loadingStage.value = "正在连接实时房间…";
    room.value = connectRoom(id, editToken.value);
    origin.value = { id: `local-${Math.random().toString(36).slice(2)}` };
    bindDocument(room.value.doc);
    setLocalAwareness(room.value.provider, { name: selfName.value, role: "editor" });
    refreshMembers();
    room.value.provider.awareness.on("change", refreshMembers);
    room.value.provider.on("status", (event: { status: string }) => {
      connection.value = event.status === "connected" ? "connected" : "connecting";
    });
    room.value.provider.on("connection-close", () => {
      connection.value = "connecting";
    });
    room.value.provider.on("closed", () => {
      synced.value = false;
      fatalError.value = "编辑令牌已经失效（管理员可能轮换了编辑链接）。请向管理员要最新的编辑链接。";
    });
    room.value.provider.on("sync", (isSynced: boolean) => {
      synced.value = isSynced;
      if (isSynced) {
        applyDoc();
        ready.value = true;
        void refreshMeta();
      }
    });
    if (room.value.provider.synced) {
      synced.value = true;
      applyDoc();
      ready.value = true;
    }
    metaTimer = window.setInterval(() => {
      if (synced.value) void refreshMeta();
    }, 5000);
  });

  onBeforeUnmount(() => {
    disposed = true;
    window.clearTimeout(copyTimer);
    window.clearInterval(metaTimer);
    const currentRoom = room.value;
    if (currentRoom) {
      currentRoom.provider?.awareness.off("change", refreshMembers);
      currentRoom.doc.off("update", applyDoc);
      currentRoom.destroy();
      room.value = null;
    }
    undoManager = null;
  });

  return {
    localMode,
    isLite: false as boolean,
    structuralUndoable: false as boolean,
    localStored,
    filePath,
    isDirty,
    pendingRecovery,
    recentFiles,
    liteUiRequest,
    pendingCloseConfirm,
    pendingExternalOpen,
    fatalError,
    loadingStage,
    ready,
    connection,
    synced,
    scene,
    issues,
    uiError,
    editToken,
    manageToken,
    members,
    selfName,
    copyNotice,
    validatedVersion,
    savedAt,
    draftRaw,
    canUndo,
    canRedo,
    structureBusy,
    room,
    origin,
    readUrl,
    editUrl,
    manageUrl,
    agentSkillUrl,
    agentApiUrl,
    agentPrompt,
    applyDoc,
    formatClock,
    refreshMeta,
    showStructureError,
    downloadDraft,
    recoverToValid,
    refreshMembers,
    refreshHistory,
    doUndo,
    doRedo,
    stopCapturing: () => undoManager?.stopCapturing(),
    onNameChange,
    updatePresence,
    copyText,
    copyAgentPrompt,
    commitStructure,
    loadScene,
    newBlankScene,
    markSaved,
    restoreRecovery,
    dismissRecovery,
    saveCurrentScene,
    requestLiteUi,
    forgetRecentFile,
    confirmCloseWithSave,
    confirmCloseDiscard,
    cancelCloseConfirm,
    saveAndOpenExternal,
    replaceWithExternal,
    cancelExternalOpen,
  };
}

export type SceneRoom = ReturnType<typeof useSceneRoom>;
export type SceneSession = SceneRoom;
