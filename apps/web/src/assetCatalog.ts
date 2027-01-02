export type AssetGlyph = "text" | "waymark" | "marker";

export type AssetCategoryId = "roles" | "numbered" | "waymarks" | "enemies" | "shapes" | "mechanics";

export interface AssetItem {
  key: string;
  label: string;
  glyph?: AssetGlyph;
  shapePreset?: boolean;
}

export interface AssetCategory {
  id: AssetCategoryId;
  title: string;
  columns: number;
  defaultCollapsed: boolean;
  items: AssetItem[];
}

export interface RoleOption {
  value: string;
  label: string;
}

export type AssetCategoryCollapseState = Record<AssetCategoryId, boolean>;

export const ASSET_CATEGORIES_STORAGE_KEY = "xivstrat:asset-categories:v1";

/** 素材栏隐藏的角色键（保留在 schema 与 ACTOR_ROLE_OPTIONS 中以兼容旧场景读取）。 */
export const HIDDEN_ASSET_PANEL_KEYS: ReadonlySet<string> = new Set([
  "pure-healer",
  "barrier-healer",
]);

const ASSET_SEARCH_ALIASES: Readonly<Record<string, readonly string[]>> = {
  tank: ["t", "mt", "st", "坦克", "坦"],
  "tank-1": ["t1", "mt", "坦克1"],
  "tank-2": ["t2", "st", "坦克2"],
  healer: ["h", "奶", "治疗", "奶妈"],
  "healer-1": ["h1", "奶1"],
  "healer-2": ["h2", "奶2"],
  dps: ["d", "输出"],
  "dps-1": ["d1"],
  "dps-2": ["d2"],
  "dps-3": ["d3"],
  "dps-4": ["d4"],
  melee: ["近战", "d1", "d2"],
  "melee-1": ["近战1", "d1"],
  "melee-2": ["近战2", "d2"],
  ranged: ["远敏", "d3", "物理远程"],
  "ranged-1": ["远程1"],
  "ranged-2": ["远程2"],
  magic: ["法系", "d4", "魔法"],
  "ranged-magic": ["远程", "法系", "远敏"],
  all: ["全员", "所有人", "全体"],
  any: ["任意", "任一", "通用"],
  boss: ["首领", "boss", "王"],
  "enemy-level1": ["敌人", "小怪", "mob", "enemy"],
  waymark: ["通用标点", "标点", "菱形"],
  "waymark-a": ["a", "标点a"],
  "waymark-b": ["b", "标点b"],
  "waymark-c": ["c", "标点c"],
  "waymark-d": ["d", "标点d"],
  "waymark-1": ["1", "标点1"],
  "waymark-2": ["2", "标点2"],
  "waymark-3": ["3", "标点3"],
  "waymark-4": ["4", "标点4"],
  marker: ["标记", "点", "圆点"],
  circle: ["圆", "圆形", "aoe", "钢铁"],
  ring: ["环", "环形", "月环", "donut"],
  sector: ["扇", "扇形", "cone"],
  arc: ["扇环", "圆弧", "弧形", "arc"],
  rect: ["矩", "矩形", "方形", "半场", "rect", "square"],
  line: ["线", "直线", "箭头", "射线", "arrow", "line"],
  triangle: ["三角", "三角形", "triangle"],
  "right-triangle": ["直角", "直角三角", "right triangle"],
  polygon: ["多边", "多边形", "六边形", "八边形", "polygon", "hexagon", "octagon"],
  label: ["文", "文字", "文本", "说明", "text"],
  stack: ["分摊", "集合", "stack"],
  "line-stack": ["直线分摊", "线分摊", "line stack"],
  knockback: ["击退", "圆形击退", "kb", "knockback"],
  "line-knockback": ["直线击退", "线击退", "推进", "line knockback"],
  "line-knock-away": ["双侧击退", "左右击退", "中分击退", "knock away"],
  proximity: ["衰减", "距离衰减", "核爆", "falloff", "proximity"],
  tower: ["塔", "踩塔", "陨石", "tower", "meteor"],
  eye: ["视线", "石化", "背对", "眼神", "eye", "gaze", "look away"],
  exaflare: ["地火", "移动aoe", "exaflare"],
  starburst: ["星芒", "辐射", "米字", "starburst"],
  "rotate-cw": ["顺时针", "右旋", "旋转", "cw", "clockwise"],
  "rotate-ccw": ["逆时针", "左旋", "旋转", "ccw", "counter-clockwise"],
};

const ROLE_KEYS = [
  "tank",
  "healer",
  "pure-healer",
  "barrier-healer",
  "dps",
  "melee",
  "ranged",
  "magic",
  "ranged-magic",
  "all",
  "any",
] as const;

const NUMBERED_KEYS = [
  "tank-1",
  "tank-2",
  "healer-1",
  "healer-2",
  "dps-1",
  "dps-2",
  "dps-3",
  "dps-4",
  "melee-1",
  "melee-2",
  "ranged-1",
  "ranged-2",
] as const;

const WAYMARK_KEYS = [
  "waymark-a",
  "waymark-b",
  "waymark-c",
  "waymark-d",
  "waymark-1",
  "waymark-2",
  "waymark-3",
  "waymark-4",
] as const;

const ENEMY_ROLE_KEYS = ["boss", "enemy-level1"] as const;

const STATIC_SHAPE_ITEMS: readonly AssetItem[] = [
  { key: "circle", label: "圆形", shapePreset: true },
  { key: "ring", label: "环形", shapePreset: true },
  { key: "sector", label: "扇形", shapePreset: true },
  { key: "arc", label: "扇环", shapePreset: true },
  { key: "rect", label: "矩形", shapePreset: true },
  { key: "line", label: "直线", shapePreset: true },
  { key: "triangle", label: "三角", shapePreset: true },
  { key: "right-triangle", label: "直角三角", shapePreset: true },
  { key: "polygon", label: "多边形", shapePreset: true },
  { key: "label", label: "文字", glyph: "text" },
];

const STATIC_MECHANIC_ITEMS: readonly AssetItem[] = [
  { key: "stack", label: "分摊", shapePreset: true },
  { key: "line-stack", label: "直线分摊", shapePreset: true },
  { key: "knockback", label: "击退", shapePreset: true },
  { key: "line-knockback", label: "直线击退", shapePreset: true },
  { key: "line-knock-away", label: "双侧击退", shapePreset: true },
  { key: "proximity", label: "距离衰减", shapePreset: true },
  { key: "tower", label: "踩塔", shapePreset: true },
  { key: "eye", label: "视线", shapePreset: true },
  { key: "exaflare", label: "地火", shapePreset: true },
  { key: "starburst", label: "星芒", shapePreset: true },
  { key: "rotate-cw", label: "顺时针", shapePreset: true },
  { key: "rotate-ccw", label: "逆时针", shapePreset: true },
];

const STATIC_ENEMY_MARKER_ITEMS: readonly AssetItem[] = [
  { key: "waymark", label: "通用标点", glyph: "waymark" },
  { key: "marker", label: "标记", glyph: "marker" },
];

export const DEFAULT_COLLAPSED_CATEGORIES: Readonly<AssetCategoryCollapseState> = {
  roles: false,
  numbered: true,
  waymarks: false,
  enemies: false,
  shapes: false,
  mechanics: false,
};

function orderByKeys(items: AssetItem[], keys: readonly string[]): AssetItem[] {
  const rank = new Map<string, number>(keys.map((key, index) => [key, index]));
  return [...items].sort((a, b) => {
    const ra = rank.get(a.key) ?? 999;
    const rb = rank.get(b.key) ?? 999;
    return ra - rb || a.key.localeCompare(b.key);
  });
}

export function buildAssetCategories(roleOptions: ReadonlyArray<RoleOption>): AssetCategory[] {
  const roleSet = new Set<string>(ROLE_KEYS);
  const numberedSet = new Set<string>(NUMBERED_KEYS);
  const waymarkSet = new Set<string>(WAYMARK_KEYS);
  const enemySet = new Set<string>(ENEMY_ROLE_KEYS);

  const roles: AssetItem[] = [];
  const numbered: AssetItem[] = [];
  const waymarks: AssetItem[] = [];
  const enemies: AssetItem[] = [];

  for (const option of roleOptions) {
    if (option.value === "waymark" || option.value === "marker") continue;
    if (HIDDEN_ASSET_PANEL_KEYS.has(option.value)) continue;
    const item: AssetItem = { key: option.value, label: option.label };
    if (numberedSet.has(option.value)) {
      numbered.push(item);
    } else if (waymarkSet.has(option.value)) {
      waymarks.push(item);
    } else if (enemySet.has(option.value)) {
      enemies.push(item);
    } else if (roleSet.has(option.value)) {
      roles.push(item);
    } else {
      // 兜底收录未来素材仓库新增的未知角色键，避免漏项。
      roles.push(item);
    }
  }

  return [
    {
      id: "roles",
      title: "常用职能",
      columns: 5,
      defaultCollapsed: DEFAULT_COLLAPSED_CATEGORIES.roles,
      items: orderByKeys(roles, ROLE_KEYS),
    },
    {
      id: "numbered",
      title: "小队编号",
      columns: 4,
      defaultCollapsed: DEFAULT_COLLAPSED_CATEGORIES.numbered,
      items: orderByKeys(numbered, NUMBERED_KEYS),
    },
    {
      id: "waymarks",
      title: "场地标点",
      columns: 4,
      defaultCollapsed: DEFAULT_COLLAPSED_CATEGORIES.waymarks,
      items: orderByKeys(waymarks, WAYMARK_KEYS),
    },
    {
      id: "enemies",
      title: "敌人与标记",
      columns: 4,
      defaultCollapsed: DEFAULT_COLLAPSED_CATEGORIES.enemies,
      items: [...orderByKeys(enemies, ENEMY_ROLE_KEYS), ...STATIC_ENEMY_MARKER_ITEMS],
    },
    {
      id: "shapes",
      title: "基础范围",
      columns: 5,
      defaultCollapsed: DEFAULT_COLLAPSED_CATEGORIES.shapes,
      items: [...STATIC_SHAPE_ITEMS],
    },
    {
      id: "mechanics",
      title: "机制范围",
      columns: 4,
      defaultCollapsed: DEFAULT_COLLAPSED_CATEGORIES.mechanics,
      items: [...STATIC_MECHANIC_ITEMS],
    },
  ];
}

export function shortAssetName(item: AssetItem): string {
  if (item.key === "any") return "任意";
  if (item.key === "waymark") return "通用标点";
  if (item.key.startsWith("waymark-")) return item.key.slice("waymark-".length).toUpperCase();
  return item.label;
}

export function ghostAssetName(item: AssetItem): string {
  if (item.key === "any") return "任意";
  if (item.key === "waymark") return "通用标点";
  if (item.key.startsWith("waymark-")) return `标点 ${item.key.slice("waymark-".length).toUpperCase()}`;
  return item.label;
}

export interface AssetSearchMatch {
  key: string;
  label: string;
  category: string;
  glyph?: AssetGlyph;
  shapePreset?: boolean;
}

/** 按匹配精确度排序返回扁平素材检索结果（用于右键菜单快速回车添加）。 */
export function searchAssetItems(categories: AssetCategory[], query: string): AssetSearchMatch[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];

  const scored: Array<{ score: number; order: number; match: AssetSearchMatch }> = [];
  let order = 0;

  for (const group of categories) {
    const titleHit = group.title.toLowerCase().includes(normalized);
    for (const item of group.items) {
      const shortLower = shortAssetName(item).toLowerCase();
      const labelLower = item.label.toLowerCase();
      const ghostLower = ghostAssetName(item).toLowerCase();
      const keyLower = item.key.toLowerCase();
      const aliases = (ASSET_SEARCH_ALIASES[item.key] ?? []).map((alias) => alias.toLowerCase());
      const names = [shortLower, labelLower, ghostLower, keyLower];

      let score = 0;
      if (names.some((name) => name === normalized)) {
        score = 100;
      } else if (aliases.some((alias) => alias === normalized)) {
        score = 85;
      } else if (names.some((name) => name.startsWith(normalized)) || aliases.some((alias) => alias.startsWith(normalized))) {
        score = 60;
      } else if (names.some((name) => name.includes(normalized)) || aliases.some((alias) => alias.includes(normalized))) {
        score = 30;
      } else if (titleHit) {
        score = 10;
      }

      if (score > 0) {
        scored.push({
          score,
          order,
          match: {
            key: item.key,
            label: ghostAssetName(item),
            category: group.title,
            ...(item.glyph ? { glyph: item.glyph } : {}),
            ...(item.shapePreset ? { shapePreset: true } : {}),
          },
        });
      }
      order += 1;
    }
  }

  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.map((entry) => entry.match);
}

/** 按中文名、简称、键名、品类标题或常用别名（大小写不敏感）过滤素材品类。 */
export function filterAssetCategories(categories: AssetCategory[], query: string): AssetCategory[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return categories;
  const result: AssetCategory[] = [];
  for (const group of categories) {
    if (group.title.toLowerCase().includes(normalized)) {
      result.push(group);
      continue;
    }
    const items = group.items.filter((item) => {
      const haystacks = [
        item.key,
        item.label,
        shortAssetName(item),
        ghostAssetName(item),
        ...(ASSET_SEARCH_ALIASES[item.key] ?? []),
      ];
      return haystacks.some((text) => text.toLowerCase().includes(normalized));
    });
    if (items.length > 0) result.push({ ...group, items });
  }
  return result;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof globalThis.localStorage !== "undefined" ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

export function loadCollapsedCategories(storage: StorageLike | null = getDefaultStorage()): AssetCategoryCollapseState {
  const base: AssetCategoryCollapseState = { ...DEFAULT_COLLAPSED_CATEGORIES };
  if (!storage) return base;
  try {
    const raw = storage.getItem(ASSET_CATEGORIES_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return base;
    const record = parsed as Record<string, unknown>;
    for (const id of Object.keys(base) as AssetCategoryId[]) {
      if (typeof record[id] === "boolean") base[id] = record[id];
    }
  } catch {
    return base;
  }
  return base;
}

export function saveCollapsedCategories(
  state: AssetCategoryCollapseState,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(ASSET_CATEGORIES_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 忽略配额或隐私模式写入失败。
  }
}
