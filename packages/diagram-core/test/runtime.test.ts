import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  TONE_STYLES,
  buildRoutePolyline,
  findActiveStepIndex,
  getSceneDuration,
  renderFrameSvg,
  renderSceneSvg,
  sampleObjectTrajectory,
  sampleScene,
  type Scene,
} from "../src/runtime.ts";

const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");

test("runtime entrypoint samples and renders without validation modules", () => {
  const scene: Scene = {
    version: "diagram/0.2",
    arena: { width: 100, height: 100 },
    objects: [{ id: "L1", kind: "shape", shape: "circle", radius: 10, tone: "warning" }],
    keyframes: [
      { id: "k0", atMs: 0, states: { L1: { x: 20, y: 50 } } },
      { id: "k1", atMs: 1000, states: { L1: { x: 80, y: 50 } }, transitions: { L1: { mode: "linear" } } },
    ],
    steps: [{ id: "s0", title: "开始", atMs: 0 }],
  };

  assert.equal(getSceneDuration(scene), 1000);
  assert.equal(findActiveStepIndex(scene, 500), 0);
  assert.equal(TONE_STYLES.warning.fill, "#f59e0b");

  const frame = sampleScene(scene, 500);
  assert.equal(frame.poses.L1?.x, 50);

  const svg = renderSceneSvg(scene, 500);
  assert.equal(svg, renderFrameSvg(scene, frame));
  assert.match(svg, /cx="50"/);

  const curve = buildRoutePolyline([[0, 0], [50, 50], [100, 0]], "smooth", 4);
  assert.ok(curve.length > 3);
  const trajectory = sampleObjectTrajectory(scene, "L1", { stepMs: 250 });
  assert.equal(trajectory.length, 1);
  assert.equal(trajectory[0]!.points.at(-1)?.x, 80);
});

test("runtime dependency graph has no runtime imports of zod or schema", () => {
  for (const file of ["runtime.ts", "path.ts", "sample.ts", "svg.ts"]) {
    const source = fs.readFileSync(path.join(SRC_DIR, file), "utf8");
    // 剔除 import type 语句后，不应存在任何 zod / xivstrat-reference / schema 运行时导入
    const runtimeImports = source.matchAll(/^\s*(?:import|export)\s+(?!type\b)[\s\S]*?from\s+["']([^"']+)["']/gm);
    for (const match of runtimeImports) {
      const specifier = match[1]!;
      assert.doesNotMatch(
        specifier,
        /^(?:zod|@mmw-devs\/xivstrat-reference)$|schema\.ts$|validation\.ts$|reference\.ts$/,
        `${file} 不应在运行时导入 ${specifier}`,
      );
    }
  }
});
