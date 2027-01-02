import assert from "node:assert/strict";
import test from "node:test";
import { parseScene } from "@xivstrat/diagram-core";
import { computeExportLayout } from "../src/canvas/hud.ts";
import { DEFAULT_STAGE_THEME, getStagePalette, resolveStageSurface } from "../src/canvas/theme.ts";
import { encodeGifFrames } from "../src/export/gifCodec.ts";
import {
  buildExportFilename,
  buildRangeMarkers,
  estimateGifStats,
  planGifFrames,
} from "../src/export/timeline.ts";

function makeAnimatedScene() {
  return parseScene({
    version: "diagram/0.2",
    title: "测试/场景: 换边",
    arena: { width: 600, height: 400 },
    objects: [
      { id: "MT", kind: "actor", role: "tank", tone: "team-a" },
      { id: "zone", kind: "shape", shape: "circle", radius: 40, tone: "danger" },
    ],
    keyframes: [
      { id: "k0", atMs: 0, states: { MT: { x: 100, y: 200 }, zone: { x: 300, y: 200, visible: false } } },
      { id: "k1", atMs: 1000, states: { MT: { x: 100, y: 200 }, zone: { x: 300, y: 200, visible: true } } },
      {
        id: "k2",
        atMs: 2500,
        states: { MT: { x: 500, y: 200 } },
        transitions: { MT: { mode: "linear" } },
      },
      { id: "k3", atMs: 3500, states: { zone: { x: 300, y: 200, visible: false } } },
    ],
    steps: [
      { id: "s0", title: "预站", atMs: 0 },
      { id: "s1", title: "开始换边", atMs: 1000 },
      { id: "s2", title: "结束", atMs: 3500 },
    ],
  });
}

test("舞台主题表面解析与浅/深色板", () => {
  assert.equal(DEFAULT_STAGE_THEME, "light");
  assert.equal(resolveStageSurface("light", false), "light");
  assert.equal(resolveStageSurface("light", true), "dark");
  assert.equal(resolveStageSurface("dark", false), "dark");

  const light = getStagePalette("light");
  const dark = getStagePalette("dark");
  assert.equal(light.solidBackdrop, "#f7f5ee");
  assert.equal(dark.solidBackdrop, "#2b2f38");
  assert.notEqual(light.trailColors["team-a"], dark.trailColors["team-a"]);
  assert.notEqual(light.hud.background, dark.hud.background);
});

test("computeExportLayout 保持宽高比并按需扩展底部 HUD 高度", () => {
  const withoutHud = computeExportLayout(600, 400, 600, false);
  assert.equal(withoutHud.arenaWidthPx, 600);
  assert.equal(withoutHud.arenaHeightPx, 400);
  assert.equal(withoutHud.hudHeightPx, 0);
  assert.equal(withoutHud.totalHeight, 400);

  const withHud = computeExportLayout(600, 400, 600, true);
  assert.ok(withHud.hudHeightPx >= 38 && withHud.hudHeightPx <= 60);
  assert.equal(withHud.totalWidth, 600);
  assert.equal(withHud.totalHeight, 400 + withHud.hudHeightPx);
});

test("buildRangeMarkers 合并步骤与关键帧时刻并按时间排序", () => {
  const scene = makeAnimatedScene();
  const markers = buildRangeMarkers(scene);
  assert.deepEqual(markers.map((m) => m.atMs), [0, 1000, 2500, 3500]);
  assert.equal(markers[0]!.kind, "step");
  assert.equal(markers[2]!.kind, "keyframe");
});

test("buildExportFilename 清理非法字符并支持后缀与空标题回退", () => {
  const scene = makeAnimatedScene();
  assert.equal(buildExportFilename(scene, "gif"), "测试-场景-换边.gif");
  assert.equal(buildExportFilename(scene, "png", "1.2s"), "测试-场景-换边-1.2s.png");

  const untitled = parseScene({
    version: "diagram/0.2",
    arena: { width: 100, height: 100 },
    objects: [{ id: "a", kind: "actor", role: "tank" }],
    keyframes: [{ id: "k0", atMs: 0, states: { a: { x: 50, y: 50 } } }],
  });
  assert.equal(buildExportFilename(untitled, "gif"), "stratboard.gif");
});

test("planGifFrames 支持选段、倍速、10ms 误差扩散、静止帧合并与末尾停顿", () => {
  const scene = makeAnimatedScene();

  // 无 HUD 时静止段（0–1000ms）应被大幅合并，总时长严格接近 3500 + 1000ms
  const raw = planGifFrames(scene, {
    fps: 15,
    speed: 1,
    endHoldMs: 1000,
    showHud: false,
    trailMode: "off",
    dedupeStaticFrames: false,
  });
  const merged = planGifFrames(scene, {
    fps: 15,
    speed: 1,
    endHoldMs: 1000,
    showHud: false,
    trailMode: "off",
    dedupeStaticFrames: true,
  });
  assert.ok(merged.length < raw.length, `期望合并后帧数更少: ${merged.length} < ${raw.length}`);
  const totalMergedMs = merged.reduce((sum, f) => sum + f.delayMs, 0);
  const totalRawMs = raw.reduce((sum, f) => sum + f.delayMs, 0);
  assert.equal(totalMergedMs, totalRawMs);
  assert.ok(Math.abs(totalRawMs - 4500) <= 50, `总时长偏差过大: ${totalRawMs}`);
  for (const frame of merged) {
    assert.equal(frame.delayMs % 10, 0);
    assert.ok(frame.delayMs >= 20);
  }

  // 开启 HUD 时静止帧单段合并上限 200ms，保持进度条平滑推进
  const mergedHud = planGifFrames(scene, {
    fps: 15,
    speed: 1,
    endHoldMs: 500,
    showHud: true,
    trailMode: "off",
    dedupeStaticFrames: true,
  });
  const firstFrame = mergedHud[0]!;
  assert.ok(firstFrame.delayMs <= 200, `HUD 模式下首段合并延迟应 <= 200ms，实际 ${firstFrame.delayMs}`);
  assert.equal(mergedHud.at(-1)?.delayMs, 500);
  assert.equal(mergedHud.at(-1)?.progress, 1);

  // 自定义选段 + 2x 倍速
  const segment = planGifFrames(scene, {
    startMs: 1000,
    endMs: 2500,
    fps: 15,
    speed: 2,
    endHoldMs: 0,
    showHud: false,
    trailMode: "off",
  });
  assert.equal(segment[0]?.timeMs, 1000);
  assert.equal(segment.at(-1)?.timeMs, 2500);
  const segDuration = segment.reduce((sum, f) => sum + f.delayMs, 0);
  assert.ok(Math.abs(segDuration - 770) <= 60, `2x 倍速 1.5s 段输出时长异常: ${segDuration}`);
});

test("0 时长场景返回单帧计划，estimateGifStats 计算宽高准确", () => {
  const staticScene = parseScene({
    version: "diagram/0.2",
    arena: { width: 300, height: 200 },
    objects: [{ id: "a", kind: "actor", role: "tank" }],
    keyframes: [{ id: "k0", atMs: 0, states: { a: { x: 150, y: 100 } } }],
  });
  const frames = planGifFrames(staticScene, { endHoldMs: 1000 });
  assert.equal(frames.length, 1);
  assert.equal(frames[0]?.timeMs, 0);

  const stats = estimateGifStats(staticScene, { outputWidth: 600, showHud: true });
  assert.equal(stats.width, 600);
  assert.ok(stats.height > 400);
  assert.equal(stats.frameCount, 1);
});

test("encodeGifFrames 输出合法 GIF89a 头部、宽高与多帧二进制", () => {
  const width = 4;
  const height = 3;
  const frameA = new Uint8ClampedArray(width * height * 4);
  const frameB = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    frameA[i * 4] = 247;
    frameA[i * 4 + 1] = 245;
    frameA[i * 4 + 2] = 238;
    frameA[i * 4 + 3] = 255;

    frameB[i * 4] = 81;
    frameB[i * 4 + 1] = 77;
    frameB[i * 4 + 2] = 198;
    frameB[i * 4 + 3] = 255;
  }

  const bytes = encodeGifFrames(
    width,
    height,
    [
      { rgba: frameA, delayMs: 100 },
      { rgba: frameB, delayMs: 250 },
    ],
    0,
  );
  assert.ok(bytes.length > 30);
  const header = new TextDecoder().decode(bytes.slice(0, 6));
  assert.equal(header, "GIF89a");
  // Logical Screen Descriptor width / height (little endian uint16)
  assert.equal(bytes[6]! | (bytes[7]! << 8), width);
  assert.equal(bytes[8]! | (bytes[9]! << 8), height);
  // GIF trailer 0x3B
  assert.equal(bytes[bytes.length - 1], 0x3b);
});
