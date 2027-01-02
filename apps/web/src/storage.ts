export interface RecentScene {
  id: string;
  title: string;
  savedAt: string;
}

const recentKey = "xivstrat:recent";
const cursorTrailsKey = "xivstrat:cursor-trails";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // 隐私模式等场景下本地存储不可用，忽略。
  }
}

export function getEditToken(id: string): string | null {
  return read(`xivstrat:edit:${id}`);
}

export function saveEditToken(id: string, token: string): void {
  write(`xivstrat:edit:${id}`, token);
}

export function getManageToken(id: string): string | null {
  return read(`xivstrat:manage:${id}`);
}

export function saveManageToken(id: string, token: string): void {
  write(`xivstrat:manage:${id}`, token);
}

export function forgetSceneTokens(id: string): void {
  write(`xivstrat:edit:${id}`, null);
  write(`xivstrat:manage:${id}`, null);
}

export function getName(): string {
  const existing = read("xivstrat:name");
  if (existing) return existing;
  const generated = `访客${Math.floor(1000 + Math.random() * 9000)}`;
  write("xivstrat:name", generated);
  return generated;
}

export function setName(name: string): void {
  write("xivstrat:name", name);
}

export function getRecentScenes(): RecentScene[] {
  const raw = read(recentKey);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RecentScene[]) : [];
  } catch {
    return [];
  }
}

export function rememberScene(id: string, title: string): void {
  const next = [{ id, title, savedAt: new Date().toISOString() }, ...getRecentScenes().filter((item) => item.id !== id)].slice(0, 12);
  write(recentKey, JSON.stringify(next));
}

export function forgetRecentScene(id: string): void {
  write(recentKey, JSON.stringify(getRecentScenes().filter((item) => item.id !== id)));
}

export function getCursorTrailsEnabled(): boolean {
  return read(cursorTrailsKey) !== "0";
}

export function setCursorTrailsEnabled(enabled: boolean): void {
  write(cursorTrailsKey, enabled ? "1" : "0");
}
