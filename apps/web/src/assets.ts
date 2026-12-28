import {
  DEFAULT_ASSET_BASE_URL,
  allAssets,
  getAsset,
  getRole,
  resolveAssetUrl,
} from "@mmw-devs/xivstrat-reference";
import { MATERIAL_ROLE_KEYS, WAYMARK_ROLE_KEYS } from "@xivstrat/diagram-core";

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

const waymarkRoleOptions = allAssets
  .filter(
    (asset) =>
      asset.kind === "indicator" && (WAYMARK_ROLE_KEYS as readonly string[]).includes(asset.key),
  )
  .map((asset) => ({ value: asset.key, label: `${asset.name}（${asset.key}）` }));

/** 编辑器可选的 actor 角色：素材仓库 role 类别的全部内容键，加上尚未进入素材库的标点与标记。 */
export const ACTOR_ROLE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  ...materialRoleOptions,
  ...waymarkRoleOptions,
  { value: "waymark", label: roleOptionLabel("waymark", "") },
  { value: "marker", label: roleOptionLabel("marker", "") },
];

export function actorRoleLabel(role: string): string {
  const option = ACTOR_ROLE_OPTIONS.find((item) => item.value === role);
  return option?.label ?? role;
}

const assetBaseUrl: string = import.meta.env.VITE_ASSET_BASE_URL || DEFAULT_ASSET_BASE_URL;

/**
 * 按素材仓库注册表解析角色图标完整地址。
 * role 记录的 icons 是并排显示的多个图标（双职能）；indicator 记录的 icons 是同一图标的
 * 主地址与备用路径，只取第一项，避免把备用路径当成第二张图并排画出来。
 */
export function resolveActorIconUrls(role: string): readonly string[] | undefined {
  const record = getRole(role);
  if (record) return record.icons.map((icon) => resolveAssetUrl(icon, assetBaseUrl));
  const indicator = getAsset("indicator", role);
  const primary = indicator?.icons[0];
  return primary ? [resolveAssetUrl(primary, assetBaseUrl)] : undefined;
}
