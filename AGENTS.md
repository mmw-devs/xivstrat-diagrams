# AGENTS.md

## 项目是什么

`xivstrat-diagrams` 是 FFXIV 攻略「动态站位图」的独立仓库。它包含：

- `packages/diagram-core`：纯 TypeScript 核心（Zod Schema、语义校验、时间采样、SVG 字符串渲染），不依赖 DOM。
- `packages/diagram-editor`：场景修改操作、结构性操作规划、场景与 Yjs 实时文档互转（含 `syncScene` 按字段同步）、按来源撤销/重做。
- `apps/playground`：Vue 3 + Vite 的示例播放器，加载 `examples/swap.scene.json`，支持播放、时间轴、步骤跳转。
- `apps/web`：Vue 3 站点：首页、编辑页（含 Agent 接入面板）、实时预览页、固定版本页、管理页。
- `apps/server`：Node HTTP + WebSocket 服务、SQLite 持久化、Agent JSON 接口与技能文档模板 `apps/server/skill/SKILL.template.md`（`GET /api/agent/skill` 在请求时用代码生成的结构、规则与接口表渲染）。
- `desktop/`：StratBoard Lite 极薄 Tauri v2 桌面壳（独立于根目录 npm workspaces，直接打包 `apps/web/dist-lite`）。
- `docs/feasibility.md` 是立项时的可行性评估；`docs/design.md` 是当前格式与实现决策的唯一说明；`docs/architecture.md` 说明在线协作与 Agent 接入流程；`docs/desktop.md` 说明 Lite 独立桌面版架构、构建与发版流程。

一份场景 JSON 描述场地、对象、关键帧与过渡，`sampleScene(scene, timeMs)` 返回该时刻每个对象的姿态，`renderSceneSvg(scene, timeMs)` 输出 SVG。攻略步骤独立指向时间轴上的时刻。播放器、编辑器、站点和 Agent 预览都只能通过这个时间入口取画面。

## 命令

```bash
npm install
npm run dev:server  # API + WebSocket 服务（默认 8787）
npm run dev         # Web 前端开发服务器（代理 /api 和 /ws 到 8787）
npm test            # core、editor、server 测试
npm run typecheck   # 所有包和应用的类型检查
npm run build       # 构建 apps/web 到 dist
npm run build:lite  # 构建 Lite 无协作前端到 dist-lite
npm run check:lite-bundle  # 校验 dist-lite 不含协作代码
npm run check       # typecheck + test + Web 构建 + Lite 构建 + 洁净度校验，提交前必须通过
```

环境要求 Node >= 24，包管理器用 npm（workspaces）。CI 在 `.github/workflows/ci.yml`，Node 24。

## 约定

- 文档、注释、提交信息用中文；代码标识符用英文。
- 改动核心 Schema 时：同步更新 `packages/diagram-core/src/schema.ts`、`validation.ts`、`sample.ts`、`docs/design.md` 和测试；不兼容变更提升 `SCENE_VERSION`，并保留旧版本的读取测试。
- 不修改既有采样语义而不改测试和文档；`hold` 默认、稀疏继承、`cut`、运动期间显隐规则都是行为约定。
- 所有界面取画面的路径只能是 `sampleScene` / `renderSceneSvg`，不要在组件里自己写插值。
- 测试用 `node:test` 和 `node:assert/strict`，覆盖行为而不只是快照。新增过渡模式或图元必须带采样/渲染测试与校验错误样例。
- 不编造 FFXIV 机制数据：示例坐标必须标注「示例数据」；星轨链正式场景的坐标、时间与标点需有攻略/原图依据。
- 核心不引入 DOM 依赖；播放器组件不直接拼 SVG 字符串（统一走核心渲染函数）。
- 不提交 `node_modules`、`dist`、个人下载文件；素材由站点或单独资源目录管理，不在本仓库放版权不明资源。
- 该仓库是独立仓库，不在 `xivstrat-site` / `xivstrat-platform` / `xivstrat-content` 的改动范围内；站点接入是后续独立任务。
- Agent 修改实时草稿只能走 `PUT /api/scenes/:id/agent`（带 `baseRevision`），服务端通过 `syncScene` 写入当前房间文档；不要绕过 revision 检查或单独维护场景副本。
- 改动场景字段、语义校验规则或 Agent 接口时：字段约束由 Zod 自动生成进技能文档，语义规则要同步增减 `packages/diagram-core/src/validation.ts` 的 `SCENE_RULES`（测试会核对规则目录与校验实现一致），接口要更新 `apps/server/src/agent.ts` 的 `AGENT_ENDPOINTS`；限流数值与适用范围由 `apps/server/src/rateLimit.ts` 的 `RATE_LIMIT_POLICIES` 生成进技能文档，请求体上限由 `apps/server/src/limits.ts` 提供；并视需要更新 `apps/server/skill/SKILL.template.md` 的叙述、`README.md`、`docs/architecture.md` 与 `apps/server/test/server.test.ts`，保持技能文档与实际实现一致。
- 每个非平凡改动先改设计说明/测试（当行为变化时），再实现；完成后跑 `npm run check`。
- Lite 独立桌面版与 Web 全量版采用「同源单码 + 编译期裁剪」：协作专属代码必须收口在 `apps/web/src/platform/` 替换切点与 `IS_LITE` 编译期分支内（注意 Vue `<script setup>` 模板中需在 `<script>` 用 `IS_LITE ? ... : ...` 常量折叠以防字符串残留）；`desktop/` 保持独立于根 npm workspaces，不污染 Web Docker 构建；新增/修改平台差异时务必保证 `npm run check` 中的 `build:lite` 与 `check:lite-bundle` 全绿。
- 提交/推送由任务明确要求时再做；默认不要 force push、不要改 GitHub 仓库设置。
