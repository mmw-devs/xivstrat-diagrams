import assert from "node:assert/strict";
import test from "node:test";
import { ACTOR_ROLE_OPTIONS } from "../src/assets.ts";
import {
  ASSET_CATEGORIES_STORAGE_KEY,
  HIDDEN_ASSET_PANEL_KEYS,
  buildAssetCategories,
  filterAssetCategories,
  ghostAssetName,
  loadCollapsedCategories,
  saveCollapsedCategories,
  searchAssetItems,
  shortAssetName,
} from "../src/assetCatalog.ts";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    dump: () => map.get(ASSET_CATEGORIES_STORAGE_KEY),
  };
}

test("buildAssetCategories 覆盖全部角色与图元且无重复漏项", () => {
  const categories = buildAssetCategories(ACTOR_ROLE_OPTIONS);
  assert.deepEqual(
    categories.map((group) => [group.id, group.title, group.columns, group.defaultCollapsed]),
    [
      ["roles", "常用职能", 5, false],
      ["numbered", "小队编号", 4, true],
      ["waymarks", "场地标点", 4, false],
      ["enemies", "敌人与标记", 4, false],
      ["shapes", "基础范围", 5, false],
      ["mechanics", "机制范围", 4, false],
    ],
  );

  const allKeys = categories.flatMap((group) => group.items.map((item) => item.key));
  const uniqueKeys = new Set(allKeys);
  assert.equal(allKeys.length, uniqueKeys.size, "素材项不应重复");

  for (const option of ACTOR_ROLE_OPTIONS) {
    if (HIDDEN_ASSET_PANEL_KEYS.has(option.value)) {
      assert.equal(uniqueKeys.has(option.value), false, `素材栏应排除 ${option.value}`);
    } else {
      assert.ok(uniqueKeys.has(option.value), `缺少角色项 ${option.value}`);
    }
  }
  for (const shapeKey of ["circle", "ring", "sector", "line", "label"]) {
    assert.ok(uniqueKeys.has(shapeKey), `缺少图元项 ${shapeKey}`);
  }

  const byId = new Map(categories.map((group) => [group.id, group]));
  assert.equal(byId.get("roles")?.items.length, 9);
  assert.equal(byId.get("numbered")?.items.length, 12);
  assert.equal(byId.get("waymarks")?.items.length, 8);
  assert.equal(byId.get("enemies")?.items.length, 4);
  assert.equal(byId.get("shapes")?.items.length, 10);
  assert.equal(byId.get("mechanics")?.items.length, 12);

  assert.deepEqual(
    byId.get("waymarks")?.items.map((item) => shortAssetName(item)),
    ["A", "B", "C", "D", "1", "2", "3", "4"],
  );
  assert.equal(ghostAssetName({ key: "waymark-a", label: "场地标点 A" }), "标点 A");
  assert.equal(shortAssetName({ key: "waymark", label: "通用标点" }), "通用标点");
  assert.equal(shortAssetName({ key: "any", label: "任一角色" }), "任意");
});

test("buildAssetCategories 将未来新增的未知角色键兜底归入常用职能", () => {
  const categories = buildAssetCategories([
    ...ACTOR_ROLE_OPTIONS,
    { value: "future-role", label: "新职能" },
  ]);
  const roles = categories.find((group) => group.id === "roles");
  assert.ok(roles?.items.some((item) => item.key === "future-role"));
});

test("loadCollapsedCategories / saveCollapsedCategories 默认值、持久化与容错", () => {
  const storage = memoryStorage();
  assert.deepEqual(loadCollapsedCategories(null), {
    roles: false,
    numbered: true,
    waymarks: false,
    enemies: false,
    shapes: false,
    mechanics: false,
  });
  assert.deepEqual(loadCollapsedCategories(storage), {
    roles: false,
    numbered: true,
    waymarks: false,
    enemies: false,
    shapes: false,
    mechanics: false,
  });

  saveCollapsedCategories(
    {
      roles: true,
      numbered: false,
      waymarks: true,
      enemies: false,
      shapes: true,
      mechanics: true,
    },
    storage,
  );
  assert.deepEqual(loadCollapsedCategories(storage), {
    roles: true,
    numbered: false,
    waymarks: true,
    enemies: false,
    shapes: true,
    mechanics: true,
  });

  // 损坏 JSON 回落默认值，不抛异常
  storage.setItem(ASSET_CATEGORIES_STORAGE_KEY, "{not-json");
  assert.deepEqual(loadCollapsedCategories(storage), {
    roles: false,
    numbered: true,
    waymarks: false,
    enemies: false,
    shapes: false,
    mechanics: false,
  });
});

test("filterAssetCategories 支持名称、键名、品类标题与常用别名检索", () => {
  const categories = buildAssetCategories(ACTOR_ROLE_OPTIONS);
  assert.equal(filterAssetCategories(categories, "   ").length, 6);

  const d1Result = filterAssetCategories(categories, "d1");
  assert.ok(d1Result.some((group) => group.id === "numbered" && group.items.some((item) => item.key === "dps-1")));

  const donutResult = filterAssetCategories(categories, "月环");
  assert.equal(donutResult.length, 1);
  assert.equal(donutResult[0]?.items[0]?.key, "ring");

  const titleResult = filterAssetCategories(categories, "场地标点");
  assert.equal(titleResult.length, 1);
  assert.equal(titleResult[0]?.items.length, 8);

  assert.equal(filterAssetCategories(categories, "不存在的素材关键词").length, 0);
});

test("searchAssetItems 按精确度排序且支持标点、别名与空查询", () => {
  const categories = buildAssetCategories(ACTOR_ROLE_OPTIONS);
  assert.deepEqual(searchAssetItems(categories, ""), []);
  assert.deepEqual(searchAssetItems(categories, "   "), []);
  assert.deepEqual(searchAssetItems(categories, "不存在的素材关键词"), []);

  assert.equal(searchAssetItems(categories, "a")[0]?.key, "waymark-a");
  assert.equal(searchAssetItems(categories, "1")[0]?.key, "waymark-1");
  assert.equal(searchAssetItems(categories, "boss")[0]?.key, "boss");
  assert.equal(searchAssetItems(categories, "mt")[0]?.key, "tank");
  assert.equal(searchAssetItems(categories, "d1")[0]?.key, "dps-1");
  assert.equal(searchAssetItems(categories, "月环")[0]?.key, "ring");
  assert.equal(searchAssetItems(categories, "钢铁")[0]?.key, "circle");
  assert.equal(searchAssetItems(categories, "分摊")[0]?.key, "stack");
  assert.equal(searchAssetItems(categories, "击退")[0]?.key, "knockback");
  assert.equal(searchAssetItems(categories, "踩塔")[0]?.key, "tower");
  assert.equal(searchAssetItems(categories, "地火")[0]?.key, "exaflare");
  assert.equal(searchAssetItems(categories, "视线")[0]?.key, "eye");
  assert.equal(searchAssetItems(categories, "顺时针")[0]?.key, "rotate-cw");
  assert.equal(searchAssetItems(categories, "扇环")[0]?.key, "arc");
  assert.equal(searchAssetItems(categories, "矩形")[0]?.key, "rect");
});
