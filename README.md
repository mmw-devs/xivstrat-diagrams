# 动态站位图（xivstrat-diagrams）

这个仓库做 FFXIV 攻略里的**动态站位图**。一份场景 JSON 描述场地、对象（角色、Boss、标点、危险区、文字），以及每个对象的位置、朝向和显隐如何随时间变化；攻略步骤挂在时间轴上，指向某个时刻。

核心库把场景在任意时刻采样成一帧完整姿态并渲染为 SVG，播放器只决定「现在看哪个时刻」。编辑器负责收集修改并维护场景结构，服务端负责保存场景、实时同步和协调多人的结构操作。多人协作不依赖账号，拿到编辑链接的人就能改场景。

目前已实现：场景格式 v0 与校验、时间采样、SVG 渲染、旧示例播放器、在线编辑器、实时预览页、固定版本播放页、管理页，以及单个 Node 进程提供的 HTTP API + WebSocket 协作 + SQLite 持久化。

## 快速开始

需要 Node 24 或更高版本（服务端使用内置的 `node:sqlite`）。

```bash
npm install

# 终端 1：启动 API + WebSocket 服务（默认 0.0.0.0:8787，数据目录 ./data）
npm run dev:server

# 终端 2：启动 Web 前端开发服务器（Vite，代理 /api 和 /ws 到 8787）
npm run dev
```

打开首页即可编辑双组换位示例。左侧选择素材或场景对象，右侧切换属性、关键帧和步骤。点击底部播放键试播。手机上通过底部导航切换面板。

点击画布上方的「吸附」可对齐到 12 × 12 网格的交点，默认关闭。拖入素材、移动对象或编辑路径时生效。多选时按拖动的对象对齐，其他对象保持相对位置。按住 Alt 可临时自由移动，方向键和属性输入仍可精调。

选中对象后点击「绘制路径」，编辑上一帧到当前帧的移动。若选中首帧，会自动切到第二帧。只有一帧时请先添加关键帧。

- 「加点」可点空白处追加途经点，也可点线段插入。拖动编号点可调整路线，拖动「终」可改变目标位置。点重叠时用画布下方的点数菜单选择。
- 「手绘」会从上一帧的位置出发，按住重画整段，松手确定终点。笔迹会简化为最多含 16 个途经点的折线。
- 选中编号点后可用方向键微调，按 Delete 删除。每次松手后自动写入，Ctrl / ⌘ + Z 可逐次撤销。「完成」或 Esc 退出编辑，点击「试播」查看移动效果。

- 首页只在当前标签页暂存最近一次校验通过的草稿。刷新可以继续，关闭前请用「导出」下载 JSON 或点击「创建协作场景」把当前草稿保存到服务器。
- 「新建」用初始模板创建独立的协作场景。「打开」可粘贴已有链接、输入场景 ID、选择最近记录或导入 JSON。导入时先在浏览器校验，确认后创建新场景。
- 协作页的「分享」提供只读和编辑链接。当前浏览器保存了管理令牌时，也可以在这里获取管理链接。固定版本链接在管理页的版本记录中。

四种链接的用途如下。

| 链接 | 用途 |
| --- | --- |
| `/e/场景ID#编辑令牌` | 编辑页：修改场景、查看在线成员、撤销自己的修改 |
| `/m/场景ID#管理令牌` | 管理页：轮换编辑令牌、删除场景 |
| `/s/场景ID` | 实时预览页：以只读身份连接房间，看到当前草稿 |
| `/v/场景ID/版本号` | 固定版本页：读取某次通过校验的不可变快照 |

令牌保存在创建者浏览器的 localStorage 里；换设备要提前保存管理链接。令牌过期或被轮换后需要重新获取对应链接。

常用命令：

```bash
npm test             # core、editor、server 和 Web 测试
npm run typecheck    # 所有包和应用的类型检查
npm run build        # 构建 apps/web 到 dist
npm run check        # typecheck + test + web 构建
npm start            # 用服务端提供 apps/web/dist（需先 build）
npm run dev:playground  # 旧的示例播放器（加载 examples/swap.scene.json）
```

## 生产运行

不使用 Docker：

```bash
npm run build
PORT=8787 HOST=0.0.0.0 DATA_DIR=/var/lib/xivstrat npm start
```

服务端环境变量：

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

`PORT=9000 docker compose up -d` 可改宿主机端口。镜像内是单个 Node 服务进程，同时提供前端、HTTP API 和 WebSocket；SQLite 数据库与 Yjs 实时文档快照保存在名为 `xivstrat-data` 的卷里，挂在容器的 `/data`。HTTPS 需要在前面的反向代理（如 Caddy/Nginx）终止。

## 目录

| 路径 | 内容 |
| --- | --- |
| `packages/diagram-core/` | 纯 TypeScript 核心：场景 Schema（Zod）、校验、采样、SVG 渲染，无 DOM 依赖 |
| `packages/diagram-editor/` | 场景修改操作、结构性修改的候选场景规划、Yjs 实时文档读写、按来源撤销/重做 |
| `apps/playground/` | 旧的 Vue 3 示例播放器：载入 `examples/swap.scene.json`，播放、时间轴、步骤跳转 |
| `apps/web/` | Vue 3 站点：首页、实时预览页、固定版本页、多人编辑器、管理页 |
| `apps/server/` | Node HTTP + WebSocket 服务：场景 CRUD、结构性操作协调、编辑令牌校验/轮换、实时房间、校验后保存固定版本、SQLite 持久化、Agent 接口与技能文档模板（`apps/server/skill/SKILL.template.md`，接口响应时由代码渲染） |
| `examples/swap.scene.json` | 示例数据：双组换边（示例数据），用于验证校验、采样与跳转 |
| `docs/architecture.md` | 在线协作架构：无账号、链接即编辑凭证、按场景分房间、实时草稿与固定版本、Agent 接入流程 |
| `docs/design.md` | 场景格式与采样/渲染语义 |
| `docs/feasibility.md` | 立项时的可行性评估 |
| `AGENTS.md` | 给后续开发者和代理的工程约定 |

## 在线协作机制

- 编辑页用编辑令牌连接 `/ws/场景ID?edit=令牌`，进入该场景的 Yjs 房间。同一房间的编辑者互相看到修改、显示名和角色。
- 普通修改（拖动、单字段属性、过渡）走 Yjs 做字段级合并；新增/删除对象、新增/删除关键帧、修改关键帧时间、新增/修改/删除步骤等结构性操作，由编辑器的候选场景规划函数先算出结果，再提交服务端在当前最新文档上检查前提并原子应用（`POST /api/scenes/:id/structure`）。前提过期返回冲突，不覆盖别人的修改。
- 服务端在 `SAVE_DELAY_MS` 后把实时文档读回普通场景 JSON，用 `validateScene` 校验；通过且内容变化才写入不可变的已校验版本（`scene_versions`）。校验不通过不生成版本，编辑页会显示具体问题，并支持下载/恢复草稿。
- 实时文档的 Yjs 快照也会落盘，失败会自动重试；空房间在内容落盘且超过 `ROOM_IDLE_MS` 后释放，保存失败时保留房间重试，避免丢数据。
- 只读链接 `/s/场景ID` 只允许读取房间草稿，服务端拒绝其写操作；`/v/场景ID/版本号` 读取数据库中的固定快照，不随后续编辑变化。
- 管理页可以轮换编辑令牌（旧令牌立即失效，已连接编辑者会被断开）或删除场景（关闭房间并删除数据库记录）。管理令牌本身不能轮换。
- 撤销/重做只作用于当前浏览器用户自己的操作，不影响别人。
- 场景、已校验版本、编辑令牌哈希、管理令牌哈希和 Yjs 快照都存在 `DATA_DIR/xivstrat.sqlite` 里。

## 让 Agent 修改场景

编辑页顶栏的「Agent 接入」面板会生成一段接入指令，包含技能文档地址（`/api/agent/skill`）、服务地址、场景 ID、编辑令牌和 Agent JSON 接口地址。把这段指令（或其中的技能文档地址）发给 agent，agent 就能读取技能文档，按其中的说明通过 HTTP 接口读取并修改当前实时草稿，修改会实时出现在已打开的编辑页、预览页和其他协作者那里。

Agent 使用的接口（都以 `Authorization: Bearer <编辑令牌>` 鉴权）：

| 方法与路径 | 用途 |
| --- | --- |
| `GET /api/agent/skill` | 读取技能文档（无需令牌），包含场景 JSON 字段、校验规则与推荐流程 |
| `GET /api/scenes/:id/agent` | 读取实时草稿、`revision` 摘要与校验状态 |
| `PUT /api/scenes/:id/agent` | 提交 `{ baseRevision, scene }`；revision 过期返回 409，场景不合法返回 422 和问题清单 |
| `GET /api/scenes/:id/agent/sample?atMs=` | 用 `sampleScene` 取指定时刻的采样帧 |
| `GET /api/scenes/:id/agent/preview.svg?atMs=` | 用 `renderSceneSvg` 取指定时刻的 SVG 预览 |

请求体上限为 1 MB，超出返回 `413 body_too_large`。Agent 接口与编辑页结构性操作接口使用进程内令牌桶限流：技能文档按来源 IP 计数，读取、采样与预览按场景共用一个桶，写入按场景独立，`POST /api/scenes/:id/structure` 也按场景独立；超限返回 `429 rate_limited`、`Retry-After` 响应头和 `retryAfterSeconds`，请求不会排队执行。默认容量与每秒补充速率由 `apps/server/src/rateLimit.ts` 的 `RATE_LIMIT_POLICIES` 定义，并生成进技能文档的接口表与限流说明。

技能文档遵循单一事实来源：`GET /api/agent/skill` 返回的内容由 `apps/server/skill/SKILL.template.md` 模板与代码生成的部分拼接而成——场景 JSON 结构来自 Zod Schema 生成的 JSON Schema，语义规则来自 `packages/diagram-core/src/validation.ts` 的 `SCENE_RULES`，接口表与示例路径来自 `apps/server/src/agent.ts` 的 `AGENT_ENDPOINTS`，限流数值来自 `apps/server/src/rateLimit.ts` 的 `RATE_LIMIT_POLICIES`，请求体上限来自 `apps/server/src/limits.ts`。字段、规则、接口或限流数值改动后不需要手工同步文档里的这些段落，服务端测试会校验技能文档确实包含这些生成结果。

多个 Agent 与多个浏览器编辑者可以同时处理同一个场景：PUT 的 `baseRevision` 检查与字段级 `syncScene` 写入在服务端同一个事件循环步骤内完成，因此两个同时提交的 Agent 只有一个成功，另一个收到 409 并需重读、合并、再提交；人类通过 WebSocket 的实时修改进入同一个 Yjs 文档，与 Agent 的字段级写入合并，不同字段的改动可以同时保留，同一字段被同时修改时以 Yjs 的合并结果为准。离线编辑的连接恢复后，其增量会直接合并进当前文档，不经过 `baseRevision` 检查；多实例部署（跨进程协调）当前不支持，见「当前限制」。草稿通过校验后，服务端仍会按原有机制延迟保存为固定版本；`GET /api/scenes/:id` 返回的是最近的固定版本，可能滞后于实时草稿。编辑令牌等同于编辑链接里的凭证，轮换编辑令牌会让旧令牌和已分发的 Agent 接入指令立即失效，接入指令只应发给信任的 agent。

## 当前限制

- 单机部署：使用 SQLite 和进程内房间，不支持多实例水平扩展、房间跨进程迁移或 PostgreSQL。
- 没有账号、成员管理、评论、审批；拿到编辑链接即可改，显示名可以随便改。
- 不共享播放进度；编辑页提供试播预览，只读页独立播放。
- 在线状态同步显示名、角色、所在关键帧、选中对象和光标位置；光标与选中框只对同一关键帧的编辑者显示，在线状态不持久化。
- 没有背景素材上传接口，场景里只有 `assetId`/`assetUrl` 引用入口；没有历史版本回滚界面，只列出并打开已校验的固定版本。
- 没有端到端加密；已校验版本和实时文档快照都以可读或标准 Yjs 数据保存。
- 限流只覆盖 Agent 接口与编辑页结构性操作接口，创建/删除场景、版本读取与 WebSocket 未限流；令牌桶是单进程内存状态，服务重启后清零，多实例部署时各自计数；技能文档按来源连接地址计数，不信任 `X-Forwarded-For`。

## 路线图

- [x] 场景格式 v0（Schema + 语义校验）
- [x] 纯函数时间采样 `sampleScene(scene, timeMs)`
- [x] SVG 渲染 `renderSceneSvg(scene, timeMs)`
- [x] 示例播放器（播放 / 时间轴 / 步骤跳转）
- [x] 编辑器（对象与关键帧编辑、拖拽、步骤编辑、撤销重做）
- [x] 场景修改操作模型与 Yjs 实时文档
- [x] 在线协作（无账号、编辑链接、按场景分房间、实时同步、在线成员、结构性操作服务端协调、校验后保存固定版本、固定版本只读页、令牌轮换、删除场景）
- [x] Agent 接入（编辑页接入指令、技能文档、实时草稿读取/写入/采样/预览接口、revision 冲突保护）
- [ ] M11S「星轨链」P1 正式场景（射线、扇形、标点、机制文字；坐标与时间需依据攻略和原图核对，不能编造）
- [ ] 事件与绑定（跟随、锁定目标、判定、消失；锁定位置 = 锁定时刻的采样结果）
- [x] 首页本地编辑、标签页暂存和 JSON 导出
- [ ] 步骤复制等编辑增强
- [x] 对象级在线状态（光标、选中对象、所在关键帧）
- [ ] 背景素材上传
- [ ] 站点接入与构建期数据校验（场景 ↔ 攻略节点映射表、素材 ID 交叉核对）

## 参考

- 可行性评估：`docs/feasibility.md`
- 本仓库是 `xivstrat-site` / `xivstrat-platform` / `xivstrat-content` 之外的独立仓库，通过场景 JSON 与站点对接，不直接修改站点内容。
