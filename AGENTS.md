# AGENTS.md

## 项目是什么

`xivstrat-diagrams` 是 FFXIV 攻略「动态站位图」的独立仓库。它包含：

- `packages/diagram-core`：纯 TypeScript 核心（Zod Schema、语义校验、时间采样、SVG 字符串渲染），不依赖 DOM。
- `apps/playground`：Vue 3 + Vite 的示例播放器，加载 `examples/swap.scene.json`，支持播放、时间轴、步骤跳转。
- `docs/feasibility.md` 是立项时的可行性评估；`docs/design.md` 是当前格式与实现决策的唯一说明。

一份场景 JSON 描述场地、对象、关键帧与过渡，`sampleScene(scene, timeMs)` 返回该时刻每个对象的姿态，`renderSceneSvg(scene, timeMs)` 输出 SVG。攻略步骤独立指向时间轴上的时刻。播放器、编辑器（未实现）、站点（未接入）都只能通过这个时间入口取画面。

## 命令

```bash
npm install
npm run dev        # 播放器开发服务器
npm test           # node --import tsx --test packages/diagram-core/test/*.test.ts
npm run typecheck  # tsc core + vue-tsc playground
npm run build      # 构建播放器
npm run check      # typecheck + test + build，提交前必须通过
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
- 每个非平凡改动先改设计说明/测试（当行为变化时），再实现；完成后跑 `npm run check`。
- 提交/推送由任务明确要求时再做；默认不要 force push、不要改 GitHub 仓库设置。
