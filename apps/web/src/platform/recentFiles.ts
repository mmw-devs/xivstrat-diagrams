export interface RecentLocalFile {
  filePath: string;
  fileName: string;
  title: string;
  openedAt: string;
}

export const MAX_RECENT_LOCAL_FILES = 12;
const storageKey = "xivstrat:lite:recent-files";

/** 同时兼容 POSIX `/` 与 Windows `\` 路径分隔符提取文件名。 */
export function fileNameFromPath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  const base = idx >= 0 ? normalized.slice(idx + 1) : normalized;
  return base || filePath;
}

function readStorage(): string | null {
  try {
    return globalThis.window?.localStorage?.getItem(storageKey) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(value: string | null): void {
  try {
    const storage = globalThis.window?.localStorage;
    if (!storage) return;
    if (value === null) storage.removeItem(storageKey);
    else storage.setItem(storageKey, value);
  } catch {
    // 存储不可用时静默降级。
  }
}

export function getRecentLocalFiles(): RecentLocalFile[] {
  const raw = readStorage();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentLocalFile =>
          !!item &&
          typeof item === "object" &&
          typeof (item as RecentLocalFile).filePath === "string" &&
          (item as RecentLocalFile).filePath.length > 0 &&
          typeof (item as RecentLocalFile).fileName === "string" &&
          typeof (item as RecentLocalFile).title === "string" &&
          typeof (item as RecentLocalFile).openedAt === "string",
      )
      .slice(0, MAX_RECENT_LOCAL_FILES);
  } catch {
    return [];
  }
}

export function rememberLocalFile(
  entry: Omit<RecentLocalFile, "openedAt"> & { openedAt?: string },
): RecentLocalFile[] {
  const filePath = entry.filePath.trim();
  if (!filePath) return getRecentLocalFiles();
  const item: RecentLocalFile = {
    filePath,
    fileName: entry.fileName.trim() || fileNameFromPath(filePath),
    title: entry.title.trim() || "未命名场景",
    openedAt: entry.openedAt ?? new Date().toISOString(),
  };
  const next = [item, ...getRecentLocalFiles().filter((old) => old.filePath !== filePath)].slice(
    0,
    MAX_RECENT_LOCAL_FILES,
  );
  writeStorage(JSON.stringify(next));
  return next;
}

export function forgetLocalFile(filePath: string): RecentLocalFile[] {
  const next = getRecentLocalFiles().filter((item) => item.filePath !== filePath);
  writeStorage(JSON.stringify(next));
  return next;
}

export function clearRecentLocalFiles(): void {
  writeStorage(null);
}
