# 动态站位图（xivstrat-diagrams）

这个仓库做 FFXIV 攻略里的**动态站位图**。一份场景 JSON 描述一块场地、场地里的对象（角色、Boss、标点、危险区、文字），以及这些对象的姿态如何随时间变化；攻略步骤单独挂在时间轴上，只指向一个时刻。核心库 `@xivstrat/diagram-core` 把场景在任意时刻采样成一帧完整姿态，并渲染成 SVG 字符串；播放器只决定「现在看哪个时刻」，然后显示这一帧。编辑器（尚未实现）以后负责修改场景 JSON，站点（尚未接入）以后负责存放和展示场景。

当前仓库是初始骨架：场景格式 v0、校验、时间采样、SVG 渲染、单元测试和一个可运行的示例播放器。它验证的是「换边」这个旧样例，**不是** M11S 星轨链的正式图；格式也不是旧原型 `swap-demo/1` 的兼容扩展。

## 快速开始

需要 Node 24 或更高版本。

```bash
npm install
npm run dev        # 打开示例播放器（Vite 开发服务器）
npm test           # 运行 diagram-core 单元测试
npm run check      # 类型检查 + 测试 + 播放器构建
```

### Docker

```bash
docker compose up -d --build   # 默认映射到 http://localhost:8080
docker compose down
```

端口用环境变量 `PORT` 修改，例如 `PORT=9000 docker compose up -d`。当前镜像只包含静态播放器；服务端、数据库和在线协作完成后，`compose.yaml` 会扩展为完整服务的部署方式。

## 目录

| 路径 | 内容 |
| --- | --- |
| `packages/diagram-core/` | 纯 TypeScript 核心：场景 Schema（Zod）、校验、采样、SVG 渲染，无 DOM 依赖 |
| `apps/playground/` | Vue 3 + Vite 的示例播放器：载入 `examples/swap.scene.json`，支持播放、拖动时间轴、按步骤跳转 |
| `examples/swap.scene.json` | 示例数据：双组换边，移植自旧原型，用来验证校验、采样与跳转 |
| `docs/feasibility.md` | 立项时的可行性评估：目标、约束、数据模型草案、里程碑与风险 |
| `docs/design.md` | 当前实现的架构与格式决策（世界模型、过渡语义、取舍、未做事项） |
| `docs/architecture.md` | 目标形态与在线协作架构：无账号、链接即编辑凭证、按场景分房间、服务端保存正式版本 |
| `AGENTS.md` | 给后续开发者和代理的工程约定 |

## 核心概念

- **场地（arena）**：逻辑坐标系，原点在左上角，x 向右、y 向下，尺寸为 `width × height`。所有坐标都在这个坐标系里，和屏幕上实际显示多大无关。
- **对象（object）**：场景里要画的东西。`actor` 是角色 / Boss / 标点 / 点标记，`label` 是固定文字，`shape` 是受控图元（`circle` 圆、`ring` 环、`sector` 扇形、`line` 矩形线，线可以带箭头）。几何尺寸写在对象定义上，不随时间变。
- **姿态（state）**：某个对象在某个时刻的 `x`、`y`、朝向 `rotation`、是否可见 `visible`。`rotation` 以正上方为 0，顺时针为正，单位是度。
- **关键帧（keyframe）**：时间点 + 该点需要表态的对象姿态。没写到的对象沿用上一帧的姿态；第一帧必须写全所有对象。
- **过渡（transition）**：声明在**目标关键帧**上，只描述对象从上一关键帧到本关键帧之间的运动，有 `hold`（整段保持，到最后直接出现）、`cut`（整段直接显示目标姿态）、`linear`（匀速直线）、`via`（沿途经点折线匀速）。不声明时默认 `hold`。起止时间可以收窄到区间内部。
- **步骤（step）**：给人看的攻略步骤，有 `id`、标题、说明和 `atMs`。步骤和关键帧不要求一一对应；点一个步骤就是把采样时间设到 `atMs`，直接得到那一刻的画面，不会从上一帧生成过渡。

完整的字段定义、校验规则与语义细节见 `docs/design.md`。

## 路线图

- [x] 场景格式 v0（Schema + 语义校验）
- [x] 纯函数时间采样 `sampleScene(scene, timeMs)`
- [x] SVG 渲染 `renderSceneSvg(scene, timeMs)`
- [x] 示例播放器（播放 / 时间轴 / 步骤跳转）
- [ ] M11S「星轨链」P1 正式场景（射线、扇形、标点、机制文字；坐标与时间需依据攻略和原图核对，不能编造）
- [ ] 事件与绑定（跟随、锁定目标、判定、消失；锁定位置 = 锁定时刻的采样结果）
- [ ] 编辑器（选对象、拖拽、改步骤、复制步骤保留 ID、只改当前帧）
- [ ] 修改操作模型（纯函数、撤销重做、引用关系维护）
- [ ] 在线协作（无账号、编辑链接、按场景分房间、实时同步、在线状态、服务端保存正式版本）
- [ ] 站点接入与构建期数据校验（场景 ↔ 攻略节点映射表、素材 ID 交叉核对）
- [ ] 素材登记与背景图渲染（核心已预留 `arena.background.assetId` 与 `assetUrl` 解析入口）

## 参考

- 可行性评估：`docs/feasibility.md`
- 本仓库是 `xivstrat-site` / `xivstrat-platform` / `xivstrat-content` 之外的独立仓库，通过场景 JSON 与站点对接，不直接修改站点内容。
