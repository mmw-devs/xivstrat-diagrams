import { SCENE_VERSION, type Scene } from "../src/index.ts";

/** 最小可用场景：两名角色、一个第二帧才出现的圆形危险区，角色在 1s → 2s 直线换位。 */
export function baseScene(): Scene {
  return {
    version: SCENE_VERSION,
    title: "基础场景",
    arena: { width: 200, height: 200 },
    objects: [
      { id: "a", kind: "actor", role: "tank", label: "A", tone: "team-a" },
      { id: "b", kind: "actor", role: "healer", label: "B", tone: "team-b" },
      { id: "z", kind: "shape", shape: "circle", radius: 30, tone: "danger" },
    ],
    keyframes: [
      {
        id: "k0",
        atMs: 0,
        states: {
          a: { x: 20, y: 20 },
          b: { x: 180, y: 20 },
          z: { x: 100, y: 100, visible: false },
        },
      },
      {
        id: "k1",
        atMs: 1000,
        states: { z: { x: 100, y: 100, visible: true } },
      },
      {
        id: "k2",
        atMs: 2000,
        states: {
          a: { x: 180, y: 180 },
          b: { x: 20, y: 180 },
        },
        transitions: {
          a: { mode: "linear" },
          b: { mode: "linear" },
        },
      },
    ],
    steps: [
      { id: "start", title: "开始", atMs: 0 },
      { id: "end", title: "结束", atMs: 2000 },
    ],
  };
}

/** 单对象场景：用于精确检查过渡语义。 */
export function singleScene(
  keyframes: Scene["keyframes"],
  steps?: Scene["steps"],
): Scene {
  return {
    version: SCENE_VERSION,
    arena: { width: 200, height: 200 },
    objects: [{ id: "a", kind: "actor", role: "any", label: "A" }],
    keyframes,
    ...(steps ? { steps } : {}),
  };
}
