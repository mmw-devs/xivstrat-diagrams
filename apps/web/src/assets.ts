import {
  DEFAULT_ASSET_BASE_URL,
  allAssets,
  getRole,
  resolveAssetUrl,
} from "@mmw-devs/xivstrat-reference";
import { MATERIAL_ROLE_KEYS } from "@xivstrat/diagram-core";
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

export const ACTOR_ROLE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  ...materialRoleOptions,
  { value: "waymark", label: "标点" },
  { value: "marker", label: "标记" },
];

export function actorRoleLabel(role: string): string {
  return ACTOR_ROLE_OPTIONS.find((item) => item.value === role)?.label ?? role;
}

const assetBaseUrl = import.meta.env?.VITE_ASSET_BASE_URL || DEFAULT_ASSET_BASE_URL;
const unavailable = shallowReactive(new Set<string>());

/** 使用发布包的图标索引。缺图时让核心按原有图元渲染，恢复联网后重试。 */
export function resolveActorIconUrls(role: string): readonly string[] | undefined {
  const record = getRole(role);
  if (!record) return undefined;
  const urls = record.icons.map((icon) => resolveAssetUrl(icon, assetBaseUrl));
  return urls.some((url) => unavailable.has(url)) ? undefined : urls;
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
