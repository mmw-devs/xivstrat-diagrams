import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  SCENE_VERSION,
  effectiveLayer,
  parseScene,
  renderObjectLocalSvg,
  renderSceneSvg,
  validateScene,
  type Scene,
} from "../src/index.ts";
import { baseScene } from "./fixtures.ts";

function swapScene(): Scene {
  const raw: unknown = JSON.parse(
    readFileSync(new URL("../../../examples/swap.scene.json", import.meta.url), "utf8"),
  );
  const result = validateScene(raw);
  if (!result.ok) assert.fail(result.issues.map((issue) => issue.message).join("\n"));
  return result.scene;
}

test("渲染：隐藏对象不出现，出现后带 data-id 可被定位", () => {
  const scene = parseScene(baseScene());
  const atZero = renderSceneSvg(scene, 0);
  assert.match(atZero, /^<svg /);
  assert.match(atZero, /viewBox="0 0 200 200"/);
  assert.match(atZero, /data-id="a"/);
  assert.match(atZero, /data-id="b"/);
  assert.doesNotMatch(atZero, /data-id="z"/);

  const afterShow = renderSceneSvg(scene, 1000);
  assert.match(afterShow, /data-id="z"/);
  assert.match(afterShow, /<circle cx="100" cy="100" r="30"/);
});

test("渲染：线性过渡中角色坐标随采样时刻变化", () => {
  const scene = parseScene(baseScene());
  const midway = renderSceneSvg(scene, 1500);
  assert.match(midway, /data-id="a"><circle cx="100" cy="100"/);
});

test("渲染：文本被 XML 转义", () => {
  const scene = parseScene({
    version: SCENE_VERSION,
    arena: { width: 200, height: 200 },
    objects: [
      { id: "note", kind: "label", text: "<b>&\"x\"</b>" },
      { id: "player", kind: "actor", role: "tank", label: "<A>" },
    ],
    keyframes: [
      {
        id: "k0",
        atMs: 0,
        states: { note: { x: 50, y: 50 }, player: { x: 100, y: 100 } },
      },
    ],
  });
  const svg = renderSceneSvg(scene, 0);
  assert.match(svg, /&lt;b&gt;&amp;&quot;x&quot;&lt;\/b&gt;/);
  assert.match(svg, />&lt;A&gt;<\/text>/);
  assert.doesNotMatch(svg, /<b>/);
});

test("渲染：覆盖全部图元、背景素材与箭头线", () => {
  const scene = parseScene({
    version: SCENE_VERSION,
    title: "图元全集",
    arena: {
      width: 400,
      height: 300,
      background: { assetId: "arena-1" },
    },
    objects: [
      { id: "boss", kind: "actor", role: "boss", label: "BOSS", tone: "boss" },
      { id: "waymark", kind: "actor", role: "waymark", label: "1" },
      { id: "marker", kind: "actor", role: "marker", label: "P" },
      { id: "note", kind: "label", text: "集合", tone: "info" },
      { id: "circle", kind: "shape", shape: "circle", radius: 20, layer: 1 },
      { id: "ring", kind: "shape", shape: "ring", innerRadius: 10, outerRadius: 30 },
      {
        id: "sector",
        kind: "shape",
        shape: "sector",
        radius: 40,
        angle: 90,
        label: "扇形",
      },
      {
        id: "line",
        kind: "shape",
        shape: "line",
        length: 80,
        width: 20,
        arrow: true,
        label: "直线",
        tone: "warning",
      },
    ],
    keyframes: [
      {
        id: "k0",
        atMs: 0,
        states: {
          boss: { x: 200, y: 150 },
          waymark: { x: 100, y: 100 },
          marker: { x: 300, y: 100 },
          note: { x: 200, y: 40 },
          circle: { x: 60, y: 60 },
          ring: { x: 340, y: 60 },
          sector: { x: 200, y: 150, rotation: 45 },
          line: { x: 200, y: 250, rotation: 90 },
        },
      },
    ],
  });

  const svg = renderSceneSvg(scene, 0, {
    assetUrl: (assetId) => `https://example.test/${assetId}.png`,
  });
  assert.match(svg, /<image href="https:\/\/example\.test\/arena-1\.png"/);
  assert.match(svg, /data-id="boss"/);
  assert.match(svg, /data-id="waymark"><polygon/);
  assert.match(svg, /data-id="marker"><circle/);
  assert.match(svg, /data-id="note"/);
  assert.match(svg, /data-id="ring"><path[^>]*fill-rule="evenodd"/);
  assert.match(svg, /data-id="sector"><path /);
  assert.match(svg, /data-id="line"><polygon[^>]*\/><polygon/);
  assert.match(svg, /扇形/);
  assert.match(svg, /直线/);
  assert.doesNotMatch(svg, /NaN|undefined/);

  // 不提供素材解析时不渲染背景图。
  assert.doesNotMatch(renderSceneSvg(scene, 0), /<image /);
});

test("渲染：示例场景的关键步骤画面正确", () => {
  const scene = swapScene();
  const hidden = [0, 6200, 8000];
  const shown = [1200, 4800];

  for (const time of hidden) {
    const svg = renderSceneSvg(scene, time);
    assert.match(svg, /viewBox="0 0 600 600"/);
    assert.doesNotMatch(svg, /data-id="zone"/, `t=${time} 不应渲染红圈`);
  }
  for (const time of shown) {
    const svg = renderSceneSvg(scene, time);
    assert.match(svg, /data-id="zone"/, `t=${time} 应渲染红圈`);
  }

  const locked = renderSceneSvg(scene, 1200);
  assert.match(locked, /data-id="MT"><circle cx="91.5" cy="275.5"/);
  const stacked = renderSceneSvg(scene, 8000);
  assert.match(stacked, /data-id="MT"><circle cx="226.5" cy="275"/);
});

test("渲染：角色图标按回调返回的地址绘制并带可选标签", () => {
  const scene = parseScene({
    version: SCENE_VERSION,
    arena: { width: 200, height: 200 },
    objects: [
      { id: "tank", kind: "actor", role: "tank", label: "MT" },
      { id: "boss", kind: "actor", role: "boss" },
      { id: "waymark", kind: "actor", role: "waymark", label: "1" },
      { id: "marker", kind: "actor", role: "marker", label: "P" },
    ],
    keyframes: [
      {
        id: "k0",
        atMs: 0,
        states: {
          tank: { x: 50, y: 50 },
          boss: { x: 150, y: 50 },
          waymark: { x: 50, y: 150 },
          marker: { x: 150, y: 150 },
        },
      },
    ],
  });

  const urls: Record<string, string[]> = {
    tank: ["https://example.test/role/tank.png"],
    boss: ["https://example.test/role/boss.png"],
  };
  const svg = renderSceneSvg(scene, 0, { roleIconUrls: (role) => urls[role] });
  assert.match(
    svg,
    /data-id="tank"><image href="https:\/\/example\.test\/role\/tank\.png" x="37" y="37" width="26" height="26"/,
  );
  assert.match(svg, />MT<\/text>/);
  assert.match(svg, /data-id="boss"><image href="https:\/\/example\.test\/role\/boss\.png" x="128" y="28" width="44" height="44"/);
  assert.match(svg, /data-id="waymark"><polygon/);
  assert.match(svg, /data-id="marker"><circle/);
  assert.doesNotMatch(svg, /data-id="boss"><circle/);

  // 回调没有返回地址时退回圆形 / 标点，且角色不会默认显示 id 作为文字。
  const fallback = renderSceneSvg(scene, 0);
  assert.doesNotMatch(fallback, /<image /);
  assert.match(fallback, /data-id="tank"><circle/);
  assert.doesNotMatch(fallback, /data-id="tank">.*>tank</);
  assert.match(fallback, /data-id="boss"><circle cx="150" cy="50" r="22"/);
});

test("素材库场地标点角色可通过校验，渲染图标，无图标时回退为菱形", async () => {
  const { WAYMARK_ROLE_KEYS, validateScene, renderSceneSvg } = await import("../src/index.ts");
  assert.deepEqual(
    [...WAYMARK_ROLE_KEYS].sort(),
    ["waymark-1", "waymark-2", "waymark-3", "waymark-4", "waymark-a", "waymark-b", "waymark-c", "waymark-d"],
  );
  const scene = {
    version: "diagram/0.2",
    arena: { width: 100, height: 100 },
    objects: [{ id: "wmA", kind: "actor", role: "waymark-a" }],
    keyframes: [{ id: "k0", atMs: 0, states: { wmA: { x: 50, y: 50 } } }],
  };
  const result = validateScene(scene);
  assert.ok(result.ok);
  if (!result.ok) return;
  const withIcon = renderSceneSvg(result.scene, 0, {
    roleIconUrls: (role) => (role === "waymark-a" ? ["https://example.test/a.webp"] : []),
  });
  assert.match(withIcon, /<image href="https:\/\/example.test\/a.webp"[^>]*width="24"/);
  assert.match(renderSceneSvg(result.scene, 0), /data-id="wmA"><polygon/);
});

test("renderObjectLocalSvg 分离可旋转几何与正向标签，effectiveLayer 按默认层级排序", () => {
  const scene = parseScene({
    version: SCENE_VERSION,
    arena: { width: 200, height: 200 },
    objects: [
      { id: "note", kind: "label", text: "说明" },
      { id: "tank", kind: "actor", role: "tank", label: "MT" },
      { id: "sector", kind: "shape", shape: "sector", radius: 40, angle: 90, label: "扇形" },
      { id: "line", kind: "shape", shape: "line", length: 60, width: 10, arrow: true, label: "直线" },
      { id: "circle", kind: "shape", shape: "circle", radius: 20, label: "圆" },
    ],
    keyframes: [
      {
        id: "k0",
        atMs: 0,
        states: {
          note: { x: 10, y: 10 },
          tank: { x: 20, y: 20 },
          sector: { x: 50, y: 50 },
          line: { x: 80, y: 80 },
          circle: { x: 100, y: 100 },
        },
      },
    ],
  });

  const [note, tank, sector, line, circle] = scene.objects;
  assert.equal(effectiveLayer(sector!), 0);
  assert.equal(effectiveLayer(tank!), 20);
  assert.equal(effectiveLayer(note!), 30);

  const sectorParts = renderObjectLocalSvg(sector!);
  assert.match(sectorParts.rotatableSvg, /^<path d="M 0 0 /);
  assert.match(sectorParts.uprightSvg, />扇形<\/text>/);
  assert.doesNotMatch(sectorParts.rotatableSvg, /扇形/);

  const lineParts = renderObjectLocalSvg(line!);
  assert.match(lineParts.rotatableSvg, /<polygon /);
  assert.match(lineParts.uprightSvg, />直线<\/text>/);

  const circleParts = renderObjectLocalSvg(circle!);
  assert.equal(circleParts.rotatableSvg, "");
  assert.match(circleParts.uprightSvg, /<circle cx="0" cy="0" r="20"/);
  assert.match(circleParts.uprightSvg, />圆<\/text>/);

  const tankParts = renderObjectLocalSvg(tank!);
  assert.equal(tankParts.rotatableSvg, "");
  assert.match(tankParts.uprightSvg, /<circle cx="0" cy="0"/);
});

test("渲染：支持 transparent 背景与 dark 表面选项，缺省行为保持不变", () => {
  const scene = parseScene({
    version: SCENE_VERSION,
    arena: { width: 200, height: 200, background: { assetId: "arena-1" } },
    objects: [{ id: "zone", kind: "shape", shape: "circle", radius: 30, tone: "danger", label: "危险" }],
    keyframes: [{ id: "k0", atMs: 0, states: { zone: { x: 100, y: 100 } } }],
  });

  const defaultSvg = renderSceneSvg(scene, 0, {
    assetUrl: (id) => `https://example.test/${id}.webp`,
  });
  assert.match(defaultSvg, /<rect x="0" y="0" width="200" height="200" fill="#f8fafc"\/>/);
  assert.match(defaultSvg, /<image href="https:\/\/example\.test\/arena-1\.webp"/);
  assert.doesNotMatch(defaultSvg, /<style>/);

  const transparentSvg = renderSceneSvg(scene, 0, {
    assetUrl: (id) => `https://example.test/${id}.webp`,
    background: "transparent",
  });
  assert.doesNotMatch(transparentSvg, /<rect x="0" y="0" width="200" height="200" fill="#f8fafc"\/>/);
  assert.doesNotMatch(transparentSvg, /<image /);
  assert.match(transparentSvg, /data-id="zone"/);

  const darkSvg = renderSceneSvg(scene, 0, {
    background: "transparent",
    surface: "dark",
  });
  assert.match(darkSvg, /<style>.*#fff9eb.*#ff9560.*<\/style>/);
});

test("渲染：覆盖全部 15 种新增范围预设、自定义 color/opacity/hollow 与多实例渐变隔离", () => {
  const objects = [
    { id: "r1", kind: "shape", shape: "rect", width: 100, height: 60, color: "#fc972b", opacity: 40 },
    { id: "a1", kind: "shape", shape: "arc", innerRadius: 30, outerRadius: 70, angle: 120, color: "#00d5e8", hollow: true },
    { id: "p1", kind: "shape", shape: "polygon", radius: 50, sides: 6, color: "#8b57fa", opacity: 35 },
    { id: "t1", kind: "shape", shape: "triangle", width: 80, height: 60, right: true, color: "#00e622" },
    { id: "s1", kind: "shape", shape: "stack", radius: 55, count: 1, color: "#ffc800", opacity: 40 },
    { id: "s2", kind: "shape", shape: "stack", radius: 55, count: 4, color: "#fc972b", opacity: 40 },
    { id: "ls1", kind: "shape", shape: "line-stack", width: 60, height: 120, color: "#fc972b", opacity: 35 },
    { id: "kb1", kind: "shape", shape: "knockback", radius: 80, color: "#fc972b", opacity: 35 },
    { id: "lkb1", kind: "shape", shape: "line-knockback", width: 100, height: 100, color: "#fc972b", opacity: 35 },
    { id: "lka1", kind: "shape", shape: "line-knock-away", width: 120, height: 90, color: "#fc972b", opacity: 35 },
    { id: "px1", kind: "shape", shape: "proximity", radius: 90, color: "#bae3ff", opacity: 45 },
    { id: "px2", kind: "shape", shape: "proximity", radius: 70, color: "#f269ff", opacity: 45 },
    { id: "tw1", kind: "shape", shape: "tower", radius: 36, count: 2, color: "#bae3ff", opacity: 40 },
    { id: "ey1", kind: "shape", shape: "eye", radius: 24, color: "#ff0000", opacity: 90 },
    { id: "ey2", kind: "shape", shape: "eye", radius: 24, invert: true, color: "#bf00ff", opacity: 90 },
    { id: "ex1", kind: "shape", shape: "exaflare", radius: 30, length: 4, spacing: 55, color: "#fc972b", opacity: 35 },
    { id: "sb1", kind: "shape", shape: "starburst", radius: 90, spokes: 7, spokeWidth: 20, color: "#fc972b", opacity: 35 },
    { id: "rcw", kind: "shape", shape: "rotate", radius: 28, direction: "cw", color: "#fc972b", opacity: 50 },
    { id: "rccw", kind: "shape", shape: "rotate", radius: 28, direction: "ccw", color: "#0066ff", opacity: 50 },
  ] as const;

  const states = Object.fromEntries(
    objects.map((o, i) => [o.id, { x: 100 + (i % 5) * 90, y: 100 + Math.floor(i / 5) * 90, rotation: 30 }]),
  );

  const scene = parseScene({
    version: SCENE_VERSION,
    arena: { width: 600, height: 600 },
    objects,
    keyframes: [{ id: "k0", atMs: 0, states }],
  });

  const svg = renderSceneSvg(scene, 0);
  assert.doesNotMatch(svg, /NaN|undefined/);
  for (const obj of objects) {
    assert.match(svg, new RegExp(`data-id="${obj.id}"`), `缺少 ${obj.id}`);
    const local = renderObjectLocalSvg(scene.objects.find((item) => item.id === obj.id)!);
    assert.ok(local.rotatableSvg.length > 0 || local.uprightSvg.length > 0, `${obj.id} 本地 SVG 为空`);
    assert.doesNotMatch(local.rotatableSvg + local.uprightSvg, /NaN|undefined/);
  }
  // 空心扇环 fill-opacity 为 0
  assert.match(svg, /data-id="a1"[\s\S]*?fill-opacity="0"/);
  // 同画布多个渐变对象各自拥有独立 ID
  assert.match(svg, /id="xg-prox-px1"/);
  assert.match(svg, /id="xg-prox-px2"/);
  assert.match(svg, /id="xg-eye-ey1"/);
  assert.match(svg, /id="xg-eye-ey2"/);
  // 面向视线渲染问号
  assert.match(svg, /data-id="ey2"[\s\S]*?>\?<\/text>/);
  // 旋转与非旋转分离
  assert.ok(renderObjectLocalSvg(scene.objects.find((item) => item.id === "r1")!).rotatableSvg.length > 0);
  assert.equal(renderObjectLocalSvg(scene.objects.find((item) => item.id === "s1")!).rotatableSvg, "");
});
