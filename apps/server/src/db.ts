import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Scene } from "@xivstrat/diagram-core";

export interface SceneRow {
  id: string;
  title: string;
  edit_hash: string;
  manage_hash: string;
  current_version: number;
  current_scene: string;
  yjs_state: Uint8Array | null;
  created_at: string;
  updated_at: string;
}

export interface SceneView {
  id: string;
  title: string;
  scene: Scene;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface VersionView {
  version: number;
  scene: Scene;
  createdAt: string;
}

export function createToken(): string {
  return randomBytes(32).toString("base64url");
}

export function createSceneId(): string {
  return randomBytes(9).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function tokenMatches(storedHash: string, token: string): boolean {
  const actual = Buffer.from(hashToken(token), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export class SceneStore {
  private readonly db: DatabaseSync;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(join(dataDir, "xivstrat.sqlite"));
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS scenes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL DEFAULT '',
        edit_hash TEXT NOT NULL,
        manage_hash TEXT NOT NULL,
        current_version INTEGER NOT NULL DEFAULT 1,
        current_scene TEXT NOT NULL,
        yjs_state BLOB,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS scene_versions (
        scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        scene_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (scene_id, version)
      );
    `);
  }

  private transaction(fn: () => void): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      fn();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  createScene(id: string, scene: Scene, editToken: string, manageToken: string, yjsState: Uint8Array): void {
    const now = new Date().toISOString();
    const sceneJson = JSON.stringify(scene);
    this.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO scenes (id, title, edit_hash, manage_hash, current_version, current_scene, yjs_state, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`,
        )
        .run(id, scene.title ?? "", hashToken(editToken), hashToken(manageToken), sceneJson, yjsState, now, now);
      this.db
        .prepare(`INSERT INTO scene_versions (scene_id, version, scene_json, created_at) VALUES (?, 1, ?, ?)`)
        .run(id, sceneJson, now);
    });
  }

  getRow(id: string): SceneRow | null {
    const row = this.db.prepare(`SELECT * FROM scenes WHERE id = ?`).get(id) as
      | (Record<string, unknown> & SceneRow)
      | undefined;
    if (!row) return null;
    return {
      ...row,
      yjs_state:
        row.yjs_state instanceof Uint8Array
          ? row.yjs_state
          : row.yjs_state
            ? new Uint8Array(row.yjs_state as ArrayBuffer)
            : null,
    };
  }

  getScene(id: string): SceneView | null {
    const row = this.getRow(id);
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      scene: JSON.parse(row.current_scene) as Scene,
      version: row.current_version,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  getVersion(id: string, version: number): VersionView | null {
    const row = this.db
      .prepare(`SELECT version, scene_json, created_at FROM scene_versions WHERE scene_id = ? AND version = ?`)
      .get(id, version) as { version: number; scene_json: string; created_at: string } | undefined;
    if (!row) return null;
    return {
      version: row.version,
      scene: JSON.parse(row.scene_json) as Scene,
      createdAt: row.created_at,
    };
  }

  listVersions(id: string): Array<{ version: number; createdAt: string }> {
    const rows = this.db
      .prepare(`SELECT version, created_at FROM scene_versions WHERE scene_id = ? ORDER BY version DESC`)
      .all(id) as Array<{ version: number; created_at: string }>;
    return rows.map((row) => ({ version: row.version, createdAt: row.created_at }));
  }

  verifyEditToken(id: string, token: string): boolean {
    const row = this.db.prepare(`SELECT edit_hash FROM scenes WHERE id = ?`).get(id) as
      | { edit_hash: string }
      | undefined;
    return row ? tokenMatches(row.edit_hash, token) : false;
  }

  verifyManageToken(id: string, token: string): boolean {
    const row = this.db.prepare(`SELECT manage_hash FROM scenes WHERE id = ?`).get(id) as
      | { manage_hash: string }
      | undefined;
    return row ? tokenMatches(row.manage_hash, token) : false;
  }

  updateLiveState(id: string, yjsState: Uint8Array): void {
    this.db
      .prepare(`UPDATE scenes SET yjs_state = ?, updated_at = ? WHERE id = ?`)
      .run(yjsState, new Date().toISOString(), id);
  }

  /**
   * 原子写入一次落盘：yjs 状态与当前场景（及其新版本）在同一个事务里更新。
   * scene 为 null 表示当前草稿未通过校验，只更新 yjs 状态，不产生新版本。
   */
  saveSnapshot(
    id: string,
    yjsState: Uint8Array,
    scene: Scene | null,
  ): { found: boolean; version: number | null } {
    let found = false;
    let version: number | null = null;
    this.transaction(() => {
      const row = this.db
        .prepare(`SELECT id, title, current_version, current_scene FROM scenes WHERE id = ?`)
        .get(id) as { id: string; title: string; current_version: number; current_scene: string } | undefined;
      if (!row) return;
      found = true;
      const now = new Date().toISOString();
      this.db.prepare(`UPDATE scenes SET yjs_state = ?, updated_at = ? WHERE id = ?`).run(yjsState, now, id);
      if (!scene) return;
      const sceneJson = JSON.stringify(scene);
      const title = scene.title ?? "";
      if (sceneJson === row.current_scene && title === row.title) return;
      version = row.current_version + 1;
      this.db
        .prepare(`INSERT INTO scene_versions (scene_id, version, scene_json, created_at) VALUES (?, ?, ?, ?)`)
        .run(id, version, sceneJson, now);
      this.db
        .prepare(`UPDATE scenes SET title = ?, current_version = ?, current_scene = ? WHERE id = ?`)
        .run(title, version, sceneJson, id);
    });
    return { found, version };
  }

  /**
   * 只有内容变化时才产生新版本；返回新版本号，没有变化时返回 null。
   * 正式版本一旦写入就不再修改。
   */
  saveOfficialVersion(id: string, scene: Scene): number | null {
    const row = this.getRow(id);
    if (!row) return null;
    const sceneJson = JSON.stringify(scene);
    if (sceneJson === row.current_scene && (scene.title ?? "") === row.title) return null;
    const nextVersion = row.current_version + 1;
    const now = new Date().toISOString();
    this.transaction(() => {
      this.db
        .prepare(`INSERT INTO scene_versions (scene_id, version, scene_json, created_at) VALUES (?, ?, ?, ?)`)
        .run(id, nextVersion, sceneJson, now);
      this.db
        .prepare(
          `UPDATE scenes SET title = ?, current_version = ?, current_scene = ?, updated_at = ? WHERE id = ?`,
        )
        .run(scene.title ?? "", nextVersion, sceneJson, now, id);
    });
    return nextVersion;
  }

  rotateEditToken(id: string, editToken: string): boolean {
    const result = this.db
      .prepare(`UPDATE scenes SET edit_hash = ?, updated_at = ? WHERE id = ?`)
      .run(hashToken(editToken), new Date().toISOString(), id);
    return Number(result.changes) > 0;
  }

  deleteScene(id: string): boolean {
    const result = this.db.prepare(`DELETE FROM scenes WHERE id = ?`).run(id);
    return Number(result.changes) > 0;
  }

  close(): void {
    this.db.close();
  }
}
