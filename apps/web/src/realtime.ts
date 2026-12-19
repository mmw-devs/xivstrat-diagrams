import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";

export interface RoomConnection {
  doc: Y.Doc;
  provider: WebsocketProvider;
  destroy(): void;
}

export function websocketBase(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws`;
}

export function connectRoom(id: string, editToken?: string | null): RoomConnection {
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(websocketBase(), id, doc, {
    params: editToken ? { edit: editToken } : {},
    connect: true,
  });
  return {
    doc,
    provider,
    destroy() {
      provider.destroy();
      doc.destroy();
    },
  };
}

export interface PresencePoint {
  x: number;
  y: number;
}

/**
 * 编辑者的协作状态：当前停在哪个关键帧、选中了哪些对象、光标在场地中的坐标。
 * 播放进度不在这里，也不应加进来。
 */
export interface PresenceInfo {
  keyframeId: string;
  selectedObjectIds: string[];
  cursor: PresencePoint | null;
}

export interface MemberInfo {
  clientId: number;
  name: string;
  color: string;
  role: string;
  keyframeId: string;
  selectedObjectIds: string[];
  cursor: PresencePoint | null;
}

const palette = ["#1f6feb", "#0e9f6e", "#d97706", "#9333ea", "#dc2626", "#0891b2", "#be185d", "#4d7c0f"];

export function colorForClient(clientId: number): string {
  return palette[Math.abs(clientId) % palette.length]!;
}

export function setLocalAwareness(
  provider: WebsocketProvider,
  info: { name: string; role: string; color?: string },
): void {
  provider.awareness.setLocalStateField("user", {
    name: info.name,
    role: info.role,
    color: info.color ?? colorForClient(provider.doc.clientID),
  });
}

function parsePresence(raw: unknown): PresenceInfo {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const keyframeId = typeof value.keyframeId === "string" ? value.keyframeId : "";
  const selectedObjectIds = Array.isArray(value.selectedObjectIds)
    ? value.selectedObjectIds
        .filter((id): id is string => typeof id === "string")
        .slice(0, 500)
    : [];
  const rawCursor = value.cursor as Record<string, unknown> | null | undefined;
  const cursor =
    rawCursor &&
    typeof rawCursor === "object" &&
    typeof rawCursor.x === "number" &&
    Number.isFinite(rawCursor.x) &&
    typeof rawCursor.y === "number" &&
    Number.isFinite(rawCursor.y)
      ? { x: rawCursor.x, y: rawCursor.y }
      : null;
  return { keyframeId, selectedObjectIds, cursor };
}

/** 合并写入本机的协作状态；未传的字段保持原值，避免改名时把光标和选中对象冲掉。 */
export function setLocalPresence(
  provider: WebsocketProvider,
  patch: Partial<PresenceInfo>,
): void {
  const local = provider.awareness.getLocalState() as { presence?: unknown } | null;
  const current = parsePresence(local?.presence);
  provider.awareness.setLocalStateField("presence", { ...current, ...patch });
}

export function readMembers(provider: WebsocketProvider, selfClientId: number): MemberInfo[] {
  const members: MemberInfo[] = [];
  provider.awareness.getStates().forEach((state, clientId) => {
    const typed = (state ?? {}) as {
      user?: { name?: unknown; color?: unknown; role?: unknown };
      presence?: unknown;
    };
    const user = typed.user;
    if (!user || typeof user.name !== "string") return;
    const presence = parsePresence(typed.presence);
    members.push({
      clientId,
      name: user.name,
      color: typeof user.color === "string" ? user.color : colorForClient(clientId),
      role: typeof user.role === "string" ? user.role : "viewer",
      keyframeId: presence.keyframeId,
      selectedObjectIds: presence.selectedObjectIds,
      cursor: presence.cursor,
    });
  });
  const self = members.find((member) => member.clientId === selfClientId);
  if (self) {
    members.splice(members.indexOf(self), 1);
    members.unshift(self);
  }
  return members;
}
