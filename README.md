# XivStrat Diagrams

面向《最终幻想 XIV》攻略的动态站位图：场景编辑 · 实时协作 · 浏览器导出。

**XivStrat Diagrams** 是面向《最终幻想 XIV》攻略的独立项目，用来制作可播放、可分享的动态站位图。一份场景 JSON 由场地、对象（角色、文字与范围图元）、关键帧和过渡组成：关键帧记录某个时刻各对象的位置、朝向与显隐，过渡决定相邻关键帧之间如何变化；攻略步骤挂在时间轴的具体时刻。浏览器编辑器把修改写入多人共享的实时文档，Node 服务端把通过校验的草稿保存为固定版本，也向 Agent 提供读写当前草稿的 JSON 接口。纯 TypeScript 核心负责校验场景、在任意时刻采样对象姿态并渲染 SVG，播放器、编辑页、预览页与导出功能都通过同一个时间采样入口取画面。

> [!NOTE]
> 示例场景中的坐标和时间仅用于演示（示例数据）；正式场景的坐标、时间与标点需依据攻略或原图核对。

## 功能特性

- **时间轴驱动的场景**：关键帧、过渡与攻略步骤共用一条时间轴；支持 `hold`、`cut`、`linear` 与 `via` 过渡，`via` 路径可使用折线或向心 Catmull-Rom 平滑曲线，并配置缓动。
- **浏览器编辑器**：可拖动的浮动面板、统一时间轴、画布路径编辑、对象分组 / 锁定 / 显隐、12 × 12 网格吸附、快捷操作与右键菜单。
- **范围图元与素材**：19 种范围图元、12 色预设、透明度与空心样式；素材面板提供 6 类常用素材，并支持按名称或别名搜索。
- **实时协作**：无账号编辑链接；普通修改通过 Yjs 实时同步，结构性操作由服务端统一协调；通过校验的修改保存为不可变固定版本。
- **导出与分享**：在浏览器内导出 GIF、PNG 和 JSON；提供编辑、管理、实时预览与固定版本四类链接。
- **Agent 接入**：编辑页可生成接入指令，Agent 通过技能文档和 HTTP JSON 接口读取、修改、采样并预览当前实时草稿。
- **Lite 独立桌面版（Windows / macOS）**：与 Web 全量版同源单码构建，编译期剔除全部协作模块，通过极薄 Tauri v2 壳提供全操作撤销/重做、本地文件工作流、`.xivstrat.json` 文件关联与本地场地背景图支持；详见 [docs/desktop.md](docs/desktop.md)。

## 快速开始

需要 Node.js 24 或更高版本（服务端使用内置的 `node:sqlite`），包管理使用 npm workspaces。

```bash
npm install

# 终端 1：API + WebSocket 服务（默认 0.0.0.0:8787，数据目录 ./data）
npm run dev:server

# 终端 2：Web 站点（Vite，默认 http://localhost:5173，代理 /api 与 /ws 到 8787）
npm run dev
```

打开 <http://localhost:5173/> 即可进入首页，使用示例场景（示例数据）开始编辑。另有一个独立的示例播放器：

```bash
npm run dev:playground  # 加载 examples/swap.scene.json
```

仓库附带两个场景：

| 文件 | 说明 |
| --- | --- |
| `examples/swap.scene.json` | 双组换位（示例数据），用于验证校验、采样、跳转与示例播放器 |
| `examples/m5s-p2-disco-infernal.scene.json` | M5S P2「激热跳舞街」聚光灯（顺时针）场景 |

## StratBoard Lite 桌面版（Windows / macOS）

**StratBoard Lite** 是与 Web 全量版同源构建的离线单人桌面编辑器，完整保留画布、素材、范围图元、时间轴、路径编辑、快捷键与 PNG / GIF / JSON 导出能力，并在编译期剔除实时协作、WebSocket 房间、Agent 接口与管理页模块：

- **全操作撤销 / 重做**：单人模式下结构性操作（增删对象、关键帧、步骤与调整帧时间）同样支持逐步 `Ctrl/⌘+Z` 撤回。
- **本地文件工作流**：支持 `Ctrl/⌘+N` 新建、`O` 打开、`S` 保存、`Shift+S` 另存为、`E` 导出；支持未保存关闭确认、最近打开文件、崩溃自动恢复草稿与拖入 `.json` 打开。
- **文件关联与格式互通**：主关联扩展名为 `.xivstrat.json`，同时兼容普通 `.json`，与 Web 版使用完全一致的 `diagram/0.2` 场景结构。
- **本地场地背景图**：支持选择或拖入本地 PNG / WebP / JPG 图片（≤ 10 MB）；含 `local:*` 背景的场景导入 Web 版或其他设备时会自动回退为默认底图。

### 下载与安装

前往 [Releases](https://github.com/mmw-devs/xivstrat-diagrams/releases) 下载最新 `desktop-v*` 版本对应的安装包：

| 平台 | 安装包 | 安装方式 |
| --- | --- | --- |
| macOS（Apple Silicon） | `StratBoard Lite_*_aarch64.dmg` | 打开后将 `StratBoard Lite` 拖入「应用程序」 |
| macOS（Intel） | `StratBoard Lite_*_x64.dmg` | 打开后将 `StratBoard Lite` 拖入「应用程序」 |
| Windows（64 位） | `StratBoard Lite_*_x64-setup.exe` | NSIS 当前用户安装（推荐） |
| Windows（64 位） | `StratBoard Lite_*_x64_*.msi` | MSI 安装包（需 WebView2 Runtime，Win10/11 通常已预装） |

### 首次运行说明（未签名安装包）

当前阶段产物为未签名安装包，首次启动如遇系统安全提示，按如下方式放行即可：

- **macOS**：在「系统设置 → 隐私与安全性」中点击「仍要打开」，或在终端执行：

  ```bash
  xattr -cr "/Applications/StratBoard Lite.app"
  ```

- **Windows**：SmartScreen 提示「未知发布者」时，点击「更多信息 → 仍要运行」。

### 从源码构建

需要 Node.js >= 24、Rust stable 工具链及对应平台构建依赖（macOS：Xcode Command Line Tools；Windows：MSVC Build Tools 与 WebView2 Runtime）：

```bash
npm install
npm --prefix desktop install
npm run build:desktop
```

架构说明、签名配置与发版流程详见 [docs/desktop.md](docs/desktop.md)。

## 使用方式

### 编辑场景

- **首页草稿**：首页只在当前标签页保存最近一次通过校验的草稿，刷新可以继续。关闭前请用「导出」保存 JSON，或点击「创建协作场景」把当前草稿保存到服务器。
- **新建与打开**：「新建」用初始模板创建独立场景；「打开」支持粘贴链接或场景 ID、选择最近记录，以及导入 JSON（导入前在浏览器内校验）。
- **画布与素材**：左侧素材面板有常用职能、小队编号、场地标点、敌人与标记、基础范围、机制范围 6 类，可拖入画布；右侧管理图层、分组、锁定与显隐，选中对象时显示属性卡片。场地设置可切换网格、填写背景素材路径或完整 URL 并设置比例尺。
- **时间轴与步骤**：底部统一时间轴同时排列关键帧、步骤和过渡帧。点「步骤」会创建关键帧并绑定步骤，点「过渡帧」只创建动画关键帧；在关键帧时间附近（100 ms 内）修改对象状态会吸附到已有帧，较远则自动插入过渡帧。
- **路径编辑**：选中对象后点「绘制路径」，编辑上一帧到当前帧的移动；支持加点、手绘、折线与平滑曲线，以及匀速、缓入、缓出、缓入出速度曲线。每次松手后自动写入，可逐步撤销。
- **画布与布局**：工具条提供吸附（`Shift + G`）、尾迹、网格、缩放与专注模式；素材、对象、工具条和时间轴面板可拖动并双击复位，其中素材与对象面板可折叠。窄屏用底部导航切换面板。
- **快捷操作**：右键菜单覆盖对象、画布、时间轴与路径编辑；完整快捷键可在编辑页按 `?` 或点击顶栏「操作指南」查看。

### 导出

编辑页顶栏和只读预览 / 固定版本页都可以导出：

- **GIF**：可选导出范围（全程或自定义起止节点）、宽度、帧率、播放倍速、末尾停顿、运动尾迹、辅助网格，以及是否显示步骤标题与进度条。
- **PNG**：可快速跳到步骤 / 关键帧，或用滑块选择精确时刻，并设置宽度、尾迹、网格与步骤标题 / 进度条。
- **JSON**：下载完整场景文件，便于备份或迁移。

导出在浏览器内用离屏 Canvas 合成三层画面，不经过服务端接口。场景时长为 0（只有一个关键帧）时会自动切换为 PNG，并提示无法生成动图。

### 分享与协作

编辑页的「分享」提供只读与编辑链接；当前浏览器保存了管理令牌时，也可以获取管理链接。固定版本链接在管理页的版本记录中。四种链接如下：

| 链接 | 用途 |
| --- | --- |
| `/e/场景ID#编辑令牌` | 编辑页：修改场景、查看在线成员、撤销自己的修改 |
| `/m/场景ID#管理令牌` | 管理页：轮换编辑令牌、删除场景 |
| `/s/场景ID` | 实时预览页：以只读身份连接房间，看到当前草稿 |
| `/v/场景ID/版本号` | 固定版本页：读取某次通过校验的不可变快照 |

令牌保存在创建者浏览器的 localStorage 中；换设备前请提前保存管理链接。令牌过期或被轮换后，需要重新获取对应链接。管理令牌本身不能轮换；管理页可以轮换编辑令牌（旧令牌立即失效，已连接的编辑者会被断开）或删除场景。

同一房间的编辑者通过 Yjs 实时同步修改、显示名、角色、所在关键帧、选中对象和光标位置；光标、光标尾迹与选中框只对同一关键帧的编辑者显示。时间轴关键帧会标出各协作者所在帧并支持点击跳转；画布工具条与分享面板支持开关协作者光标尾迹。普通修改（拖动、单字段属性、过渡）按字段合并；新增 / 删除对象、关键帧、步骤以及修改关键帧时间等结构性操作，会先在本地生成候选场景，再提交 `POST /api/scenes/:id/structure`，由服务端基于当前最新文档检查前提并原子应用，前提过期会返回冲突。撤销 / 重做只作用于当前浏览器用户自己的操作。

服务端在 `SAVE_DELAY_MS` 后读回实时文档并校验；通过且内容有变化才写入不可变的固定版本（`scene_versions`）。校验失败时会显示具体问题，并允许下载或恢复草稿。只读链接 `/s/场景ID` 不能写入，固定版本链接读取数据库快照。场景、已校验版本、编辑令牌与管理令牌哈希以及 Yjs 快照都保存在 `DATA_DIR` 下。

## 场景格式

场景格式版本为 `diagram/0.2`，核心概念如下：

| 概念 | 作用 |
| --- | --- |
| 场地（`arena`） | 逻辑坐标、尺寸、比例尺 `metersPerUnit`，以及可选的背景素材 `background.assetId` |
| 对象（`objects`） | `actor`（角色、敌人、标点）、`label`（文字）与 `shape`（范围图元）三类 |
| 关键帧（`keyframes`） | 记录每个对象在 `atMs` 时刻的位置、朝向和显隐 |
| 过渡（`transitions`） | 在相邻关键帧之间按对象生效，模式有 `hold`、`cut`、`linear`、`via` |
| 步骤（`steps`） | 指向时间轴上某个时刻的攻略说明，不要求与关键帧一一对应 |

所有界面都只通过 `sampleScene` 与 `renderSceneSvg` 读取某一时刻的画面，不自行做插值：

```ts
import { parseScene, sampleScene, renderSceneSvg } from "@xivstrat/diagram-core";

const scene = parseScene(sceneJson);       // 结构与语义校验
const frame = sampleScene(scene, 1200);    // 指定时刻的姿态
const svg = renderSceneSvg(scene, 1200);   // 同一时刻的 SVG
```

完整字段、采样规则与编辑语义见 [docs/design.md](docs/design.md)。

## 项目结构

仓库是 npm workspaces 项目：

| 路径 | 内容 |
| --- | --- |
| `packages/diagram-core/` | 纯 TypeScript 核心：Zod Schema、校验、时间与轨迹采样、SVG 渲染，以及范围图元预设（`shapePresets`）；不依赖 DOM |
| `packages/diagram-editor/` | 场景修改操作、结构性修改的候选场景规划、Yjs 实时文档读写（含字段级 `syncScene`）、按来源撤销 / 重做 |
| `apps/web/` | Vue 3 站点：首页本地编辑、编辑页（浮动面板、统一时间轴、素材面板、导出）、实时预览页、固定版本页与管理页；`src/canvas/` 存放三层画布共享代码 |
| `apps/server/` | Node HTTP + WebSocket 服务：场景 CRUD、结构性操作协调、令牌校验与轮换、实时房间、固定版本保存、SQLite 持久化、Agent 接口与技能文档模板 |
| `apps/playground/` | 独立的 Vue 3 示例播放器：加载 `examples/swap.scene.json`，支持播放、时间轴与步骤跳转 |
| `desktop/` | StratBoard Lite 极薄 Tauri v2 桌面壳（独立于根 workspaces，打包 `apps/web/dist-lite`） |
| `examples/` | 示例场景文件 |
| `docs/` | 格式与实现说明、协作架构、Lite 桌面版说明、立项可行性评估 |
| `AGENTS.md` | 工程约定与 Agent 修改注意事项 |

依赖方向为 `apps → packages`；`diagram-core` 不引入 DOM 依赖，界面不应自行实现时间插值。

## Agent 接入

编辑页顶栏的「Agent 接入」面板会生成一段可直接发给 Agent 的接入指令，包含技能文档地址（`/api/agent/skill`）、服务地址、场景 ID、编辑令牌和接口地址。Agent 读取技能文档后，可按其中的说明通过 HTTP 接口读取并修改当前实时草稿，修改会实时出现在已打开的编辑页、预览页和其他协作者那里。

除技能文档外，以下接口都需要 `Authorization: Bearer <编辑令牌>` 鉴权：

| 方法与路径 | 用途 |
| --- | --- |
| `GET /api/agent/skill` | 读取技能文档（无需令牌），包含场景 JSON 字段、校验规则与推荐流程 |
| `GET /api/scenes/:id/agent` | 读取实时草稿、`revision` 摘要与校验状态 |
| `PUT /api/scenes/:id/agent` | 提交 `{ baseRevision, scene }`；revision 过期返回 409，场景不合法返回 422 和问题清单 |
| `GET /api/scenes/:id/agent/sample?atMs=` | 用 `sampleScene` 取指定时刻的采样帧 |
| `GET /api/scenes/:id/agent/preview.svg?atMs=` | 用 `renderSceneSvg` 取指定时刻的 SVG 预览 |

- 请求体上限 1 MB，超出返回 `413 body_too_large`。Agent 接口与编辑页结构性操作接口使用进程内令牌桶限流：技能文档按来源连接地址计数，读取、采样与预览按场景共用一个桶，写入按场景独立，`POST /api/scenes/:id/structure` 也按场景独立；超限返回 `429 rate_limited`、`Retry-After` 响应头和 `retryAfterSeconds`，请求不会排队执行。
- 多个 Agent 同时提交时，`baseRevision` 检查与字段级 `syncScene` 写入在同一服务端事件循环步骤内完成，因此只有一个成功，另一个收到 409 并需要重读、合并、再提交；人类通过 WebSocket 的实时修改与 Agent 的字段级写入合并，不同字段可以同时保留。离线编辑重连后的增量不经过 `baseRevision` 检查。草稿通过校验后，服务端延迟保存为固定版本；`GET /api/scenes/:id` 返回的是最近一次固定版本，可能滞后于实时草稿。
- 技能文档遵循单一事实来源：它由模板 [`apps/server/skill/SKILL.template.md`](apps/server/skill/SKILL.template.md) 与代码生成的部分拼接而成，场景结构来自 Zod Schema，语义规则来自 `packages/diagram-core/src/validation.ts` 的 `SCENE_RULES`，接口表来自 `apps/server/src/agent.ts` 的 `AGENT_ENDPOINTS`，限流数值来自 `apps/server/src/rateLimit.ts` 的 `RATE_LIMIT_POLICIES`，请求体上限来自 `apps/server/src/limits.ts`。修改这些代码时，技能文档的对应段落会自动更新；服务端测试会校验生成内容。
- 编辑令牌等同于编辑链接中的凭证，轮换后旧令牌和已分发的 Agent 接入指令立即失效；接入指令只应发给信任的 Agent。多实例部署与跨进程协调当前不支持，见「当前限制」。

## 部署

不使用 Docker 时，先构建 Web 再启动服务端：

```bash
npm run build
PORT=8787 HOST=0.0.0.0 DATA_DIR=/var/lib/xivstrat npm start
```

`npm start` 由同一个 Node 进程同时提供 `apps/web/dist`、HTTP API 和 WebSocket。

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8787` | HTTP 与 WebSocket 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `DATA_DIR` | `./data` | SQLite 数据库与 Yjs 实时文档快照目录 |
| `SAVE_DELAY_MS` | `1500` | 修改后延迟多久把实时文档校验并保存为固定版本 |
| `ROOM_IDLE_MS` | `30000` | 空房间在落盘后等待多久释放，`0` 表示不自动释放 |
| `WEB_ROOT` | 内置的 `apps/web/dist` | 覆盖前端构建产物目录 |

### Docker

```bash
docker compose up -d --build   # 默认映射到 http://localhost:8080
docker compose down
```

`PORT=9000 docker compose up -d` 可修改宿主机端口。镜像内是单个 Node 服务进程，同时提供前端、HTTP API 和 WebSocket；SQLite 数据库与 Yjs 实时文档快照保存在名为 `xivstrat-data` 的卷里，挂载到容器的 `/data`。HTTPS 需要在前面由反向代理（如 Caddy 或 Nginx）终止。

## 开发

测试与类型检查可在本地直接运行：

| 命令 | 用途 |
| --- | --- |
| `npm test` | 运行 core、editor、server 与 Web 测试 |
| `npm run typecheck` | 所有包和应用的类型检查 |
| `npm run build` | 构建 Web 站点到 `dist` |
| `npm run dev:lite` | 启动 Lite 无协作前端开发服务器 |
| `npm run build:lite` | 构建 Lite 无协作前端到 `dist-lite` |
| `npm run check:lite-bundle` | 校验 `dist-lite` 产物不包含协作代码 |
| `npm run dev:desktop` | 启动 Tauri v2 桌面开发窗口（需安装 Rust 与 `npm --prefix desktop install`） |
| `npm run build:desktop` | 构建当前平台的 StratBoard Lite 安装包 |
| `npm run check` | typecheck + test + Web 构建 + Lite 构建 + Lite 产物洁净度校验，提交前运行 |
| `npm start` | 由服务端提供 `apps/web/dist`（需先构建） |

CI 在 `.github/workflows/ci.yml` 中使用 Node 24 执行 `npm ci` 与 `npm run check`。测试使用 `node:test` 和 `node:assert/strict`，位于 `packages/*/test/`、`apps/server/test/` 与 `apps/web/test/`。

## 当前限制

- 单机部署：使用 SQLite 与进程内房间，不支持多实例水平扩展、房间跨进程迁移或 PostgreSQL。
- 没有账号、成员管理、评论或审批；拿到编辑链接即可修改，显示名可以随意改。
- 不共享播放进度；编辑页提供试播预览，只读页独立播放。
- 在线状态同步显示名、角色、所在关键帧、选中对象和光标位置；光标、光标尾迹与选中框只对同一关键帧的编辑者显示，在线状态不持久化。
- 没有背景素材上传或管理界面；场地设置里可以填写背景素材路径或完整 URL（保存为 `arena.background.assetId`，渲染时由调用方解析），也没有历史版本回滚界面，只列出并打开已校验的固定版本。
- 没有端到端加密；固定版本与实时文档快照以可读或标准 Yjs 数据保存。
- 限流只覆盖 Agent 接口与编辑页结构性操作接口，创建 / 删除场景、版本读取与 WebSocket 未限流；令牌桶是单进程内存状态，服务重启后清零，多实例部署时各自计数；技能文档按来源连接地址计数，不信任 `X-Forwarded-For`。

## 文档

| 文档 | 内容 |
| --- | --- |
| [docs/design.md](docs/design.md) | 场景格式、采样、渲染、编辑语义与未做事项 |
| [docs/architecture.md](docs/architecture.md) | 在线协作与 Agent 接入架构 |
| [docs/desktop.md](docs/desktop.md) | StratBoard Lite 独立桌面版架构、开发、构建与签名发布说明 |
| [docs/feasibility.md](docs/feasibility.md) | 立项时的可行性评估 |
| [AGENTS.md](AGENTS.md) | 工程约定与各模块修改要求 |
| [apps/server/skill/SKILL.template.md](apps/server/skill/SKILL.template.md) | Agent 技能文档模板（`/api/agent/skill` 在请求时用代码生成的内容渲染） |

## 参与贡献

- 开始修改前先阅读 [AGENTS.md](AGENTS.md)，了解项目约定和各模块职责。
- 改动场景字段、语义校验或 Agent 接口时，同步更新 Schema / 校验实现、`SCENE_RULES` / `AGENT_ENDPOINTS`、技能文档叙述、设计文档、README 与测试。
- 提交前运行 `npm run check`，确保类型检查、测试和 Web 构建全部通过。
- 文档、注释和提交信息使用中文，代码标识符使用英文。
- 问题与建议请提交到 [Issues](https://github.com/mmw-devs/xivstrat-diagrams/issues)。
