export function navigate(to: string): void {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function parseHashToken(hash: string): string {
  const raw = hash.replace(/^#/, "");
  if (!raw) return "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function sceneIdFromLocation(pathname: string): { kind: "home" | "viewer" | "editor" | "manage" | "unknown"; id: string } {
  const match = /^\/(s|e|m)\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
  if (!match) return pathname === "/" ? { kind: "home", id: "" } : { kind: "unknown", id: "" };
  const kind = match[1] === "s" ? "viewer" : match[1] === "e" ? "editor" : "manage";
  return { kind, id: match[2]! };
}
