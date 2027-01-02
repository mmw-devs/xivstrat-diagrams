import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  SCENE_RULES,
  SCENE_VERSION,
  SceneValidationError,
  parseScene,
  renderSceneJsonSchema,
  renderSceneRulesMarkdown,
  renderSceneSvg,
  sampleScene,
  validateScene,
  type ValidationResult,
} from "../src/index.ts";
import { baseScene } from "./fixtures.ts";

function failingCodes(input: unknown): string[] {
  const result = validateScene(input);
  assert.equal(result.ok, false, "期望校验失败");
  return (result as Extract<ValidationResult, { ok: false }>).issues.map((issue) => issue.code);
}

function mutated(mutator: (scene: any) => void): unknown {
  const scene = baseScene();
  mutator(scene);
  return scene;
}

test("示例场景（双组换边）通过校验并保留 9 个对象、5 个步骤", () => {
  const raw: unknown = JSON.parse(
    readFileSync(new URL("../../../examples/swap.scene.json", import.meta.url), "utf8"),
  );
  const result = validateScene(raw);
  if (!result.ok) {
    assert.fail(result.issues.map((issue) => issue.message).join("\n"));
  }
  assert.equal(result.scene.objects.length, 9);
  assert.equal(result.scene.steps?.length, 5);
  assert.equal(result.scene.keyframes.length, 5);
  assert.equal(result.scene.keyframes.at(-1)?.atMs, 8000);
});

test("旧版 diagram/0.1 可读取：player 映射为 any 并升级版本", () => {
  const legacy = {
    version: "diagram/0.1",
    arena: { width: 200, height: 200 },
    objects: [{ id: "a", kind: "actor", role: "player", label: "A" }],
    keyframes: [{ id: "k0", atMs: 0, states: { a: { x: 20, y: 20 } } }],
  };
  const result = validateScene(legacy);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.scene.version, SCENE_VERSION);
    assert.equal(result.scene.objects[0]?.kind, "actor");
    assert.equal((result.scene.objects[0] as { role: string }).role, "any");
  }
});

test("结构校验拒绝未知字段、错误版本与非法 ID", () => {
  assert.ok(failingCodes(mutated((scene) => (scene.extra = 1))).includes("schema"));
  assert.ok(failingCodes(mutated((scene) => (scene.version = "swap-demo/1"))).includes("schema"));
  assert.ok(
    failingCodes(mutated((scene) => (scene.objects[0].id = "bad id"))).includes("schema"),
  );
  assert.ok(
    failingCodes(mutated((scene) => (scene.objects[0].role = "player"))).includes("schema"),
  );
  assert.ok(
    failingCodes(mutated((scene) => (scene.objects[0].role = "dps-healer"))).includes("schema"),
  );
  assert.ok(
    failingCodes(mutated((scene) => (scene.objects[0].role = "tank-dps"))).includes("schema"),
  );
  assert.ok(
    failingCodes(mutated((scene) => (scene.keyframes[0].atMs = 10))).includes(
      "first-keyframe-time",
    ),
  );
});

test("对象与关键帧语义校验", () => {
  assert.ok(
    failingCodes(mutated((scene) => scene.objects.push({ ...scene.objects[0] }))).includes(
      "duplicate-object-id",
    ),
  );
  assert.ok(
    failingCodes(mutated((scene) => delete scene.keyframes[0].states.z)).includes(
      "first-keyframe-missing-state",
    ),
  );
  assert.ok(
    failingCodes(
      mutated((scene) => (scene.keyframes[1].states.ghost = { x: 1, y: 1 })),
    ).includes("unknown-state-object"),
  );
  assert.ok(
    failingCodes(mutated((scene) => (scene.keyframes[0].states.a.x = 300))).includes(
      "state-out-of-arena",
    ),
  );
  assert.ok(
    failingCodes(mutated((scene) => (scene.keyframes[1].atMs = 0))).includes(
      "keyframe-time-order",
    ),
  );
  assert.ok(
    failingCodes(
      mutated((scene) =>
        scene.objects.push({
          id: "ring",
          kind: "shape",
          shape: "ring",
          innerRadius: 30,
          outerRadius: 20,
        }),
      ),
    ).includes("ring-radius"),
  );
  assert.ok(
    failingCodes(
      mutated((scene) =>
        scene.objects.push({
          id: "arc_bad",
          kind: "shape",
          shape: "arc",
          innerRadius: 50,
          outerRadius: 40,
          angle: 90,
        }),
      ),
    ).includes("ring-radius"),
  );
  assert.ok(
    failingCodes(
      mutated((scene) =>
        scene.objects.push({
          id: "bad_color",
          kind: "shape",
          shape: "circle",
          radius: 30,
          color: "red",
        }),
      ),
    ).includes("schema"),
  );
  assert.ok(
    failingCodes(
      mutated((scene) =>
        scene.objects.push({
          id: "bad_opacity",
          kind: "shape",
          shape: "circle",
          radius: 30,
          opacity: 150,
        }),
      ),
    ).includes("schema"),
  );
  assert.ok(
    failingCodes(
      mutated((scene) =>
        scene.objects.push({
          id: "bad_sides",
          kind: "shape",
          shape: "polygon",
          radius: 30,
          sides: 2,
        }),
      ),
    ).includes("schema"),
  );
  assert.ok(
    failingCodes(
      mutated((scene) =>
        scene.objects.push({
          id: "bad_count",
          kind: "shape",
          shape: "stack",
          radius: 30,
          count: 8,
        }),
      ),
    ).includes("schema"),
  );
  assert.ok(
    failingCodes(
      mutated((scene) =>
        scene.objects.push({
          id: "bad_spokes",
          kind: "shape",
          shape: "starburst",
          radius: 60,
          spokes: 20,
          spokeWidth: 10,
        }),
      ),
    ).includes("schema"),
  );
});

test("过渡语义校验", () => {
  assert.ok(
    failingCodes(
      mutated((scene) => (scene.keyframes[2].transitions.a = { mode: "via" })),
    ).includes("via-required"),
  );
  assert.ok(
    failingCodes(
      mutated(
        (scene) => (scene.keyframes[2].transitions.a = { mode: "linear", via: [[10, 10]] }),
      ),
    ).includes("via-mode-mismatch"),
  );
  assert.ok(
    failingCodes(
      mutated((scene) => (scene.keyframes[2].transitions.a = { mode: "hold", startAtMs: 1200 })),
    ).includes("timing-not-supported"),
  );
  assert.ok(
    failingCodes(
      mutated(
        (scene) =>
          (scene.keyframes[2].transitions.a = {
            mode: "linear",
            startAtMs: 0,
            endAtMs: 0,
          }),
      ),
    ).includes("transition-start-range"),
  );
  assert.ok(
    failingCodes(
      mutated(
        (scene) =>
          (scene.keyframes[2].transitions.a = {
            mode: "linear",
            startAtMs: 1500,
            endAtMs: 1200,
          }),
      ),
    ).includes("transition-empty-range"),
  );
  assert.ok(
    failingCodes(
      mutated(
        (scene) =>
          (scene.keyframes[2].transitions.a = {
            mode: "linear",
            startAtMs: 2600,
            endAtMs: 2800,
          }),
      ),
    ).includes("transition-start-range"),
  );
  assert.ok(
    failingCodes(
      mutated(
        (scene) => (scene.keyframes[2].transitions.a = { mode: "via", via: [[999, 10]] }),
      ),
    ).includes("via-out-of-arena"),
  );
  assert.ok(
    failingCodes(
      mutated((scene) => (scene.keyframes[2].transitions.a = { mode: "via", via: [] })),
    ).includes("schema"),
  );
  assert.ok(
    failingCodes(
      mutated((scene) => {
        delete scene.keyframes[2].states.a;
        scene.keyframes[2].transitions.a = { mode: "via", via: [[10, 10]] };
      }),
    ).includes("transition-without-state"),
  );
  assert.ok(
    failingCodes(
      mutated(
        (scene) => (scene.keyframes[2].transitions.a = { mode: "linear", curve: "smooth" }),
      ),
    ).includes("curve-mode-mismatch"),
  );
  assert.ok(
    failingCodes(
      mutated(
        (scene) => (scene.keyframes[2].transitions.a = { mode: "hold", easing: "ease-in-out" }),
      ),
    ).includes("easing-not-supported"),
  );
  assert.ok(
    failingCodes(
      mutated(
        (scene) => (scene.keyframes[2].transitions.a = { mode: "cut", easing: "ease-out" }),
      ),
    ).includes("easing-not-supported"),
  );
  assert.ok(
    failingCodes(
      mutated(
        (scene) =>
          (scene.keyframes[2].transitions.a = {
            mode: "via",
            via: [[10, 10]],
            curve: "bezier",
          }),
      ),
    ).includes("schema"),
  );
  assert.ok(
    failingCodes(
      mutated(
        (scene) => (scene.keyframes[2].transitions.a = { mode: "linear", easing: "bounce" }),
      ),
    ).includes("schema"),
  );
  assert.ok(
    failingCodes(
      mutated((scene) => (scene.keyframes[0].transitions = { a: { mode: "hold" } })),
    ).includes("first-keyframe-transition"),
  );
});

test("平滑曲线与缓动过渡可以通过校验", () => {
  const scene = parseScene(
    mutated((s) => {
      s.keyframes[2].transitions.a = {
        mode: "via",
        via: [[60, 20], [120, 100]],
        curve: "smooth",
        easing: "ease-in-out",
      };
      s.keyframes[2].transitions.b = {
        mode: "linear",
        easing: "ease-out",
      };
    }),
  );
  assert.equal(scene.keyframes[2]?.transitions?.a?.curve, "smooth");
  assert.equal(scene.keyframes[2]?.transitions?.a?.easing, "ease-in-out");
  assert.equal(scene.keyframes[2]?.transitions?.b?.easing, "ease-out");
});

test("步骤校验", () => {
  assert.ok(
    failingCodes(mutated((scene) => (scene.steps[1].atMs = 5000))).includes(
      "step-out-of-range",
    ),
  );
  assert.ok(
    failingCodes(
      mutated((scene) => {
        scene.steps[0].atMs = 1800;
        scene.steps[1].atMs = 100;
      }),
    ).includes("step-order"),
  );
  assert.ok(
    failingCodes(mutated((scene) => (scene.steps[1].id = scene.steps[0].id))).includes(
      "duplicate-step-id",
    ),
  );
});

test("合法场景能被 parseScene 接受；非法场景抛出带清单的 SceneValidationError", () => {
  const scene = parseScene(baseScene());
  assert.equal(scene.title, "基础场景");

  assert.throws(
    () => parseScene(mutated((s) => delete s.keyframes[0].states.z)),
    (error: unknown) => {
      assert.ok(error instanceof SceneValidationError);
      assert.ok(error.issues.some((issue) => issue.code === "first-keyframe-missing-state"));
      return true;
    },
  );
});

test("延迟起止的过渡可以通过校验", () => {
  const scene = parseScene(
    mutated((s) => {
      s.keyframes[2].transitions.a = { mode: "linear", startAtMs: 1200, endAtMs: 1800 };
    }),
  );
  assert.equal(scene.keyframes[2]?.transitions?.a?.mode, "linear");
});

test("对象可选 group 编组字段支持合法值并拒绝空串与超长名称", () => {
  const valid = parseScene(
    mutated((s) => {
      s.objects[0].group = "北组";
      s.objects[1].group = "123456789012345678901234";
    }),
  );
  assert.equal(valid.objects[0]?.group, "北组");
  assert.equal(valid.objects[1]?.group?.length, 24);

  assert.ok(
    failingCodes(mutated((s) => (s.objects[0].group = ""))).includes("schema"),
  );
  assert.ok(
    failingCodes(mutated((s) => (s.objects[0].group = "a".repeat(25)))).includes("schema"),
  );
});

test("对象可选 locked 字段接受布尔值并拒绝非布尔值", () => {
  const valid = parseScene(
    mutated((s) => {
      s.objects[0].locked = true;
      s.objects[1].locked = false;
    }),
  );
  assert.equal(valid.objects[0]?.locked, true);
  assert.equal(valid.objects[1]?.locked, false);

  assert.ok(
    failingCodes(mutated((s) => (s.objects[0].locked = "yes"))).includes("schema"),
  );
});

test("语义规则目录与校验实现使用的规则代码一致", () => {
  const source = readFileSync(new URL("../src/validation.ts", import.meta.url), "utf8");
  const used = new Set(
    [...source.matchAll(/fail\(\s*"([a-z0-9-]+)"/g)].map((match) => match[1]),
  );
  assert.deepEqual([...used].sort(), Object.keys(SCENE_RULES).sort());
  const markdown = renderSceneRulesMarkdown();
  for (const [code, rule] of Object.entries(SCENE_RULES)) {
    assert.ok(markdown.includes(`\`${code}\`：${rule}`), `规则文档缺少 ${code}`);
  }
});

test("场景 JSON Schema 由 Zod 生成，包含版本、必填项与严格对象约束", () => {
  const schema = JSON.parse(renderSceneJsonSchema()) as {
    $schema: string;
    type: string;
    required: string[];
    additionalProperties: boolean;
    properties: { version: { const: string }; objects: { minItems: number; maxItems: number } };
  };
  assert.equal(schema.type, "object");
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.equal(schema.properties.version.const, "diagram/0.2");
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual([...schema.required].sort(), ["arena", "keyframes", "objects", "version"]);
  assert.equal(schema.properties.objects.minItems, 0);
  assert.equal(schema.properties.objects.maxItems, 200);
});

test("0 对象真空白场景通过校验、采样并正常输出 SVG", () => {
  const blank = parseScene({
    version: SCENE_VERSION,
    title: "空白场景",
    arena: { width: 600, height: 600 },
    objects: [],
    keyframes: [{ id: "k0", atMs: 0, states: {} }],
  });
  assert.equal(blank.objects.length, 0);
  const frame = sampleScene(blank, 0);
  assert.deepEqual(frame.poses, {});
  const svg = renderSceneSvg(blank, 0);
  assert.match(svg, /^<svg\b/);
  assert.match(svg, /<\/svg>$/);
});
