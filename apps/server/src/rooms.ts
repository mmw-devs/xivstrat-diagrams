import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { WebSocket } from "ws";
import { createSceneDoc, ensureSceneShape, readScene } from "@xivstrat/diagram-editor";
import { validateScene } from "@xivstrat/diagram-core";
import type { SceneStore } from "./db.ts";

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const MESSAGE_QUERY_AWARENESS = 3;

interface Connection {
  ws: WebSocket;
  awarenessIds: Set<number>;
  canEdit: boolean;
}

interface Room {
  id: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  conns: Set<Connection>;
}

export class SceneNotFoundError extends Error {
  constructor(id: string) {
    super(`scene ${id} not found`);
    this.name = "SceneNotFoundError";
  }
}

export interface RoomManagerOptions {
  saveDelayMs?: number;
  /** 持续编辑时最迟多久必须落盘一次。 */
  maxWaitMs?: number;
  /** 落盘失败后的首次重试间隔，之后按 2 倍退避。 */
  retryDelayMs?: number;
  retryMaxMs?: number;
  /** 房间没有连接后保留多久再回收（0 表示不回收）。 */
  roomIdleMs?: number;
  onPersist?: (sceneId: string, version: number | null, error?: unknown) => void;
}

function send(ws: WebSocket, payload: Uint8Array): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(payload);
  }
}

function toBytes(data: WebSocket.RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  if (Buffer.isBuffer(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  const view = data as ArrayBufferView;
  return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
}

function awarenessClientIds(update: Uint8Array): number[] {
  const decoder = decoding.createDecoder(update);
  const count = decoding.readVarUint(decoder);
  const ids: number[] = [];
  for (let index = 0; index < count; index += 1) {
    ids.push(decoding.readVarUint(decoder));
    decoding.readVarUint(decoder);
    decoding.readVarString(decoder);
  }
  return ids;
}

export class RoomManager {
  readonly rooms = new Map<string, Room>();
  private readonly dirty = new Set<string>();
  private readonly saveTimers = new Map<string, NodeJS.Timeout>();
  private readonly maxWaitTimers = new Map<string, NodeJS.Timeout>();
  private readonly retryTimers = new Map<string, NodeJS.Timeout>();
  private readonly idleTimers = new Map<string, NodeJS.Timeout>();
  private readonly retryAttempts = new Map<string, number>();
  private readonly saveDelayMs: number;
  private readonly maxWaitMs: number;
  private readonly retryDelayMs: number;
  private readonly retryMaxMs: number;
  private readonly roomIdleMs: number;
  private readonly onPersist: RoomManagerOptions["onPersist"];

  constructor(
    private readonly store: SceneStore,
    options: RoomManagerOptions = {},
  ) {
    this.saveDelayMs = options.saveDelayMs ?? 1500;
    this.maxWaitMs = options.maxWaitMs ?? Math.max(5000, this.saveDelayMs * 4);
    this.retryDelayMs = options.retryDelayMs ?? Math.max(500, this.saveDelayMs * 2);
    this.retryMaxMs = options.retryMaxMs ?? 30000;
    this.roomIdleMs = options.roomIdleMs ?? 30000;
    this.onPersist = options.onPersist;
  }

  open(id: string): Room {
    const existing = this.rooms.get(id);
    if (existing) return existing;

    const row = this.store.getRow(id);
    if (!row) throw new SceneNotFoundError(id);

    const doc = new Y.Doc();
    try {
      if (row.yjs_state && row.yjs_state.byteLength > 0) {
        Y.applyUpdate(doc, row.yjs_state, "storage");
      } else {
        const seeded = createSceneDoc(JSON.parse(row.current_scene));
        Y.applyUpdate(doc, Y.encodeStateAsUpdate(seeded), "storage");
        seeded.destroy();
      }
    } catch (error) {
      console.error(`[rooms] failed to restore ${id}, reseeding from official scene`, error);
      doc.destroy();
      const seeded = createSceneDoc(JSON.parse(row.current_scene));
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(seeded), "storage");
      seeded.destroy();
    }

    // 旧文档补齐过渡表，保证并发首次设置不同对象的过渡时不会争抢同一个父表。
    if (ensureSceneShape(doc)) {
      try {
        this.store.updateLiveState(id, Y.encodeStateAsUpdate(doc));
      } catch (error) {
        console.error(`[rooms] failed to persist migrated shape for ${id}`, error);
      }
    }

    const room: Room = {
      id,
      doc,
      awareness: new awarenessProtocol.Awareness(doc),
      conns: new Set(),
    };
    this.rooms.set(id, room);

    doc.on("update", (update: Uint8Array, origin: unknown) => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      const message = encoding.toUint8Array(encoder);
      for (const conn of room.conns) {
        if (conn !== origin) send(conn.ws, message);
      }
      this.markDirty(id);
    });

    room.awareness.on(
      "update",
      (
        changes: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        const changed = [...changes.added, ...changes.updated, ...changes.removed];
        if (changed.length === 0) return;
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(room.awareness, changed),
        );
        const message = encoding.toUint8Array(encoder);
        for (const conn of room.conns) {
          if (conn !== origin) send(conn.ws, message);
        }
      },
    );

    return room;
  }

  handleConnection(ws: WebSocket, sceneId: string, canEdit: boolean): void {
    let room: Room;
    try {
      room = this.open(sceneId);
    } catch {
      ws.close(4404, "scene not found");
      return;
    }

    const conn: Connection = { ws, awarenessIds: new Set(), canEdit };
    room.conns.add(conn);
    this.clearTimer(this.idleTimers, sceneId);

    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(encoder, room.doc);
    send(ws, encoding.toUint8Array(encoder));

    ws.on("message", (data) => {
      try {
        this.handleMessage(room, conn, toBytes(data), canEdit);
      } catch (error) {
        console.error(`[rooms] bad message from a client in ${sceneId}`, error);
        conn.ws.close(4400, "bad message");
      }
    });

    const cleanup = () => {
      if (!room.conns.delete(conn)) return;
      if (conn.awarenessIds.size > 0) {
        awarenessProtocol.removeAwarenessStates(
          room.awareness,
          Array.from(conn.awarenessIds),
          null,
        );
      }
      if (room.conns.size === 0) this.scheduleIdleClose(sceneId);
    };
    ws.on("close", cleanup);
    ws.on("error", cleanup);
  }

  disconnectEditors(id: string): void {
    const room = this.rooms.get(id);
    if (!room) return;
    for (const conn of Array.from(room.conns)) {
      if (conn.canEdit) conn.ws.close(4403, "edit token rotated");
    }
  }

  private handleMessage(
    room: Room,
    conn: Connection,
    payload: Uint8Array,
    canEdit: boolean,
  ): void {
    const decoder = decoding.createDecoder(payload);
    const messageType = decoding.readVarUint(decoder);

    if (messageType === MESSAGE_SYNC) {
      const syncType = decoding.peekVarUint(decoder);
      if (!canEdit && syncType !== syncProtocol.messageYjsSyncStep1) {
        return;
      }
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.readSyncMessage(decoder, encoder, room.doc, conn, (error) => {
        throw error;
      });
      if (encoding.length(encoder) > 1) {
        send(conn.ws, encoding.toUint8Array(encoder));
      }
      return;
    }

    if (messageType === MESSAGE_AWARENESS) {
      const update = decoding.readVarUint8Array(decoder);
      for (const clientId of awarenessClientIds(update)) {
        conn.awarenessIds.add(clientId);
      }
      awarenessProtocol.applyAwarenessUpdate(room.awareness, update, conn);
      return;
    }

    if (messageType === MESSAGE_QUERY_AWARENESS) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(
          room.awareness,
          Array.from(room.awareness.states.keys()),
        ),
      );
      send(conn.ws, encoding.toUint8Array(encoder));
      return;
    }

    console.warn(`[rooms] unknown message type ${messageType} in ${room.id}`);
  }

  private clearTimer(map: Map<string, NodeJS.Timeout>, id: string): void {
    const timer = map.get(id);
    if (timer) {
      clearTimeout(timer);
      map.delete(id);
    }
  }

  private clearSaveTimers(id: string): void {
    this.clearTimer(this.saveTimers, id);
    this.clearTimer(this.maxWaitTimers, id);
    this.clearTimer(this.retryTimers, id);
  }

  private markDirty(id: string): void {
    this.dirty.add(id);
    this.clearTimer(this.saveTimers, id);
    this.clearTimer(this.retryTimers, id);
    const debounce = setTimeout(() => {
      this.saveTimers.delete(id);
      this.persist(id);
    }, this.saveDelayMs);
    debounce.unref?.();
    this.saveTimers.set(id, debounce);
    if (!this.maxWaitTimers.has(id)) {
      const maxWait = setTimeout(() => {
        this.maxWaitTimers.delete(id);
        this.persist(id);
      }, this.maxWaitMs);
      maxWait.unref?.();
      this.maxWaitTimers.set(id, maxWait);
    }
  }

  private scheduleRetry(id: string): void {
    if (this.retryTimers.has(id)) return;
    const attempt = (this.retryAttempts.get(id) ?? 0) + 1;
    this.retryAttempts.set(id, attempt);
    const delay = Math.min(this.retryMaxMs, this.retryDelayMs * 2 ** (attempt - 1));
    const timer = setTimeout(() => {
      this.retryTimers.delete(id);
      this.persist(id);
    }, delay);
    timer.unref?.();
    this.retryTimers.set(id, timer);
  }

  private scheduleIdleClose(id: string): void {
    if (this.roomIdleMs <= 0) return;
    this.clearTimer(this.idleTimers, id);
    const timer = setTimeout(() => {
      this.idleTimers.delete(id);
      const room = this.rooms.get(id);
      if (!room || room.conns.size > 0) return;
      if (this.dirty.has(id)) this.persist(id);
      if (this.dirty.has(id)) {
        // 落盘失败：保留房间，让重试继续；成功后会在 persist 里重新安排回收。
        this.scheduleIdleClose(id);
        return;
      }
      this.closeRoom(id);
    }, this.roomIdleMs);
    timer.unref?.();
    this.idleTimers.set(id, timer);
  }

  /** 立刻把实时文档写成场景 JSON 并生成正式版本（内容不变则不开新版本）。 */
  flush(id: string): number | null {
    this.clearSaveTimers(id);
    return this.persist(id);
  }

  private persist(id: string): number | null {
    const room = this.rooms.get(id);
    if (!room || !this.dirty.has(id)) return null;
    this.clearSaveTimers(id);
    try {
      const raw = readScene(room.doc);
      if (!raw) throw new Error("room document has no scene");
      const validation = validateScene(raw);
      const yjsState = Y.encodeStateAsUpdate(room.doc);
      // yjs 状态和校验通过的场景在同一个数据库事务里落盘。
      const saved = this.store.saveSnapshot(id, yjsState, validation.ok ? validation.scene : null);
      if (!saved.found) {
        this.dirty.delete(id);
        this.onPersist?.(id, null, new Error("scene deleted"));
        return null;
      }
      this.dirty.delete(id);
      this.retryAttempts.delete(id);
      if (validation.ok) this.onPersist?.(id, saved.version);
      else this.onPersist?.(id, null, validation.issues);
      if (room.conns.size === 0) this.scheduleIdleClose(id);
      return saved.version;
    } catch (error) {
      console.error(`[rooms] persist ${id} failed, will retry`, error);
      this.scheduleRetry(id);
      this.onPersist?.(id, null, error);
      return null;
    }
  }

  flushAll(): void {
    for (const id of Array.from(this.rooms.keys())) {
      this.flush(id);
      if (this.dirty.has(id)) {
        console.error(`[rooms] ${id} still has unsaved changes after flush`);
      }
    }
  }

  closeRoom(id: string): void {
    this.clearSaveTimers(id);
    this.clearTimer(this.idleTimers, id);
    this.retryAttempts.delete(id);
    this.dirty.delete(id);
    const room = this.rooms.get(id);
    if (!room) return;
    for (const conn of room.conns) {
      conn.ws.close(4404, "scene deleted");
    }
    room.awareness.destroy();
    room.doc.destroy();
    this.rooms.delete(id);
  }

  closeAll(): void {
    this.flushAll();
    for (const id of Array.from(this.rooms.keys())) {
      this.closeRoom(id);
    }
  }
}

export type { Room };
