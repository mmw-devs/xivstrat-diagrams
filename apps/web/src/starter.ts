import { SCENE_VERSION, type Scene, type SceneState, type Transition } from "@xivstrat/diagram-core";

const positionsStart: Record<string, [number, number]> = {
  MT: [300, 420],
  ST: [300, 180],
  H1: [180, 390],
  H2: [420, 390],
  D1: [120, 300],
  D2: [480, 300],
  D3: [180, 210],
  D4: [420, 210],
};

const positionsEnd: Record<string, [number, number]> = {
  MT: [300, 180],
  ST: [300, 420],
  H1: [420, 210],
  H2: [180, 210],
  D1: [480, 300],
  D2: [120, 300],
  D3: [420, 390],
  D4: [180, 390],
};

function statesOf(positions: Record<string, [number, number]>, withBoss: boolean): Record<string, SceneState> {
  const states: Record<string, SceneState> = {};
  if (withBoss) {
    states.boss = { x: 300, y: 300, visible: true };
    states.target = { x: 300, y: 300, visible: true };
  }
  for (const [id, [x, y]] of Object.entries(positions)) states[id] = { x, y };
  return states;
}

/** 新建空白场景：0 对象、单首帧（atMs: 0），方便从零开始编排站位。 */
export function createBlankScene(title?: string): Scene {
  const trimmed = title?.trim().slice(0, 80);
  return {
    version: SCENE_VERSION,
    ...(trimmed ? { title: trimmed } : {}),
    arena: { width: 600, height: 600 },
    objects: [],
    keyframes: [{ id: "k0", atMs: 0, states: {} }],
  };
}

/** 新建场景时使用的可编辑示例模板，不是静态图片。 */
export function createStarterScene(): Scene {
  const ids = Object.keys(positionsStart);
  const transitions: Record<string, Transition> = {};
  for (const id of ids) transitions[id] = { mode: "linear" };
  return {
    version: SCENE_VERSION,
    title: "双组换位（示例数据）",
    arena: { width: 600, height: 600 },
    objects: [
      { id: "boss", kind: "shape", shape: "circle", radius: 85, tone: "danger", layer: 1 },
      { id: "target", kind: "actor", role: "boss", size: 28 },
      ...ids.map((id) => ({
        id,
        kind: "actor" as const,
        label: id,
        size: 20,
        role: id.startsWith("MT") || id.startsWith("ST") ? "tank" : id.startsWith("H") ? "healer" : "dps",
        tone: id.startsWith("ST") || id === "D2" || id === "D4" || id === "H2" ? ("team-b" as const) : ("team-a" as const),
      })),
    ],
    keyframes: [
      { id: "k0", atMs: 0, states: statesOf(positionsStart, true) },
      { id: "k1", atMs: 1800, states: statesOf(positionsEnd, true), transitions },
    ],
    steps: [
      { id: "s1", title: "开场站位", description: "双坦南北站位，队伍围绕场地展开。", atMs: 0 },
      { id: "s2", title: "换位", description: "双坦与双奶交换位置，DPS 同步换边。", atMs: 1800 },
    ],
  };
}
