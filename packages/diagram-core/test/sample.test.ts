import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  applyEasing,
  buildRoutePolyline,
  findActiveStepIndex,
  getSceneDuration,
  parseScene,
  sampleObjectTrajectory,
  sampleScene,
  validateScene,
  type Scene,
} from "../src/index.ts";
import { baseScene, singleScene } from "./fixtures.ts";

function close(actual: number, expected: number, epsilon = 1e-6): void {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `期望 ${expected}，实际 ${actual}`,
  );
}

function swapScene(): Scene {
  const raw: unknown = JSON.parse(
    readFileSync(new URL("../../../examples/swap.scene.json", import.meta.url), "utf8"),
  );
  const result = validateScene(raw);
  if (!result.ok) assert.fail(result.issues.map((issue) => issue.message).join("\n"));
  return result.scene;
}

test("采样：时刻边界、继承与 hold 默认语义", () => {
  const scene = parseScene(baseScene());
  assert.equal(getSceneDuration(scene), 2000);

  const atStart = sampleScene(scene, 0);
  assert.equal(atStart.keyframeIndex, 0);
  assert.equal(atStart.stepIndex, 0);
  assert.deepEqual(atStart.poses.a, { x: 20, y: 20, rotation: 0, visible: true });
  assert.equal(atStart.poses.z?.visible, false);

  // k0 → k1 之间没有任何对象声明过渡：z 保持上一姿态，到 1000ms 才出现。
  const beforeShow = sampleScene(scene, 999);
  assert.equal(beforeShow.keyframeIndex, 0);
  assert.equal(beforeShow.poses.z?.visible, false);

  const atShow = sampleScene(scene, 1000);
  assert.equal(atShow.keyframeIndex, 1);
  assert.equal(atShow.poses.z?.visible, true);
  // k1 没写 a：a 沿用 k0 的姿态，并在 1000 → 2000 的 linear 过渡中从 (20,20) 出发。
  assert.deepEqual(atShow.poses.a, { x: 20, y: 20, rotation: 0, visible: true });

  const midway = sampleScene(scene, 1500);
  close(midway.poses.a!.x, 100);
  close(midway.poses.a!.y, 100);
  close(midway.poses.b!.x, 100);
  close(midway.poses.b!.y, 100);
  // k2 没写 z：z 继续沿用 k1 的可见状态。
  assert.equal(midway.poses.z?.visible, true);

  const atEnd = sampleScene(scene, 2000);
  assert.equal(atEnd.keyframeIndex, 2);
  assert.equal(atEnd.stepIndex, 1);
  assert.deepEqual(atEnd.poses.a, { x: 180, y: 180, rotation: 0, visible: true });
  assert.deepEqual(atEnd.poses.b, { x: 20, y: 180, rotation: 0, visible: true });
});

test("采样：时间被限制在场景区间内", () => {
  const scene = parseScene(baseScene());
  const before = sampleScene(scene, -500);
  assert.equal(before.timeMs, 0);
  assert.equal(before.poses.a?.x, 20);

  const after = sampleScene(scene, 99999);
  assert.equal(after.timeMs, 2000);
  assert.equal(after.poses.a?.x, 180);

  const notANumber = sampleScene(scene, Number.NaN);
  assert.equal(notANumber.timeMs, 0);
});

test("线性过渡与 rotation 数值插值", () => {
  const scene = parseScene(
    singleScene([
      { id: "k0", atMs: 0, states: { a: { x: 0, y: 0, rotation: 0 } } },
      {
        id: "k1",
        atMs: 1000,
        states: { a: { x: 100, y: 20, rotation: 90 } },
        transitions: { a: { mode: "linear" } },
      },
    ]),
  );
  const frame = sampleScene(scene, 250);
  close(frame.poses.a!.x, 25);
  close(frame.poses.a!.y, 5);
  close(frame.poses.a!.rotation, 22.5);
});

test("hold 与 cut 的语义", () => {
  const holdScene = parseScene(
    singleScene([
      { id: "k0", atMs: 0, states: { a: { x: 10, y: 10 } } },
      { id: "k1", atMs: 1000, states: { a: { x: 50, y: 10 } } },
    ]),
  );
  assert.equal(sampleScene(holdScene, 0).poses.a!.x, 10);
  assert.equal(sampleScene(holdScene, 999).poses.a!.x, 10);
  assert.equal(sampleScene(holdScene, 1000).poses.a!.x, 50);

  const cutScene = parseScene(
    singleScene([
      { id: "k0", atMs: 0, states: { a: { x: 10, y: 10 } } },
      {
        id: "k1",
        atMs: 1000,
        states: { a: { x: 50, y: 10 } },
        transitions: { a: { mode: "cut" } },
      },
    ]),
  );
  assert.equal(sampleScene(cutScene, 0).poses.a!.x, 50);
  assert.equal(sampleScene(cutScene, 999).poses.a!.x, 50);
  assert.equal(sampleScene(cutScene, 1000).poses.a!.x, 50);
});

test("过渡可以延迟开始、提前结束，区间之外停在两端姿态", () => {
  const scene = parseScene(
    singleScene([
      { id: "k0", atMs: 0, states: { a: { x: 10, y: 10 } } },
      {
        id: "k1",
        atMs: 1000,
        states: { a: { x: 110, y: 10 } },
        transitions: { a: { mode: "linear", startAtMs: 200, endAtMs: 800 } },
      },
    ]),
  );
  close(sampleScene(scene, 100).poses.a!.x, 10);
  close(sampleScene(scene, 200).poses.a!.x, 10);
  close(sampleScene(scene, 500).poses.a!.x, 60);
  close(sampleScene(scene, 800).poses.a!.x, 110);
  close(sampleScene(scene, 900).poses.a!.x, 110);
  close(sampleScene(scene, 1000).poses.a!.x, 110);
});

test("via 过渡按折线总长度匀速前进，并经过全部途经点", () => {
  const scene = parseScene(
    singleScene([
      { id: "k0", atMs: 0, states: { a: { x: 0, y: 0 } } },
      {
        id: "k1",
        atMs: 1000,
        states: { a: { x: 100, y: 0 } },
        transitions: { a: { mode: "via", via: [[10, 0], [10, 10]] } },
      },
    ]),
  );
  const total = 10 + 10 + Math.hypot(90, 10);
  const waypointArrivalMs = (20 / total) * 1000;

  // 到达第一个拐角前：x 按第一段速度推进。
  close(sampleScene(scene, 50).poses.a!.x, total * 0.05, 1e-6);
  close(sampleScene(scene, 50).poses.a!.y, 0);

  // 途经点按累计长度到达，而不是按「线段数量」平均分配时间。
  const atWaypoint = sampleScene(scene, waypointArrivalMs);
  close(atWaypoint.poses.a!.x, 10, 1e-6);
  close(atWaypoint.poses.a!.y, 10, 1e-6);

  // 半程时已经在第三段上：剩余距离 total*0.5 - 20 沿 (10,10)→(100,0) 推进。
  const half = sampleScene(scene, 500);
  const halfProgress = (total * 0.5 - 20) / Math.hypot(90, 10);
  close(half.poses.a!.x, 10 + 90 * halfProgress, 1e-6);
  close(half.poses.a!.y, 10 - 10 * halfProgress, 1e-6);

  const nearEnd = sampleScene(scene, 900);
  const expectedProgress = (total * 0.9 - 20) / Math.hypot(90, 10);
  close(nearEnd.poses.a!.x, 10 + 90 * expectedProgress, 1e-6);
  close(nearEnd.poses.a!.y, 10 - 10 * expectedProgress, 1e-6);
});

test("linear / via 运动期间 visible 沿用上一姿态，到 endAtMs 才切换为目标状态", () => {
  const scene = parseScene(
    singleScene([
      { id: "k0", atMs: 0, states: { a: { x: 0, y: 0, visible: false } } },
      {
        id: "k1",
        atMs: 1000,
        states: { a: { x: 100, y: 0, visible: true } },
        transitions: { a: { mode: "linear" } },
      },
    ]),
  );
  const midway = sampleScene(scene, 500);
  close(midway.poses.a!.x, 50);
  assert.equal(midway.poses.a!.visible, false);
  assert.equal(sampleScene(scene, 1000).poses.a!.visible, true);
});

test("步骤查询：早于第一步时停在第一步", () => {
  const scene = parseScene(
    singleScene(
      [
        { id: "k0", atMs: 0, states: { a: { x: 10, y: 10 } } },
        { id: "k1", atMs: 2000, states: { a: { x: 20, y: 10 } } },
      ],
      [
        { id: "one", title: "第一步", atMs: 500 },
        { id: "two", title: "第二步", atMs: 1500 },
      ],
    ),
  );
  assert.equal(findActiveStepIndex(scene, 0), 0);
  assert.equal(findActiveStepIndex(scene, 499), 0);
  assert.equal(findActiveStepIndex(scene, 500), 0);
  assert.equal(findActiveStepIndex(scene, 1499), 0);
  assert.equal(findActiveStepIndex(scene, 1500), 1);
  assert.equal(findActiveStepIndex(scene, 2000), 1);
  assert.equal(sampleScene(scene, 1600).stepIndex, 1);

  const noSteps = parseScene(
    singleScene([{ id: "k0", atMs: 0, states: { a: { x: 10, y: 10 } } }]),
  );
  assert.equal(findActiveStepIndex(noSteps, 0), -1);
  assert.equal(sampleScene(noSteps, 0).stepIndex, -1);
});

test("采样是纯函数：任意顺序直接跳转与顺序播放到同一时刻结果一致", () => {
  const scene = parseScene(baseScene());
  const times = [0, 123, 500, 999, 1000, 1000, 1420, 1500, 1999, 2000];

  const sequential = times.map((time) => sampleScene(scene, time));
  for (const [index, time] of times.entries()) {
    const fresh = sampleScene(parseScene(JSON.parse(JSON.stringify(scene))), time);
    assert.deepEqual(fresh.poses, sequential[index]!.poses);
    assert.deepEqual(
      { ...fresh, requestedTimeMs: 0 },
      { ...sequential[index]!, requestedTimeMs: 0 },
    );
  }
});

test("示例场景：换边全程不进入红圈，1200 / 4800 / 6200 / 8000ms 姿态正确", () => {
  const scene = swapScene();
  const zone = { x: 300, y: 300, radius: 93 };

  const start = sampleScene(scene, 1200);
  assert.equal(start.poses.zone?.visible, true);
  assert.deepEqual([start.poses.MT?.x, start.poses.MT?.y], [91.5, 275.5]);

  for (let time = 1200; time <= 4800; time += 10) {
    const frame = sampleScene(scene, time);
    for (const id of ["MT", "H1", "D1", "D3", "ST", "H2", "D2", "D4"]) {
      const pose = frame.poses[id];
      assert.ok(pose, `缺少 ${id} 的姿态`);
      const distance = Math.hypot(pose.x - zone.x, pose.y - zone.y);
      assert.ok(distance > zone.radius, `t=${time}ms 时 ${id} 进入了红圈（距离 ${distance}）`);
    }
  }

  const arrived = sampleScene(scene, 4800);
  assert.deepEqual([arrived.poses.MT?.x, arrived.poses.MT?.y], [459.5, 275.5]);
  assert.deepEqual([arrived.poses.ST?.x, arrived.poses.ST?.y], [91.5, 275.5]);
  assert.equal(arrived.stepIndex, 2);

  const cleared = sampleScene(scene, 6200);
  assert.equal(cleared.poses.zone?.visible, false);
  assert.equal(cleared.stepIndex, 3);

  const stacked = sampleScene(scene, 8000);
  assert.deepEqual([stacked.poses.MT?.x, stacked.poses.MT?.y], [226.5, 275]);
  assert.deepEqual([stacked.poses.D4?.x, stacked.poses.D4?.y], [373.5, 325]);
  assert.equal(stacked.stepIndex, 4);
  assert.equal(stacked.poses.zone?.visible, false);
});

test("向心 Catmull-Rom 平滑曲线严格穿过控制点且在拐角间平滑弯曲", () => {
  const control: Array<[number, number]> = [[0, 0], [50, 100], [100, 0]];
  const smooth = buildRoutePolyline(control, "smooth", 8);
  assert.ok(smooth.length > control.length);
  // 起止点与中间控制点必须被精确经过
  assert.deepEqual(smooth[0], [0, 0]);
  assert.deepEqual(smooth[8], [50, 100]);
  assert.deepEqual(smooth.at(-1), [100, 0]);
  // 平滑曲线中点应区别于折线直线段（y 不再线性落在 50）
  assert.ok(smooth[4]![1] > 50 && smooth[4]![1] < 100, `期望弯曲点 y∈(50,100)，实际 ${smooth[4]![1]}`);

  // 相邻重复点与首尾重合回环不得产生 NaN
  const loop = buildRoutePolyline([[10, 10], [10, 10], [60, 10], [60, 60], [10, 10]], "smooth", 8);
  assert.ok(loop.length > 0);
  for (const [x, y] of loop) {
    assert.ok(Number.isFinite(x) && Number.isFinite(y));
  }
});

test("四种缓动函数按归一化时间插值坐标与朝向，且任意跳转与顺序采样一致", () => {
  const easings = ["linear", "ease-in", "ease-out", "ease-in-out"] as const;
  for (const easing of easings) {
    const scene = parseScene(
      singleScene([
        { id: "k0", atMs: 0, states: { a: { x: 0, y: 0, rotation: 0 } } },
        {
          id: "k1",
          atMs: 1000,
          states: { a: { x: 100, y: 0, rotation: 100 } },
          transitions: { a: { mode: "linear", easing } },
        },
      ]),
    );
    for (const time of [0, 250, 500, 750, 1000]) {
      const expected = applyEasing(time / 1000, easing) * 100;
      const frame = sampleScene(scene, time);
      close(frame.poses.a!.x, expected, 1e-6);
      close(frame.poses.a!.rotation, expected, 1e-6);
    }
  }
  assert.ok(applyEasing(0.25, "ease-in") < 0.25);
  assert.ok(applyEasing(0.25, "ease-out") > 0.25);
  close(applyEasing(0.5, "ease-in-out"), 0.5, 1e-6);

  // 平滑曲线 + 缓动的纯函数一致性
  const curved = parseScene(
    singleScene([
      { id: "k0", atMs: 0, states: { a: { x: 0, y: 0 } } },
      {
        id: "k1",
        atMs: 1000,
        states: { a: { x: 100, y: 0 } },
        transitions: { a: { mode: "via", via: [[50, 80]], curve: "smooth", easing: "ease-in-out" } },
      },
    ]),
  );
  const times = [0, 150, 500, 850, 1000];
  const sequential = times.map((time) => sampleScene(curved, time).poses.a);
  for (const [index, time] of [...times].reverse().entries()) {
    const revIndex = times.length - 1 - index;
    assert.deepEqual(sampleScene(curved, time).poses.a, sequential[revIndex]);
  }
});

test("sampleObjectTrajectory 输出可见移动段、跳过隐藏与 cut，并正确裁剪时间窗", () => {
  const scene = parseScene(
    singleScene([
      { id: "k0", atMs: 0, states: { a: { x: 0, y: 0, visible: true } } },
      {
        id: "k1",
        atMs: 1000,
        states: { a: { x: 100, y: 0, visible: false } },
        transitions: { a: { mode: "via", via: [[50, 60]], curve: "smooth", easing: "ease-in-out" } },
      },
      {
        id: "k2",
        atMs: 2000,
        states: { a: { x: 120, y: 80, visible: true } },
        transitions: { a: { mode: "linear" } },
      },
      {
        id: "k3",
        atMs: 3000,
        states: { a: { x: 20, y: 80, visible: true } },
        transitions: { a: { mode: "cut" } },
      },
      {
        id: "k4",
        atMs: 4000,
        states: { a: { x: 20, y: 180, visible: true } },
        transitions: { a: { mode: "linear" } },
      },
    ]),
  );

  // 全时段：仅 k0→k1（运动期间可见）和 k3→k4（cut 后的直线移动）产出轨迹
  const full = sampleObjectTrajectory(scene, "a", { stepMs: 200 });
  assert.equal(full.length, 2);
  assert.equal(full[0]!.fromMs, 0);
  assert.equal(full[0]!.toMs, 1000);
  assert.equal(full[0]!.points[0]!.timeMs, 0);
  assert.equal(full[0]!.points.at(-1)!.timeMs, 1000);
  close(full[0]!.points.at(-1)!.x, 100, 1e-6);
  close(full[0]!.points.at(-1)!.y, 0, 1e-6);
  assert.equal(full[1]!.fromMs, 3000);
  assert.equal(full[1]!.toMs, 4000);
  assert.equal(full[1]!.points[0]!.y, 80);
  assert.equal(full[1]!.points.at(-1)!.y, 180);

  // 裁剪到 [250, 750]
  const clipped = sampleObjectTrajectory(scene, "a", { fromMs: 250, toMs: 750, stepMs: 200 });
  assert.equal(clipped.length, 1);
  assert.equal(clipped[0]!.fromMs, 250);
  assert.equal(clipped[0]!.toMs, 750);
  assert.equal(clipped[0]!.points[0]!.timeMs, 250);
  assert.equal(clipped[0]!.points.at(-1)!.timeMs, 750);

  // 不存在的对象返回空数组
  assert.deepEqual(sampleObjectTrajectory(scene, "missing"), []);
});
