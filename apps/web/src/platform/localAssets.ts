export const LOCAL_ASSET_PREFIX = "local:";
export const MAX_LOCAL_IMAGE_BYTES = 10 * 1024 * 1024;
export type LocalImageExt = "png" | "webp" | "jpg";

const LOCAL_ASSET_ID_RE = /^local:[a-f0-9]{16}\.(png|webp|jpg)$/;

export function hasLocalAssetPrefix(assetId?: string | null): boolean {
  return typeof assetId === "string" && assetId.trim().startsWith(LOCAL_ASSET_PREFIX);
}

/** 校验本地素材 ID：严格限定 16 位小写十六进制哈希与白名单后缀，防止路径穿越并满足 Schema 120 字符限制。 */
export function isLocalAssetId(assetId?: string | null): boolean {
  return typeof assetId === "string" && LOCAL_ASSET_ID_RE.test(assetId.trim());
}

export function normalizeImageExt(nameOrMime: string): LocalImageExt | null {
  const value = nameOrMime.trim().toLowerCase();
  if (value === "image/png" || value.endsWith(".png")) return "png";
  if (value === "image/webp" || value.endsWith(".webp")) return "webp";
  if (
    value === "image/jpeg" ||
    value === "image/jpg" ||
    value.endsWith(".jpg") ||
    value.endsWith(".jpeg")
  ) {
    return "jpg";
  }
  return null;
}

export function mimeFromImageExt(ext: LocalImageExt): string {
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  return "image/jpeg";
}

function toHex16(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (let i = 0; i < Math.min(8, bytes.length); i += 1) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

export async function buildLocalAssetId(bytes: Uint8Array, ext: LocalImageExt): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
  return `${LOCAL_ASSET_PREFIX}${toHex16(digest)}.${ext}`;
}

export interface MemoryLocalAssetStore {
  importBytes(bytes: Uint8Array, ext: LocalImageExt): Promise<string>;
  importBlob(blob: Blob, nameOrMime?: string): Promise<string>;
  getBlob(assetId: string): Blob | null;
  getObjectUrl(assetId: string): string | null;
  has(assetId: string): boolean;
  dispose(): void;
}

export function createMemoryLocalAssetStore(): MemoryLocalAssetStore {
  const blobs = new Map<string, Blob>();
  const urls = new Map<string, string>();

  async function importBytes(bytes: Uint8Array, ext: LocalImageExt): Promise<string> {
    if (ext !== "png" && ext !== "webp" && ext !== "jpg") {
      throw new Error("仅支持 PNG、WebP 或 JPEG 图片格式");
    }
    if (bytes.byteLength <= 0) {
      throw new Error("图片文件为空");
    }
    if (bytes.byteLength > MAX_LOCAL_IMAGE_BYTES) {
      throw new Error("本地背景图不能超过 10 MB");
    }
    const id = await buildLocalAssetId(bytes, ext);
    if (!blobs.has(id)) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      blobs.set(id, new Blob([copy], { type: mimeFromImageExt(ext) }));
    }
    return id;
  }

  async function importBlob(blob: Blob, nameOrMime?: string): Promise<string> {
    const ext =
      (nameOrMime ? normalizeImageExt(nameOrMime) : null) ??
      (blob.type ? normalizeImageExt(blob.type) : null);
    if (!ext) {
      throw new Error("仅支持 PNG、WebP 或 JPEG 图片格式");
    }
    if (blob.size <= 0) {
      throw new Error("图片文件为空");
    }
    if (blob.size > MAX_LOCAL_IMAGE_BYTES) {
      throw new Error("本地背景图不能超过 10 MB");
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return importBytes(bytes, ext);
  }

  function getBlob(assetId: string): Blob | null {
    const key = assetId.trim();
    if (!isLocalAssetId(key)) return null;
    return blobs.get(key) ?? null;
  }

  function getObjectUrl(assetId: string): string | null {
    const key = assetId.trim();
    if (!isLocalAssetId(key)) return null;
    const cached = urls.get(key);
    if (cached) return cached;
    const blob = blobs.get(key);
    if (!blob || typeof URL?.createObjectURL !== "function") return null;
    const url = URL.createObjectURL(blob);
    urls.set(key, url);
    return url;
  }

  function has(assetId: string): boolean {
    const key = assetId.trim();
    return isLocalAssetId(key) && blobs.has(key);
  }

  function dispose(): void {
    if (typeof URL?.revokeObjectURL === "function") {
      for (const url of urls.values()) {
        URL.revokeObjectURL(url);
      }
    }
    urls.clear();
    blobs.clear();
  }

  return { importBytes, importBlob, getBlob, getObjectUrl, has, dispose };
}
