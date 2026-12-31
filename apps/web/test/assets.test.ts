import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_ASSET_BASE_URL, getAsset, getRole, resolveAssetUrl } from "@mmw-devs/xivstrat-reference";
import { MATERIAL_ROLE_KEYS, WAYMARK_ROLE_KEYS, renderSceneSvg } from "@xivstrat/diagram-core";
import {
  ACTOR_ROLE_OPTIONS,
  markAssetUnavailable,
  resolveActorIconUrls,
  resolveBackgroundUrl,
  retryAssets,
} from "../src/assets.ts";
import { createStarterScene } from "../src/starter.ts";

test("前端角色选择与画布均使用素材包的单职能图标索引与场地标点主图标", () => {
  const keys = ACTOR_ROLE_OPTIONS.map(({ value }) => value);
  assert.deepEqual(keys, [...MATERIAL_ROLE_KEYS, ...WAYMARK_ROLE_KEYS, "waymark", "marker"]);
  for (const key of MATERIAL_ROLE_KEYS) {
    const role = getRole(key);
    assert.ok(role);
    assert.deepEqual(resolveActorIconUrls(key), [resolveAssetUrl(role.icon, DEFAULT_ASSET_BASE_URL)]);
  }
  for (const key of WAYMARK_ROLE_KEYS) {
    const indicator = getAsset("indicator", key);
    assert.ok(indicator?.icons[0]);
    assert.deepEqual(resolveActorIconUrls(key), [resolveAssetUrl(indicator.icons[0], DEFAULT_ASSET_BASE_URL)]);
  }
  const scene = createStarterScene();
  const svg = renderSceneSvg(scene, 0, { roleIconUrls: resolveActorIconUrls });
  for (const object of scene.objects) {
    if (object.kind !== "actor") continue;
    const role = getRole(object.role);
    assert.ok(role);
    assert.ok(svg.includes(resolveAssetUrl(role.icon, DEFAULT_ASSET_BASE_URL)));
  }
  assert.equal(resolveActorIconUrls("waymark"), undefined);
  assert.equal(resolveActorIconUrls("marker"), undefined);
});

test("背景图 URL 走素材仓库解析，加载失败标记后返回 undefined，联网恢复后重试", () => {
  assert.equal(resolveBackgroundUrl(undefined), undefined);
  assert.equal(resolveBackgroundUrl("   "), undefined);

  const relUrl = resolveBackgroundUrl("arenas/m5s-p2.webp");
  assert.equal(relUrl, resolveAssetUrl("arenas/m5s-p2.webp", DEFAULT_ASSET_BASE_URL));

  const absUrl = "https://example.test/arena/highres.png";
  assert.equal(resolveBackgroundUrl(absUrl), absUrl);

  markAssetUnavailable(absUrl);
  assert.equal(resolveBackgroundUrl(absUrl), undefined);

  retryAssets();
  assert.equal(resolveBackgroundUrl(absUrl), absUrl);
});
