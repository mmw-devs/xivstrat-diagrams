import type { EditorHost, FileFilter, SaveFileResult } from "./host.ts";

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

export function createWebHost(): EditorHost {
  return {
    edition: "web-full",
    nativeFileSystem: false,
    async saveBlob(blob: Blob, suggestedName: string, _filters?: FileFilter[]): Promise<SaveFileResult> {
      return triggerBrowserDownload(blob, suggestedName);
    },
  };
}
