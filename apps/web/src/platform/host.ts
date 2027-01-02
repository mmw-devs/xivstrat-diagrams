import { inject, provide, type InjectionKey } from "vue";
import type { Scene } from "@xivstrat/diagram-core";
import { createWebHost } from "./webHost.ts";

export interface RecoveryDraft {
  scene: Scene;
  filePath: string | null;
  savedAt: string;
}

export interface OpenedSceneFile {
  scene: Scene;
  filePath: string | null;
  fileName: string;
}

export interface SaveFileResult {
  saved: boolean;
  filePath?: string | null;
  fileName?: string;
}

export interface FileFilter {
  name: string;
  extensions: string[];
}

export type NativeMenuCommand = "new" | "open" | "save" | "save-as" | "export" | "undo" | "redo";

export interface EditorHost {
  readonly edition: "web-full" | "desktop-lite";
  readonly nativeFileSystem: boolean;
  saveBlob(blob: Blob, suggestedName: string, filters?: FileFilter[]): Promise<SaveFileResult>;
  openSceneFile?: () => Promise<OpenedSceneFile | null>;
  openSceneByPath?: (filePath: string) => Promise<OpenedSceneFile>;
  saveSceneFile?: (
    scene: Scene,
    currentPath: string | null,
    options?: { saveAs?: boolean },
  ) => Promise<SaveFileResult>;
  pickLocalBackground?: () => Promise<string | null>;
  importLocalBackgroundFile?: (blob: Blob, nameOrMime?: string) => Promise<string>;
  resolveLocalAssetUrl?: (assetId: string) => Promise<string | null>;
  loadBackgroundBlob?: (assetId: string, signal?: AbortSignal) => Promise<Blob | null>;
  loadRecoveryDraft?: () => Promise<RecoveryDraft | null>;
  saveRecoveryDraft?: (payload: RecoveryDraft | null) => Promise<void>;
  setWindowTitle?: (title: string) => void;
  onCloseRequested?: (handler: () => boolean | Promise<boolean>) => Promise<() => void>;
  onOpenFilePath?: (handler: (filePath: string) => void) => Promise<() => void>;
  onNativeMenuCommand?: (handler: (command: NativeMenuCommand) => void) => Promise<() => void>;
  forceCloseWindow?: () => Promise<void>;
}

export const editorHostKey: InjectionKey<EditorHost> = Symbol("editorHost");

export function provideEditorHost(host: EditorHost): void {
  provide(editorHostKey, host);
}

/** 获取当前宿主适配器；在单测或未显式注入的上下文中回退为默认 Web 宿主。 */
export function useEditorHost(): EditorHost {
  return inject(editorHostKey, () => createWebHost(), true);
}
