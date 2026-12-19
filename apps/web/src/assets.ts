import {
  DEFAULT_ASSET_BASE_URL,
  allAssets,
  getRole,
  resolveAssetUrl,
} from "@mmw-devs/xivstrat-reference";
import { MATERIAL_ROLE_KEYS } from "@xivstrat/diagram-core";

function roleOptionLabel(key: string, name: string): string {
  if (key === "waymark") return "标点（waymark）";
  if (key === "marker") return "标记（marker）";
  return name && name !== key ? `${name}（${key}）` : key;
}

const materialRoleOptions = allAssets
  .filter(
    (asset) =>
      asset.kind === "role" && (MATERIAL_ROLE_KEYS as readonly string[]).includes(asset.key),
  )
  .map((asset) => ({ value: asset.key, label: roleOptionLabel(asset.key, asset.name) }));

/** 编辑器可选的 actor 角色：素材仓库 role 类别的全部内容键，加上尚未进入素材库的标点与标记。 */
export const ACTOR_ROLE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  ...materialRoleOptions,
  { value: "waymark", label: roleOptionLabel("waymark", "") },
  { value: "marker", label: roleOptionLabel("marker", "") },
];

export function actorRoleLabel(role: string): string {
  const option = ACTOR_ROLE_OPTIONS.find((item) => item.value === role);
  return option?.label ?? role;
}

const assetBaseUrl: string = import.meta.env.VITE_ASSET_BASE_URL || DEFAULT_ASSET_BASE_URL;

/** 按素材仓库注册表的 role 记录，把角色值解析成图标完整地址列表。 */
export function resolveActorIconUrls(role: string): readonly string[] | undefined {
  const record = getRole(role);
  if (!record) return undefined;
  return record.icons.map((icon) => resolveAssetUrl(icon, assetBaseUrl));
}
