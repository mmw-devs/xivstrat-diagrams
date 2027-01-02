import type { Scene } from "@xivstrat/diagram-core";
import { resolveActorIconUrls, resolveBackgroundUrl } from "../assets.ts";
import { hasLocalAssetPrefix } from "../platform/localAssets.ts";

export interface PreloadedExportAssets {
  /** 原始图标 URL → 内联 data: URL（供 SVG 光栅化时直接加载） */
  roleIconDataUrls: Map<string, string>;
  /** 预加载的外部场地背景图（已通过 CORS 校验，不污染 Canvas） */
  backgroundImage: ImageBitmap | HTMLImageElement | null;
  /** 加载失败而自动降级的提示信息 */
  warnings: string[];
  /** 释放 ImageBitmap 等资源 */
  dispose(): void;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("无法读取图标数据"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("无法读取图标数据"));
    reader.readAsDataURL(blob);
  });
}

async function decodeBackgroundBlob(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(blob);
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = objectUrl;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("已取消导出", "AbortError");
  }
}

/**
 * 预加载导出所需的全部角色图标（转为 data URL 内联进 SVG）与外部背景图（转为 ImageBitmap）。
 * 单张素材失败时自动降级为默认图元/底板并记录告警，不中断整体导出。
 */
export async function preloadExportAssets(
  scene: Scene,
  options: {
    signal?: AbortSignal;
    loadBackgroundBlob?: (assetId: string, signal?: AbortSignal) => Promise<Blob | null>;
  } = {},
): Promise<PreloadedExportAssets> {
  const { signal, loadBackgroundBlob } = options;
  const roleIconDataUrls = new Map<string, string>();
  const warnings: string[] = [];
  const uniqueIconUrls = new Set<string>();

  for (const obj of scene.objects) {
    if (obj.kind !== "actor") continue;
    const urls = resolveActorIconUrls(obj.role);
    if (!urls) continue;
    for (const url of urls) {
      if (!url) continue;
      if (url.startsWith("data:")) {
        roleIconDataUrls.set(url, url);
      } else {
        uniqueIconUrls.add(url);
      }
    }
  }

  let failedIconCount = 0;
  await Promise.all(
    [...uniqueIconUrls].map(async (url) => {
      throwIfAborted(signal);
      try {
        const res = await fetch(url, { mode: "cors", signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        roleIconDataUrls.set(url, await blobToDataUrl(blob));
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") throw err;
        failedIconCount += 1;
      }
    }),
  );

  if (failedIconCount > 0) {
    warnings.push(`${failedIconCount} 张角色图标未能加载，已自动回退为矢量图元。`);
  }

  let backgroundImage: ImageBitmap | HTMLImageElement | null = null;
  const rawAssetId = scene.arena.background?.assetId?.trim() ?? "";
  if (rawAssetId) {
    throwIfAborted(signal);
    if (loadBackgroundBlob) {
      try {
        const localBlob = await loadBackgroundBlob(rawAssetId, signal);
        if (localBlob) {
          backgroundImage = await decodeBackgroundBlob(localBlob);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") throw err;
        warnings.push("本地背景图读取失败，已回退为默认浅色底板。");
      }
    }
    if (!backgroundImage) {
      if (hasLocalAssetPrefix(rawAssetId)) {
        warnings.push("本地背景图在当前环境不可用，已回退为默认浅色底板。");
      } else {
        const bgUrl = resolveBackgroundUrl(rawAssetId);
        if (bgUrl) {
          try {
            const res = await fetch(bgUrl, { mode: "cors", signal });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const blob = await res.blob();
            backgroundImage = await decodeBackgroundBlob(blob);
          } catch (err) {
            if ((err as { name?: string })?.name === "AbortError") throw err;
            warnings.push("外部场地背景图未能加载（可能是网络或跨域限制），已回退为默认浅色底板。");
          }
        }
      }
    }
  }

  return {
    roleIconDataUrls,
    backgroundImage,
    warnings,
    dispose() {
      if (backgroundImage && "close" in backgroundImage && typeof backgroundImage.close === "function") {
        backgroundImage.close();
      }
      backgroundImage = null;
    },
  };
}

/** 构造供 renderFrameSvg 使用的 roleIconUrls 解析函数，只返回已成功内联的 data URL。 */
export function makeInlineRoleIconResolver(
  assets: PreloadedExportAssets,
): (role: string) => readonly string[] | undefined {
  return (role: string) => {
    const rawUrls = resolveActorIconUrls(role);
    if (!rawUrls || rawUrls.length === 0) return undefined;
    const inlined = rawUrls
      .map((url) => assets.roleIconDataUrls.get(url))
      .filter((url): url is string => typeof url === "string" && url.length > 0);
    return inlined.length === rawUrls.length ? inlined : undefined;
  };
}
