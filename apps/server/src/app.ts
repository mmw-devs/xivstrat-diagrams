import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import * as Y from "yjs";
import { createSceneDoc } from "@xivstrat/diagram-editor";
import { validateScene, type Scene } from "@xivstrat/diagram-core";
import { createSceneId, createToken, SceneStore } from "./db.ts";
import { RoomManager, SceneNotFoundError } from "./rooms.ts";

const BODY_LIMIT = 1_000_000;
const DEFAULT_WEB_ROOT = fileURLToPath(new URL("../../web/dist/", import.meta.url));
const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
  });
  response.end(payload);
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > BODY_LIMIT) throw new HttpError(413, "body_too_large", "请求体超过 1 MB");
    chunks.push(buffer);
  }
  if (total === 0) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "invalid_json", "请求体不是合法的 JSON");
  }
}

function bearerToken(request: IncomingMessage): string | null {
  const header = request.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  return token.length > 0 ? token : null;
}

function rejectUpgrade(socket: import("node:stream").Duplex, status: number, reason: string): void {
  socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}

export interface AppOptions {
  dataDir: string;
  webRoot?: string;
  saveDelayMs?: number;
}

export interface App {
  server: Server;
  store: SceneStore;
  rooms: RoomManager;
  listen(port?: number, host?: string): Promise<number>;
  close(): Promise<void>;
}

export function createApp(options: AppOptions): App {
  const webRoot = resolve(options.webRoot ?? DEFAULT_WEB_ROOT);
  const store = new SceneStore(options.dataDir);
  const rooms = new RoomManager(store, { saveDelayMs: options.saveDelayMs });
  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    try {
      await route(request, response);
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(response, error.status, {
          error: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { issues: error.details }),
        });
      } else if (error instanceof SceneNotFoundError) {
        sendJson(response, 404, { error: "scene_not_found", message: error.message });
      } else {
        console.error("[server] request failed", error);
        if (!response.headersSent) {
          sendJson(response, 500, { error: "internal_error", message: "服务器内部错误" });
        } else {
          response.destroy();
        }
      }
    }
  };

  const server = createServer((request, response) => {
    void handle(request, response);
  });

  async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", "http://localhost");
    const method = request.method ?? "GET";
    const pathname = decodeURIComponent(url.pathname);

    if (method === "POST" && pathname === "/api/scenes") {
      const body = (await readJson(request)) as { scene?: unknown } | undefined;
      if (!body || typeof body !== "object" || !("scene" in body)) {
        throw new HttpError(400, "missing_scene", "请求体需要包含 scene 字段");
      }
      const validation = validateScene(body.scene);
      if (!validation.ok) {
        throw new HttpError(400, "invalid_scene", "场景校验未通过", validation.issues);
      }
      const scene = validation.scene;
      let id = createSceneId();
      while (store.getRow(id)) id = createSceneId();
      const editToken = createToken();
      const manageToken = createToken();
      const doc = createSceneDoc(scene);
      const state = Y.encodeStateAsUpdate(doc);
      doc.destroy();
      store.createScene(id, scene, editToken, manageToken, state);
      sendJson(response, 201, {
        id,
        editToken,
        manageToken,
        scene,
        version: 1,
        viewUrl: `/s/${id}`,
        editUrl: `/e/${id}#${editToken}`,
      });
      return;
    }

    const sceneMatch = /^\/api\/scenes\/([A-Za-z0-9_-]+)$/.exec(pathname);
    if (sceneMatch) {
      const id = sceneMatch[1]!;
      if (method === "GET") {
        const scene = store.getScene(id);
        if (!scene) throw new HttpError(404, "scene_not_found", "场景不存在");
        sendJson(response, 200, scene);
        return;
      }
      if (method === "DELETE") {
        const token = bearerToken(request);
        if (!token) throw new HttpError(401, "unauthorized", "需要管理链接里的令牌");
        if (!store.verifyManageToken(id, token)) {
          throw new HttpError(403, "forbidden", "管理令牌无效");
        }
        if (!store.deleteScene(id)) throw new HttpError(404, "scene_not_found", "场景不存在");
        rooms.closeRoom(id);
        sendJson(response, 200, { ok: true });
        return;
      }
      throw new HttpError(405, "method_not_allowed", "不支持的请求方法");
    }

    const verifyMatch = /^\/api\/scenes\/([A-Za-z0-9_-]+)\/edit-token\/verify$/.exec(pathname);
    if (verifyMatch && method === "POST") {
      const id = verifyMatch[1]!;
      if (!store.getRow(id)) throw new HttpError(404, "scene_not_found", "场景不存在");
      const body = (await readJson(request)) as { token?: unknown } | undefined;
      const token = body && typeof body === "object" && typeof body.token === "string" ? body.token : "";
      const valid = token.length > 0 && store.verifyEditToken(id, token);
      sendJson(response, 200, { valid });
      return;
    }

    const rotateMatch = /^\/api\/scenes\/([A-Za-z0-9_-]+)\/edit-token\/rotate$/.exec(pathname);
    if (rotateMatch && method === "POST") {
      const id = rotateMatch[1]!;
      const token = bearerToken(request);
      if (!token) throw new HttpError(401, "unauthorized", "需要管理链接里的令牌");
      if (!store.verifyManageToken(id, token)) {
        throw new HttpError(403, "forbidden", "管理令牌无效");
      }
      if (!store.getRow(id)) throw new HttpError(404, "scene_not_found", "场景不存在");
      const editToken = createToken();
      store.rotateEditToken(id, editToken);
      rooms.disconnectEditors(id);
      sendJson(response, 200, { editToken });
      return;
    }

    const versionsMatch = /^\/api\/scenes\/([A-Za-z0-9_-]+)\/versions(?:\/(\d+))?$/.exec(pathname);
    if (versionsMatch && method === "GET") {
      const id = versionsMatch[1]!;
      if (!store.getRow(id)) throw new HttpError(404, "scene_not_found", "场景不存在");
      const versionText = versionsMatch[2];
      if (versionText === undefined) {
        sendJson(response, 200, { versions: store.listVersions(id) });
        return;
      }
      const version = Number(versionText);
      const found = store.getVersion(id, version);
      if (!found) throw new HttpError(404, "version_not_found", "版本不存在");
      sendJson(response, 200, found);
      return;
    }

    if (pathname.startsWith("/api/")) {
      throw new HttpError(404, "not_found", "接口不存在");
    }

    if (method !== "GET" && method !== "HEAD") {
      throw new HttpError(405, "method_not_allowed", "不支持的请求方法");
    }
    await serveStatic(pathname, method === "HEAD", response);
  }

  async function serveStatic(pathname: string, headOnly: boolean, response: ServerResponse): Promise<void> {
    const relative = normalize(pathname).replace(/^([/\\])+/, "");
    if (relative.startsWith("..") || relative.includes(`..${sep}`)) {
      throw new HttpError(404, "not_found", "文件不存在");
    }
    const candidate = resolve(webRoot, relative);
    if (candidate !== webRoot && !candidate.startsWith(webRoot + sep)) {
      throw new HttpError(404, "not_found", "文件不存在");
    }
    let file = candidate;
    let fileStat = await stat(file).catch(() => null);
    if (!fileStat || !fileStat.isFile()) {
      if (extname(relative) !== "") {
        throw new HttpError(404, "not_found", "文件不存在");
      }
      file = join(webRoot, "index.html");
      fileStat = await stat(file).catch(() => null);
      if (!fileStat || !fileStat.isFile()) {
        sendJson(response, 404, {
          error: "web_not_built",
          message: "前端尚未构建，请先运行 npm run build",
        });
        return;
      }
    }
    const content = await readFile(file);
    response.writeHead(200, {
      "content-type": MIME_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
      "content-length": content.length,
      "cache-control": file.endsWith("index.html") ? "no-cache" : "public, max-age=3600",
    });
    response.end(headOnly ? undefined : content);
  }

  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const match = /^\/ws\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (!match) {
      rejectUpgrade(socket, 404, "Not Found");
      return;
    }
    const id = match[1]!;
    if (!store.getRow(id)) {
      rejectUpgrade(socket, 404, "Not Found");
      return;
    }
    const edit = url.searchParams.get("edit");
    let canEdit = false;
    if (edit !== null) {
      if (store.verifyEditToken(id, edit) || store.verifyManageToken(id, edit)) {
        canEdit = true;
      } else {
        rejectUpgrade(socket, 403, "Forbidden");
        return;
      }
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      rooms.handleConnection(ws, id, canEdit);
    });
  });

  return {
    server,
    store,
    rooms,
    listen(port = 0, host = "127.0.0.1"): Promise<number> {
      return new Promise((resolvePort, reject) => {
        const onError = (error: Error) => reject(error);
        server.once("error", onError);
        server.listen(port, host, () => {
          server.off("error", onError);
          const address = server.address();
          if (address && typeof address === "object") resolvePort(address.port);
          else reject(new Error("服务器未能取得监听端口"));
        });
      });
    },
    close(): Promise<void> {
      return new Promise((resolveClose) => {
        rooms.closeAll();
        for (const client of wss.clients) client.terminate();
        wss.close();
        server.close(() => {
          store.close();
          resolveClose();
        });
        server.closeAllConnections?.();
      });
    },
  };
}
