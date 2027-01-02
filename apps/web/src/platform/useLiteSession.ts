import { computed, getCurrentInstance, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { validateScene, type Issue, type Scene } from "@xivstrat/diagram-core";
import {
  createSceneDoc,
  createUndoManager,
  readScene,
  replaceScene,
  syncScene,
} from "@xivstrat/diagram-editor";
import type { Doc, UndoManager } from "yjs";
import type { StructureOp } from "../api";
import type { SceneRoom } from "../composables/useSceneRoom";
import type { MemberInfo, PresenceInfo } from "../realtime";
import { createBlankScene, createStarterScene } from "../starter.ts";
import { useEditorHost, type EditorHost, type RecoveryDraft } from "./host.ts";
import { createLiteHost } from "./liteHost.ts";
import {
  fileNameFromPath,
  forgetLocalFile,
  getRecentLocalFiles,
  rememberLocalFile,
  type RecentLocalFile,
} from "./recentFiles.ts";

export interface LiteSessionOptions {
  /** 崩溃自动恢复草稿的防抖间隔（毫秒），默认 800ms。 */
  recoveryDebounceMs?: number;
}

function resolveDefaultHost(): EditorHost {
  return getCurrentInstance() ? useEditorHost() : createLiteHost();
}

function formatErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err.trim()) return err.trim();
  return fallback;
}

/**
 * Lite 单机桌面版场景会话：
 * - 完全基于本地内存 Y.Doc，不依赖 WebSocket / API / 在线协作模块。
 * - 所有结构性操作通过 syncScene(..., { origin }) 纳入 UndoManager，实现全操作撤销/重做。
 * - 维护文件路径、脏状态追踪与防抖崩溃恢复草稿。
 */
export function useLiteSession(
  hostOverride?: EditorHost,
  options: LiteSessionOptions = {},
): SceneRoom {
  const host =
    hostOverride && typeof hostOverride === "object" ? hostOverride : resolveDefaultHost();
  const recoveryDebounceMs = options.recoveryDebounceMs ?? 800;

  const localStored = ref(true);
  const fatalError = ref("");
  const loadingStage = ref("正在初始化本地编辑器…");
  const ready = ref(false);
  const connection = ref<"connecting" | "connected">("connected");
  const synced = ref(true);
  // 与协作版一致使用浅层 ref，避免 Vue 深度代理干扰 Yjs 与撤销记录。
  const scene = shallowRef<Scene | null>(null);
  const issues = ref<Issue[]>([]);
  const uiError = ref("");
  const editToken = ref("");
  const manageToken = ref("");
  const members = ref<MemberInfo[]>([]);
  const selfName = ref("");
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
  const recentFiles = ref<RecentLocalFile[]>(getRecentLocalFiles());
  const liteUiRequest = shallowRef<{ kind: "new" | "open" | "export"; seq: number } | null>(null);
  const pendingCloseConfirm = ref(false);
  const pendingExternalOpen = shallowRef<{ filePath: string; fileName: string; scene: Scene } | null>(null);

  const room = shallowRef<{ doc: Doc; provider: null; destroy: () => void } | null>(null);
  const origin = shallowRef<object>({ id: "lite-local" });
  let undoManager: UndoManager | null = null;
  let savedSnapshot = "";
  let copyTimer = 0;
  let recoveryTimer = 0;
  let uiSeq = 0;
  let disposed = false;
  const unlisteners: Array<() => void> = [];

  const readUrl = computed(() => "");
  const editUrl = computed(() => "");
  const manageUrl = computed(() => "");
  const agentSkillUrl = computed(() => "");
  const agentApiUrl = computed(() => "");
  const agentPrompt = computed(() => "");

  function updateTitle(): void {
    const base = scene.value?.title?.trim() || "未命名场景";
    const dirtySuffix = isDirty.value ? " · 未保存" : "";
    host.setWindowTitle?.(`${base}${dirtySuffix} — StratBoard Lite`);
  }

  function clearRecoveryTimer(): void {
    if (recoveryTimer) {
      globalThis.clearTimeout(recoveryTimer);
      recoveryTimer = 0;
    }
  }

  function scheduleRecoverySave(nextScene: Scene): void {
    if (!host.saveRecoveryDraft) return;
    clearRecoveryTimer();
    const snapshotScene = structuredClone(nextScene);
    const snapshotPath = filePath.value;
    recoveryTimer = globalThis.setTimeout(() => {
      recoveryTimer = 0;
      if (disposed || !isDirty.value) return;
      void host.saveRecoveryDraft?.({
        scene: snapshotScene,
        filePath: snapshotPath,
        savedAt: new Date().toISOString(),
      });
    }, recoveryDebounceMs) as unknown as number;
  }

  function clearRecoveryDraft(): void {
    clearRecoveryTimer();
    void host.saveRecoveryDraft?.(null);
  }

  function syncDirtyState(nextScene: Scene, serialized: string): void {
    if (!savedSnapshot) {
      isDirty.value = false;
      updateTitle();
      return;
    }
    const dirty = serialized !== savedSnapshot;
    const wasDirty = isDirty.value;
    isDirty.value = dirty;
    if (dirty) {
      scheduleRecoverySave(nextScene);
    } else if (wasDirty) {
      clearRecoveryDraft();
    }
    updateTitle();
  }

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
      syncDirtyState(validation.scene, JSON.stringify(validation.scene));
    } else {
      issues.value = validation.issues;
    }
  }

  function formatClock(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleTimeString("zh-CN", { hour12: false });
  }

  async function refreshMeta(): Promise<void> {}

  function showStructureError(err: unknown, fallback: string): void {
    uiError.value = formatErrorMessage(err, fallback);
  }

  function downloadDraft(): void {
    const target = scene.value ?? draftRaw.value;
    if (target === null || target === undefined) return;
    const blob = new Blob([JSON.stringify(target, null, 2)], { type: "application/json" });
    const rawTitle = (scene.value?.title ?? "").trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_");
    const fileName = `${rawTitle || "stratboard"}-draft-${Date.now()}.json`;
    void host.saveBlob(blob, fileName, [{ name: "JSON 文件", extensions: ["json"] }]);
  }

  function recoverToValid(): void {
    const currentRoom = room.value;
    if (!currentRoom || !scene.value) return;
    undoManager?.stopCapturing();
    replaceScene(currentRoom.doc, structuredClone(scene.value));
    undoManager?.stopCapturing();
    uiError.value = "已用最近一次通过的场景覆盖当前草稿";
  }

  function refreshMembers(): void {}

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

  function onNameChange(): void {}

  function updatePresence(_patch: Partial<PresenceInfo>): void {}

  async function copyText(text: string, label: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      copyNotice.value = "已复制" + label;
    } catch {
      copyNotice.value = "无法自动复制，请手动选中内容复制";
    }
    globalThis.clearTimeout(copyTimer);
    copyTimer = globalThis.setTimeout(() => {
      copyNotice.value = "";
    }, 2500) as unknown as number;
  }

  function copyAgentPrompt(): void {}

  async function commitStructure(candidate: Scene, _op: StructureOp): Promise<void> {
    const currentRoom = room.value;
    if (!currentRoom) throw new Error("本地文档不可用");
    // 强制切分撤销边界，确保每次结构性操作独立进出撤销栈，不与前次拖拽合并。
    undoManager?.stopCapturing();
    syncScene(currentRoom.doc, candidate, { origin: origin.value });
    undoManager?.stopCapturing();
  }

  function rememberPathIfPresent(targetPath: string | null, title?: string): void {
    if (!targetPath) return;
    recentFiles.value = rememberLocalFile({
      filePath: targetPath,
      fileName: fileNameFromPath(targetPath),
      title: title?.trim() || "未命名场景",
    });
  }

  function forgetRecentFile(targetPath: string): void {
    recentFiles.value = forgetLocalFile(targetPath);
  }

  function requestLiteUi(kind: "new" | "open" | "export"): void {
    uiSeq += 1;
    liteUiRequest.value = { kind, seq: uiSeq };
  }

  function onBeforeUnload(event: BeforeUnloadEvent): void {
    if (!isDirty.value) return;
    event.preventDefault();
    event.returnValue = "";
  }

  function loadScene(
    nextScene: Scene,
    meta?: { filePath?: string | null; markClean?: boolean },
  ): boolean {
    const currentRoom = room.value;
    if (!currentRoom) return false;
    const validation = validateScene(nextScene);
    if (!validation.ok) {
      issues.value = validation.issues;
      uiError.value = `场景校验未通过：${validation.issues[0]?.message ?? ""}`;
      return false;
    }
    const serialized = JSON.stringify(validation.scene);
    const markClean = meta?.markClean !== false;
    savedSnapshot = markClean ? serialized : "__unsaved__";
    if (meta?.filePath !== undefined) {
      filePath.value = meta.filePath;
    }
    // 整体替换不带 tracking origin，避免混入上一个文件的撤销栈。
    replaceScene(currentRoom.doc, structuredClone(validation.scene));
    undoManager?.clear();
    refreshHistory();
    scene.value = validation.scene;
    draftRaw.value = validation.scene;
    issues.value = [];
    uiError.value = "";
    if (markClean) {
      isDirty.value = false;
      clearRecoveryDraft();
      rememberPathIfPresent(filePath.value, validation.scene.title);
    } else {
      isDirty.value = true;
      scheduleRecoverySave(validation.scene);
    }
    updateTitle();
    return true;
  }

  function newBlankScene(options?: { title?: string; template?: "blank" | "starter" }): void {
    fatalError.value = "";
    const trimmedTitle = options?.title?.trim().slice(0, 80);
    const nextScene =
      options?.template === "starter"
        ? {
            ...createStarterScene(),
            ...(trimmedTitle ? { title: trimmedTitle } : {}),
          }
        : createBlankScene(trimmedTitle || undefined);
    loadScene(nextScene, { filePath: null, markClean: true });
    pendingRecovery.value = null;
  }

  function markSaved(nextFilePath?: string | null): void {
    if (nextFilePath !== undefined) {
      filePath.value = nextFilePath;
    }
    if (scene.value) {
      savedSnapshot = JSON.stringify(scene.value);
    }
    savedAt.value = new Date().toISOString();
    isDirty.value = false;
    clearRecoveryDraft();
    rememberPathIfPresent(filePath.value, scene.value?.title);
    updateTitle();
  }

  async function saveCurrentScene(options?: { saveAs?: boolean }): Promise<boolean> {
    if (!scene.value) return false;
    try {
      if (host.saveSceneFile) {
        const result = await host.saveSceneFile(scene.value, filePath.value, options);
        if (!result.saved) return false;
        markSaved(result.filePath !== undefined ? result.filePath : filePath.value);
        uiError.value = "";
        return true;
      }
      downloadDraft();
      markSaved(filePath.value);
      uiError.value = "";
      return true;
    } catch (err) {
      uiError.value = `保存失败：${formatErrorMessage(err, "保存场景失败")}`;
      return false;
    }
  }

  async function confirmCloseWithSave(): Promise<void> {
    pendingCloseConfirm.value = false;
    const saved = await saveCurrentScene();
    if (!saved) return;
    await host.forceCloseWindow?.();
  }

  async function confirmCloseDiscard(): Promise<void> {
    pendingCloseConfirm.value = false;
    clearRecoveryDraft();
    await host.forceCloseWindow?.();
  }

  function cancelCloseConfirm(): void {
    pendingCloseConfirm.value = false;
  }

  async function handleExternalOpen(targetPath: string): Promise<void> {
    if (!host.openSceneByPath) return;
    try {
      const opened = await host.openSceneByPath(targetPath);
      if (disposed) return;
      const validation = validateScene(opened.scene);
      if (!validation.ok) {
        uiError.value = `打开文件失败：${validation.issues[0]?.message ?? "场景格式无效"}`;
        return;
      }
      if (isDirty.value) {
        pendingExternalOpen.value = {
          filePath: opened.filePath ?? targetPath,
          fileName: opened.fileName,
          scene: validation.scene,
        };
      } else {
        loadScene(validation.scene, {
          filePath: opened.filePath ?? targetPath,
          markClean: true,
        });
      }
    } catch (err) {
      if (!disposed) {
        uiError.value = `打开文件失败：${formatErrorMessage(err, "无法读取文件")}`;
      }
    }
  }

  async function saveAndOpenExternal(): Promise<void> {
    const pending = pendingExternalOpen.value;
    if (!pending) return;
    const saved = await saveCurrentScene();
    if (!saved) return;
    pendingExternalOpen.value = null;
    loadScene(pending.scene, { filePath: pending.filePath, markClean: true });
  }

  function replaceWithExternal(): void {
    const pending = pendingExternalOpen.value;
    if (!pending) return;
    pendingExternalOpen.value = null;
    loadScene(pending.scene, { filePath: pending.filePath, markClean: true });
  }

  function cancelExternalOpen(): void {
    pendingExternalOpen.value = null;
  }

  function registerUnlisten(promise: Promise<() => void> | undefined): void {
    if (!promise) return;
    void promise.then(
      (unlisten) => {
        if (disposed) unlisten();
        else unlisteners.push(unlisten);
      },
      () => {
        // 监听注册失败不阻塞主流程。
      },
    );
  }

  function restoreRecovery(): void {
    const draft = pendingRecovery.value;
    if (!draft) return;
    pendingRecovery.value = null;
    loadScene(draft.scene, { filePath: draft.filePath, markClean: false });
  }

  function dismissRecovery(): void {
    pendingRecovery.value = null;
    clearRecoveryDraft();
  }

  function bindDocument(doc: Doc): void {
    undoManager = createUndoManager(doc, origin.value);
    undoManager.on("stack-item-added", refreshHistory);
    undoManager.on("stack-item-popped", refreshHistory);
    undoManager.on("stack-cleared", refreshHistory);
    refreshHistory();
    doc.on("update", applyDoc);
  }

  onMounted(async () => {
    const doc = createSceneDoc(createBlankScene());
    room.value = { doc, provider: null, destroy: () => doc.destroy() };
    bindDocument(doc);
    applyDoc();
    if (scene.value) {
      savedSnapshot = JSON.stringify(scene.value);
    }
    isDirty.value = false;
    ready.value = true;
    updateTitle();
    globalThis.window?.addEventListener?.("beforeunload", onBeforeUnload as EventListener);

    if (host.loadRecoveryDraft) {
      try {
        const recovered = await host.loadRecoveryDraft();
        if (!disposed && recovered) {
          pendingRecovery.value = recovered;
        }
      } catch {
        // 恢复草稿读取失败不影响正常启动。
      }
    }

    registerUnlisten(
      host.onCloseRequested?.(() => {
        if (!isDirty.value) return true;
        pendingCloseConfirm.value = true;
        return false;
      }),
    );

    registerUnlisten(
      host.onOpenFilePath?.((targetPath) => {
        void handleExternalOpen(targetPath);
      }),
    );

    registerUnlisten(
      host.onNativeMenuCommand?.((cmd) => {
        if (cmd === "new") requestLiteUi("new");
        else if (cmd === "open") requestLiteUi("open");
        else if (cmd === "export") requestLiteUi("export");
        else if (cmd === "save") void saveCurrentScene();
        else if (cmd === "save-as") void saveCurrentScene({ saveAs: true });
        else if (cmd === "undo") doUndo();
        else if (cmd === "redo") doRedo();
      }),
    );
  });

  onBeforeUnmount(() => {
    disposed = true;
    while (unlisteners.length > 0) {
      const fn = unlisteners.pop();
      fn?.();
    }
    globalThis.window?.removeEventListener?.("beforeunload", onBeforeUnload as EventListener);
    globalThis.clearTimeout(copyTimer);
    clearRecoveryTimer();
    const currentRoom = room.value;
    if (currentRoom) {
      currentRoom.doc.off("update", applyDoc);
      currentRoom.destroy();
      room.value = null;
    }
    undoManager = null;
  });

  return {
    localMode: true,
    isLite: true as boolean,
    structuralUndoable: true as boolean,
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
