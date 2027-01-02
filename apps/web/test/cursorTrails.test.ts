import assert from "node:assert/strict";
import test from "node:test";
import { arenaPointToOverlayPx, CursorTrailTracker } from "../src/cursorTrails.ts";
import { getCursorTrailsEnabled, setCursorTrailsEnabled } from "../src/storage.ts";

test("CursorTrailTracker 记录移动点、过滤微抖动并限制最大点数", () => {
  const tracker = new CursorTrailTracker({
    lifetimeMs: 650,
    gapResetMs: 450,
    minDistance: 2,
    maxPoints: 3,
  });

  tracker.push(1, "#1f6feb", { x: 10, y: 10 }, 0);
  // 距离 < 2，应被忽略
  tracker.push(1, "#1f6feb", { x: 11, y: 10.5 }, 40);
  assert.equal(tracker.getActiveTrails(40).length, 0);

  tracker.push(1, "#1f6feb", { x: 20, y: 10 }, 80);
  tracker.push(1, "#1f6feb", { x: 30, y: 15 }, 120);
  tracker.push(1, "#1f6feb", { x: 40, y: 20 }, 160);

  const trails = tracker.getActiveTrails(160);
  assert.equal(trails.length, 1);
  assert.equal(trails[0]!.color, "#1f6feb");
  assert.deepEqual(
    trails[0]!.points.map((point) => [point.x, point.y, point.atMs]),
    [
      [20, 10, 80],
      [30, 15, 120],
      [40, 20, 160],
    ],
  );
});

test("CursorTrailTracker 在光标离开后保留衰减，重新进入时另起新段", () => {
  const tracker = new CursorTrailTracker({ lifetimeMs: 500, gapResetMs: 300 });

  tracker.push(7, "#0e9f6e", { x: 10, y: 10 }, 100);
  tracker.push(7, "#0e9f6e", { x: 30, y: 20 }, 150);
  // 离开画布：旧点保留用于衰减
  tracker.push(7, "#0e9f6e", null, 180);
  assert.equal(tracker.getActiveTrails(200).length, 1);

  // 重新进入：不应与旧点连线
  tracker.push(7, "#0e9f6e", { x: 200, y: 200 }, 220);
  assert.equal(tracker.getActiveTrails(220).length, 0);

  tracker.push(7, "#0e9f6e", { x: 210, y: 205 }, 260);
  const trails = tracker.getActiveTrails(260);
  assert.equal(trails.length, 1);
  assert.deepEqual(
    trails[0]!.points.map((point) => [point.x, point.y]),
    [
      [200, 200],
      [210, 205],
    ],
  );
});

test("CursorTrailTracker 支持超时分段、过期裁剪、成员过滤与清空", () => {
  const tracker = new CursorTrailTracker({ lifetimeMs: 500, gapResetMs: 200 });

  tracker.push(1, "#dc2626", { x: 0, y: 0 }, 0);
  tracker.push(1, "#dc2626", { x: 10, y: 0 }, 50);
  // 超过 gapResetMs，应另起新段
  tracker.push(1, "#dc2626", { x: 100, y: 100 }, 300);
  assert.equal(tracker.getActiveTrails(300).length, 0);

  tracker.push(1, "#dc2626", { x: 110, y: 100 }, 340);
  tracker.push(2, "#9333ea", { x: 20, y: 20 }, 300);
  tracker.push(2, "#9333ea", { x: 40, y: 40 }, 340);
  assert.equal(tracker.getActiveTrails(350).length, 2);

  // retainClients 移除切帧或离线的成员
  tracker.retainClients(new Set([2]));
  assert.deepEqual(
    tracker.getActiveTrails(350).map((item) => item.clientId),
    [2],
  );

  // prune 清理超过 lifetimeMs 的点
  assert.equal(tracker.prune(800), true);
  assert.equal(tracker.prune(900), false);
  assert.equal(tracker.hasPoints(), false);

  tracker.push(3, "#0891b2", { x: 10, y: 10 }, 1000);
  assert.equal(tracker.hasPoints(), true);
  tracker.clear();
  assert.equal(tracker.hasPoints(), false);
});

test("storage 光标尾迹开关默认为开启并可持久化切换", (t) => {
  const store = new Map<string, string>();
  const mockWindow = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: mockWindow });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
  });

  assert.equal(getCursorTrailsEnabled(), true);
  setCursorTrailsEnabled(false);
  assert.equal(getCursorTrailsEnabled(), false);
  setCursorTrailsEnabled(true);
  assert.equal(getCursorTrailsEnabled(), true);

  // localStorage 不可用时安全回退为默认开启
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      get localStorage() {
        throw new Error("unavailable");
      },
    },
  });
  assert.equal(getCursorTrailsEnabled(), true);
});

test("arenaPointToOverlayPx 正确映射场地内外坐标并在非法尺寸时返回 null", () => {
  const transform = {
    offsetX: 100,
    offsetY: 50,
    stageWidth: 300,
    stageHeight: 300,
    arenaWidth: 600,
    arenaHeight: 600,
  };

  // 场地内
  assert.deepEqual(arenaPointToOverlayPx({ x: 300, y: 150 }, transform), { x: 250, y: 125 });
  // 左上方场地外（负坐标）
  assert.deepEqual(arenaPointToOverlayPx({ x: -100, y: -50 }, transform), { x: 50, y: 25 });
  // 右下方场地外（越界坐标）
  assert.deepEqual(arenaPointToOverlayPx({ x: 700, y: 800 }, transform), { x: 450, y: 450 });
  // 非法尺寸
  assert.equal(arenaPointToOverlayPx({ x: 0, y: 0 }, { ...transform, stageWidth: 0 }), null);
  assert.equal(arenaPointToOverlayPx({ x: 0, y: 0 }, { ...transform, arenaHeight: 0 }), null);
});
