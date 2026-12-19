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

export interface MemberInfo {
  clientId: number;
  name: string;
  color: string;
  role: string;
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

export function readMembers(provider: WebsocketProvider, selfClientId: number): MemberInfo[] {
  const members: MemberInfo[] = [];
  provider.awareness.getStates().forEach((state, clientId) => {
    const user = (state as { user?: { name?: unknown; color?: unknown; role?: unknown } } | undefined)?.user;
    if (!user || typeof user.name !== "string") return;
    members.push({
      clientId,
      name: user.name,
      color: typeof user.color === "string" ? user.color : colorForClient(clientId),
      role: typeof user.role === "string" ? user.role : "viewer",
    });
  });
  const self = members.find((member) => member.clientId === selfClientId);
  if (self) {
    members.splice(members.indexOf(self), 1);
    members.unshift(self);
  }
  return members;
}
