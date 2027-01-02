import { validateScene, type Scene } from "@xivstrat/diagram-core";
import type { EditorHost, FileFilter, RecoveryDraft, SaveFileResult } from "./host.ts";
import { createMemoryLocalAssetStore, isLocalAssetId } from "./localAssets.ts";

const recoveryKey = "xivstrat:lite:recovery";

function triggerBrowserDownload(blob: Blob, suggestedName: string): SaveFileResult {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = suggestedName;
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
  return { saved: true, fileName: suggestedName };
}

function sanitizeFileName(raw?: string): string {
  const trimmed = (raw ?? "").trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_");
  const base = trimmed.length > 0 ? trimmed.slice(0, 64) : "stratboard";
  return base.endsWith(".xivstrat.json") ? base : `${base}.xivstrat.json`;
}

/**
 * 浏览器调试与无 Tauri 壳时的默认 Lite 宿主实现。
 * 使用浏览器下载保存文件，使用 localStorage 暂存崩溃恢复草稿，使用内存存储本地背景图。
 */
export function createLiteHost(): EditorHost {
  const localAssets = createMemoryLocalAssetStore();

  async function importLocalBackgroundFile(blob: Blob, nameOrMime?: string): Promise<string> {
    return localAssets.importBlob(blob, nameOrMime);
  }

  function pickLocalBackground(): Promise<string | null> {
    if (typeof document === "undefined") return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/png,image/jpeg,image/webp";
      input.style.display = "none";

      let settled = false;
      const cleanup = () => {
        input.removeEventListener("change", onChange);
        input.removeEventListener("cancel", onCancel);
        input.remove();
      };
      const finish = (value: string | null) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };
      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };
      const onCancel = () => finish(null);
      const onChange = () => {
        const file = input.files?.[0];
        if (!file) {
          finish(null);
          return;
        }
        importLocalBackgroundFile(file, file.name || file.type).then(finish, fail);
      };

      input.addEventListener("change", onChange);
      input.addEventListener("cancel", onCancel);
      document.body.appendChild(input);
      input.click();
    });
  }

  return {
    edition: "desktop-lite",
    nativeFileSystem: false,
    async saveBlob(blob: Blob, suggestedName: string, _filters?: FileFilter[]): Promise<SaveFileResult> {
      return triggerBrowserDownload(blob, suggestedName);
    },
    async saveSceneFile(
      scene: Scene,
      _currentPath: string | null,
      _options?: { saveAs?: boolean },
    ): Promise<SaveFileResult> {
      const fileName = sanitizeFileName(scene.title);
      const blob = new Blob([JSON.stringify(scene, null, 2)], { type: "application/json" });
      triggerBrowserDownload(blob, fileName);
      return { saved: true, filePath: null, fileName };
    },
    pickLocalBackground,
    importLocalBackgroundFile,
    async resolveLocalAssetUrl(assetId: string): Promise<string | null> {
      return isLocalAssetId(assetId) ? localAssets.getObjectUrl(assetId) : null;
    },
    async loadBackgroundBlob(assetId: string): Promise<Blob | null> {
      return isLocalAssetId(assetId) ? localAssets.getBlob(assetId) : null;
    },
    async loadRecoveryDraft(): Promise<RecoveryDraft | null> {
      try {
        const text = globalThis.window?.localStorage?.getItem(recoveryKey);
        if (!text) return null;
        const parsed = JSON.parse(text) as Partial<RecoveryDraft>;
        if (!parsed || typeof parsed !== "object" || !("scene" in parsed)) return null;
        const validation = validateScene(parsed.scene);
        if (!validation.ok) return null;
        return {
          scene: validation.scene,
          filePath: typeof parsed.filePath === "string" ? parsed.filePath : null,
          savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date().toISOString(),
        };
      } catch {
        return null;
      }
    },
    async saveRecoveryDraft(payload: RecoveryDraft | null): Promise<void> {
      try {
        const storage = globalThis.window?.localStorage;
        if (!storage) return;
        if (!payload) storage.removeItem(recoveryKey);
        else storage.setItem(recoveryKey, JSON.stringify(payload));
      } catch {
        // 隐私模式或存储配额已满时静默忽略，避免打断编辑。
      }
    },
    setWindowTitle(title: string): void {
      if (typeof document !== "undefined") {
        document.title = title;
      }
    },
  };
}
