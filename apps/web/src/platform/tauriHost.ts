import { validateScene, type Scene } from "@xivstrat/diagram-core";
import { resolveBackgroundUrl } from "../assets.ts";
import type {
  EditorHost,
  FileFilter,
  NativeMenuCommand,
  OpenedSceneFile,
  RecoveryDraft,
  SaveFileResult,
} from "./host.ts";
import {
  MAX_LOCAL_IMAGE_BYTES,
  hasLocalAssetPrefix,
  isLocalAssetId,
  normalizeImageExt,
} from "./localAssets.ts";

export interface TauriBridge {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  listen<T>(event: string, handler: (payload: T) => void): Promise<() => void>;
  setWindowTitle(title: string): void;
  onCloseRequested(handler: () => boolean | Promise<boolean>): Promise<() => void>;
  destroyWindow(): Promise<void>;
}

interface RawSceneFile {
  filePath: string;
  fileName: string;
  content: string;
}

interface RawAssetBytes {
  bytes: number[];
  mime: string;
}

interface GlobalTauriWindow {
  __TAURI__?: {
    core?: {
      invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
    event?: {
      listen?: <T>(
        event: string,
        handler: (ev: { payload: T }) => void,
      ) => Promise<() => void>;
    };
    window?: {
      getCurrentWindow?: () => {
        setTitle?: (title: string) => Promise<void>;
        destroy?: () => Promise<void>;
        close?: () => Promise<void>;
        onCloseRequested?: (
          handler: (ev: { preventDefault: () => void }) => void | Promise<void>,
        ) => Promise<() => void>;
      };
    };
  };
}

const VALID_MENU_COMMANDS = new Set<NativeMenuCommand>([
  "new",
  "open",
  "save",
  "save-as",
  "export",
  "undo",
  "redo",
]);

function getGlobalTauri(): GlobalTauriWindow["__TAURI__"] | undefined {
  return (globalThis as { window?: GlobalTauriWindow }).window?.__TAURI__;
}

export function isTauriRuntime(): boolean {
  return typeof getGlobalTauri()?.core?.invoke === "function";
}

function createGlobalBridge(): TauriBridge {
  const tauri = getGlobalTauri();
  const invokeFn = tauri?.core?.invoke;
  if (!invokeFn) {
    throw new Error("当前环境未检测到 Tauri 运行时");
  }
  return {
    invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
      return invokeFn<T>(cmd, args);
    },
    async listen<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
      const listenFn = tauri?.event?.listen;
      if (!listenFn) return () => {};
      return listenFn<T>(event, (ev) => handler(ev.payload));
    },
    setWindowTitle(title: string): void {
      if (typeof document !== "undefined") {
        document.title = title;
      }
      const win = tauri?.window?.getCurrentWindow?.();
      void win?.setTitle?.(title);
    },
    async onCloseRequested(handler: () => boolean | Promise<boolean>): Promise<() => void> {
      const win = tauri?.window?.getCurrentWindow?.();
      if (!win?.onCloseRequested) return () => {};
      return win.onCloseRequested(async (ev) => {
        const allow = await handler();
        if (!allow) {
          ev.preventDefault();
        }
      });
    },
    async destroyWindow(): Promise<void> {
      const win = tauri?.window?.getCurrentWindow?.();
      if (win?.destroy) {
        await win.destroy();
      } else if (win?.close) {
        await win.close();
      }
    },
  };
}

function sanitizeSceneFileName(raw?: string): string {
  const trimmed = (raw ?? "").trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_");
  const base = trimmed.length > 0 ? trimmed.slice(0, 64) : "stratboard";
  return base.endsWith(".xivstrat.json") ? base : `${base}.xivstrat.json`;
}

function parseAndValidateSceneFile(raw: RawSceneFile): OpenedSceneFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.content);
  } catch {
    throw new Error("文件不是合法的 JSON");
  }
  const validation = validateScene(parsed);
  if (!validation.ok) {
    throw new Error(`场景校验未通过：${validation.issues[0]?.message ?? "格式错误"}`);
  }
  return {
    scene: validation.scene,
    filePath: raw.filePath,
    fileName: raw.fileName,
  };
}

function toBlob(raw: RawAssetBytes): Blob {
  return new Blob([new Uint8Array(raw.bytes)], { type: raw.mime || "application/octet-stream" });
}

/**
 * Tauri v2 桌面端宿主实现。
 * 通过 window.__TAURI__ 与极薄 Rust 壳通信，不向 apps/web 引入任何 @tauri-apps/* npm 依赖。
 */
export function createTauriHost(bridgeOverride?: TauriBridge): EditorHost {
  const bridge = bridgeOverride ?? createGlobalBridge();
  const assetUrlCache = new Map<string, string>();

  async function readLocalAssetBlob(assetId: string): Promise<Blob | null> {
    const key = assetId.trim();
    if (!isLocalAssetId(key)) return null;
    const raw = await bridge.invoke<RawAssetBytes | null>("read_local_asset", { assetId: key });
    if (!raw || !Array.isArray(raw.bytes) || raw.bytes.length === 0) return null;
    return toBlob(raw);
  }

  return {
    edition: "desktop-lite",
    nativeFileSystem: true,

    async saveBlob(
      blob: Blob,
      suggestedName: string,
      filters?: FileFilter[],
    ): Promise<SaveFileResult> {
      const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
      const savedPath = await bridge.invoke<string | null>("save_binary_dialog", {
        suggestedName,
        bytes,
        filters: filters ?? [],
      });
      if (!savedPath) return { saved: false };
      return { saved: true, filePath: savedPath, fileName: suggestedName };
    },

    async openSceneFile(): Promise<OpenedSceneFile | null> {
      const raw = await bridge.invoke<RawSceneFile | null>("open_scene_dialog");
      if (!raw) return null;
      return parseAndValidateSceneFile(raw);
    },

    async openSceneByPath(filePath: string): Promise<OpenedSceneFile> {
      const raw = await bridge.invoke<RawSceneFile>("read_scene_file", { path: filePath });
      return parseAndValidateSceneFile(raw);
    },

    async saveSceneFile(
      scene: Scene,
      currentPath: string | null,
      options?: { saveAs?: boolean },
    ): Promise<SaveFileResult> {
      const content = JSON.stringify(scene, null, 2);
      if (currentPath && !options?.saveAs) {
        await bridge.invoke<void>("write_scene_file", { path: currentPath, content });
        return { saved: true, filePath: currentPath };
      }
      const suggestedName = sanitizeSceneFileName(scene.title);
      const savedPath = await bridge.invoke<string | null>("save_scene_dialog", {
        suggestedName,
        content,
      });
      if (!savedPath) return { saved: false };
      return { saved: true, filePath: savedPath, fileName: suggestedName };
    },

    async pickLocalBackground(): Promise<string | null> {
      return bridge.invoke<string | null>("pick_and_import_background");
    },

    async importLocalBackgroundFile(blob: Blob, nameOrMime?: string): Promise<string> {
      const ext =
        (nameOrMime ? normalizeImageExt(nameOrMime) : null) ??
        (blob.type ? normalizeImageExt(blob.type) : null);
      if (!ext) {
        throw new Error("仅支持 PNG、WebP 或 JPEG 图片格式");
      }
      if (blob.size <= 0) {
        throw new Error("图片文件为空");
      }
      if (blob.size > MAX_LOCAL_IMAGE_BYTES) {
        throw new Error("本地背景图不能超过 10 MB");
      }
      const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
      return bridge.invoke<string>("import_background_bytes", { bytes, ext });
    },

    async resolveLocalAssetUrl(assetId: string): Promise<string | null> {
      const key = assetId.trim();
      if (!isLocalAssetId(key)) return null;
      const cached = assetUrlCache.get(key);
      if (cached) return cached;
      const blob = await readLocalAssetBlob(key);
      if (!blob || typeof URL?.createObjectURL !== "function") return null;
      const url = URL.createObjectURL(blob);
      assetUrlCache.set(key, url);
      return url;
    },

    async loadBackgroundBlob(assetId: string): Promise<Blob | null> {
      const key = assetId.trim();
      if (!key) return null;
      if (isLocalAssetId(key)) {
        return readLocalAssetBlob(key);
      }
      if (hasLocalAssetPrefix(key)) {
        return null;
      }
      const remoteUrl = resolveBackgroundUrl(key);
      if (!remoteUrl || !/^https?:\/\//i.test(remoteUrl)) return null;
      const raw = await bridge.invoke<RawAssetBytes | null>("fetch_remote_asset", {
        url: remoteUrl,
      });
      if (!raw || !Array.isArray(raw.bytes) || raw.bytes.length === 0) return null;
      return toBlob(raw);
    },

    async loadRecoveryDraft(): Promise<RecoveryDraft | null> {
      try {
        const text = await bridge.invoke<string | null>("load_recovery_draft");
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
        await bridge.invoke<void>("save_recovery_draft", {
          content: payload ? JSON.stringify(payload) : null,
        });
      } catch {
        // 恢复草稿写入失败不中断用户编辑。
      }
    },

    setWindowTitle(title: string): void {
      bridge.setWindowTitle(title);
    },

    onCloseRequested(handler: () => boolean | Promise<boolean>): Promise<() => void> {
      return bridge.onCloseRequested(handler);
    },

    async onOpenFilePath(handler: (filePath: string) => void): Promise<() => void> {
      const unlisten = await bridge.listen<string>("xivstrat://open-file", (filePath) => {
        if (typeof filePath === "string" && filePath.trim().length > 0) {
          handler(filePath);
        }
      });
      try {
        const initial = await bridge.invoke<string[]>("take_initial_open_files");
        if (Array.isArray(initial)) {
          for (const filePath of initial) {
            if (typeof filePath === "string" && filePath.trim().length > 0) {
              handler(filePath);
            }
          }
        }
      } catch {
        // 启动参数读取失败不影响编辑器运行。
      }
      return unlisten;
    },

    onNativeMenuCommand(handler: (command: NativeMenuCommand) => void): Promise<() => void> {
      return bridge.listen<string>("xivstrat://menu", (cmd) => {
        if (VALID_MENU_COMMANDS.has(cmd as NativeMenuCommand)) {
          handler(cmd as NativeMenuCommand);
        }
      });
    },

    forceCloseWindow(): Promise<void> {
      return bridge.destroyWindow();
    },
  };
}
