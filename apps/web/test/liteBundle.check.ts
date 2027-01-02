import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const testDir = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(testDir, "..");
const distDir = join(webRoot, "dist");
const distLiteDir = join(webRoot, "dist-lite");

const forbiddenMarkers = [
  "y-websocket",
  "WebsocketProvider",
  "/api/scenes",
  "/api/agent/skill",
  "RemotePresenceLayer",
  "创建协作场景",
  "Agent 接入",
];

test("Lite 构建产物与 Web 全量产物隔离且不含协作模块代码", () => {
  assert.notEqual(distLiteDir, distDir, "Lite 构建产物目录必须与 Web 全量产物隔离");
  if (existsSync(distDir)) {
    assert.equal(existsSync(join(distDir, "index.html")), true, "缺少 apps/web/dist/index.html");
  }
  assert.equal(existsSync(join(distLiteDir, "index.html")), true, "缺少 apps/web/dist-lite/index.html");

  const assetsDir = join(distLiteDir, "assets");
  assert.equal(existsSync(assetsDir), true, "缺少 apps/web/dist-lite/assets 目录");

  const jsFiles = readdirSync(assetsDir).filter((name) => name.endsWith(".js"));
  assert.ok(jsFiles.length > 0, "dist-lite/assets 下没有找到 JS 产物");

  for (const fileName of jsFiles) {
    const content = readFileSync(join(assetsDir, fileName), "utf8");
    for (const marker of forbiddenMarkers) {
      assert.equal(
        content.includes(marker),
        false,
        `Lite 产物 ${fileName} 意外包含协作代码特征：${marker}`,
      );
    }
  }
});
