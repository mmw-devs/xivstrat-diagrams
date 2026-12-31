import {
  DEFAULT_ASSET_BASE_URL,
  allAssets,
  getAsset,
  getAssetByIdentifier,
  getRole,
  resolveAssetUrl,
} from "@mmw-devs/xivstrat-reference";
import { MATERIAL_ROLE_KEYS, WAYMARK_ROLE_KEYS } from "@xivstrat/diagram-core";
import { shallowReactive } from "vue";

// 素材包里的两个敌人没有显示名，选择器补充中文说明。可选键由场景格式决定。
function roleOptionLabel(key: string, name: string): string {
  if (name) return name;
  if (key === "boss") return "首领";
  if (key === "enemy-level1") return "敌人";
  return key;
}

const materialRoleOptions = allAssets
  .filter((asset) => asset.kind === "role" && MATERIAL_ROLE_KEYS.includes(asset.key))
  .map((asset) => ({ value: asset.key, label: roleOptionLabel(asset.key, asset.name) }));

const waymarkRoleOptions = allAssets
  .filter(
    (asset) =>
      asset.kind === "indicator" && (WAYMARK_ROLE_KEYS as readonly string[]).includes(asset.key),
  )
  .map((asset) => ({ value: asset.key, label: `${asset.name}（${asset.key}）` }));

export const ACTOR_ROLE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  ...materialRoleOptions,
  ...waymarkRoleOptions,
  { value: "waymark", label: "标点" },
  { value: "marker", label: "标记" },
];

export function actorRoleLabel(role: string): string {
  return ACTOR_ROLE_OPTIONS.find((item) => item.value === role)?.label ?? role;
}

const assetBaseUrl = import.meta.env?.VITE_ASSET_BASE_URL || DEFAULT_ASSET_BASE_URL;
const unavailable = shallowReactive(new Set<string>());

/**
 * 使用发布包的图标索引；缺图时让核心按原有图元渲染，恢复联网后重试。
 * indicator 记录的 icons 是同一图标的主地址与备用路径，只取第一项，避免并排画两张图。
 */
export function resolveActorIconUrls(role: string): readonly string[] | undefined {
  const record = getRole(role);
  let urls: string[] | undefined;
  if (record) {
    urls = record.icons.map((icon) => resolveAssetUrl(icon, assetBaseUrl));
  } else {
    const indicator = getAsset("indicator", role);
    const primary = indicator?.icons[0];
    if (primary) urls = [resolveAssetUrl(primary, assetBaseUrl)];
  }
  if (!urls) return undefined;
  return urls.some((url) => unavailable.has(url)) ? undefined : urls;
}

export function markAssetUnavailable(url: string): void {
  if (url) unavailable.add(url);
}

/**
 * 解析场地背景图 URL：优先查素材仓库注册表，否则按相对/绝对路径直接基于
 * assetBaseUrl 解析。缺失或加载失败时返回 undefined，交由底图 Canvas 回退默认场地。
 */
export function resolveBackgroundUrl(assetId?: string | null): string | undefined {
  const id = typeof assetId === "string" ? assetId.trim() : "";
  if (!id) return undefined;
  const record = getAssetByIdentifier(id);
  const rawPath = record?.icons[0] ?? id;
  const url = resolveAssetUrl(rawPath, assetBaseUrl);
  return unavailable.has(url) ? undefined : url;
}

export function onAssetError(event: Event): void {
  const image = event.target;
  if (image instanceof HTMLImageElement) {
    const src = image.getAttribute("src");
    if (src) unavailable.add(src);
  } else if (image instanceof SVGImageElement) {
    unavailable.add(image.href.baseVal);
  }
}

export function retryAssets(): void {
  unavailable.clear();
}
