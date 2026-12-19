# 动态站位图（xivstrat-diagrams）

这个仓库做 FFXIV 攻略里的**动态站位图**：一份场景 JSON 描述场地、对象（角色、Boss、标点、危险区、文字）以及对象的姿态如何随时间变化；攻略步骤挂在时间轴上，指向某个时刻。核心库把场景在任意时刻采样成一帧完整姿态并渲染成 SVG，播放器只决定「现在看哪个时刻」。编辑器修改场景，服务端保存场景并让多人通过链接实时协作。

当前已实现：场景格式 v0、校验、时间采样、SVG 渲染、示例播放器、在线编辑器、只读观看页、管理页，以及单个 Node 进程提供的 HTTP API + WebSocket 实时协作 + SQLite 持久化。**没有账号系统**，编辑能力由编辑链接里的随机令牌决定。

## 快速开始

需要 Node 24 或更高版本（服务端使用 Node 内置的 `node:sqlite`）。

```bash
npm install

# 终端 1：启动 API + WebSocket 服务（默认 127.0.0.1:8787，数据目录 ./data）
npm run dev:server

# 终端 2：启动 Web 前端开发服务器（Vite，代理 /api 和 /ws 到 8787）
npm run dev
```

打开前端地址创建场景。创建后会得到编辑链接 `/e/场景ID#编辑令牌` 和管理链接 `/m/场景ID#管理令牌`，另有实时预览链接 `/s/场景ID`、固定版本链接 `/v/场景ID/版本号`。编辑令牌和管理令牌保存在创建者浏览器的 localStorage 里；换设备要保存好管理链接。

常用命令：

```bash
npm test             # core、editor、server 测试
npm run typecheck    # 所有包和应用的类型检查
npm run build        # 构建 apps/web 到 dist
npm run check        # typecheck + test + web 构建
npm start            # 用服务端提供 apps/web/dist（需先 build）
npm run dev:playground  # 旧的示例播放器（加载 examples/swap.scene.json）
```

生产运行（不使用 Docker）：

```bash
npm run build
PORT=8787 HOST=0.0.0.0 DATA_DIR=/var/lib/xivstrat npm start
```

服务端环境变量：`PORT`（默认 8787）、`HOST`（默认 0.0.0.0）、`DATA_DIR`（默认 ./data）、`SAVE_DELAY_MS`（默认 1500，实时内容落盘与生成已校验版本前的延迟）、`ROOM_IDLE_MS`（默认 30000，空房间在落盘后释放的等待时间，0 表示不自动释放）、`WEB_ROOT`（前端构建产物目录）。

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
| `packages/diagram-editor/` | 场景修改操作、Yjs 实时文档读写、按来源撤销/重做 |
| `apps/playground/` | 旧的 Vue 3 示例播放器：载入 `examples/swap.scene.json`，播放、时间轴、步骤跳转 |
| `apps/web/` | Vue 3 站点：首页、只读观看页、多人编辑器、管理页 |
| `apps/server/` | Node HTTP + WebSocket 服务：场景 CRUD、结构性操作协调、编辑令牌校验/轮换、实时房间、校验后保存固定版本、SQLite 持久化 |
| `examples/swap.scene.json` | 示例数据：双组换边（示例数据），用来验证校验、采样与跳转 |
| `docs/architecture.md` | 在线协作架构：无账号、链接即编辑凭证、按场景分房间、实时草稿与固定版本 |
| `docs/design.md` | 场景格式与采样/渲染语义 |
| `docs/feasibility.md` | 立项时的可行性评估 |
| `AGENTS.md` | 给后续开发者和代理的工程约定 |

## 在线协作怎么工作

- 编辑页通过编辑令牌验证身份，连上 `/ws/场景ID?edit=令牌` 进入该场景的 Yjs 房间；同一个房间里的编辑者看到互相的修改（Yjs 自动合并字段级修改），并看到在线成员的名字和角色。
- 普通修改（拖动、单字段属性、过渡）走 Yjs；新增/删除对象、关键帧、步骤等结构性操作由编辑器先算好完整结果，再交给服务端在当前最新文档上检查预期前提并原子应用（`POST /api/scenes/:id/structure`）。前提过期返回冲突，不覆盖别人的时间点。
- 只读链接 `/s/场景ID` 连同一个房间的只读连接，实时看到当前草稿，但服务端拒绝其写操作。固定版本 `/v/场景ID/版本号` 读取数据库里某次通过校验的快照，不随编辑变化。
- 每次修改先改浏览器里的 Yjs 文档，界面立即更新；服务端在 `SAVE_DELAY_MS` 后把实时文档读回普通场景 JSON 并用 `validateScene` 校验，同时把 Yjs 快照落盘（失败会自动重试并在房间空闲后检查）。校验通过且内容变化时才写入一个不可变的已校验版本（`scene_versions`）；校验不通过只保留实时状态，不生成版本，编辑页提示问题并提供草稿下载/恢复。
- 无人连接超过 30 秒（`ROOM_IDLE_MS`）且内容已落盘后释放内存房间；有未落盘修改时先保存/重试，失败则保留房间不丢数据。
- 管理链接可以轮换编辑令牌（旧令牌立即失效，已连接的编辑者会被断开）或删除场景（关闭房间并删除数据库记录）。管理令牌本身不能轮换。
- 撤销/重做只撤销当前浏览器用户自己的操作，不会撤销别人的修改。
- 场景、已校验版本、编辑令牌哈希、管理令牌哈希和 Yjs 快照存在单个 SQLite 文件 `DATA_DIR/xivstrat.sqlite` 里。

## 当前限制

- 单机部署：使用 SQLite 和进程内房间，不支持多实例水平扩展、房间跨进程迁移或 PostgreSQL。
- 没有账号、成员管理、评论、审批；拿到编辑链接即可改，显示名可以随便改。
- 不共享播放进度；编辑页只显示选中关键帧的静态画面，播放在只读页里进行。
- 在线状态只同步显示名和角色，不包含光标位置或选中对象。
- 没有背景素材上传接口，场景里只有 `assetId`/`assetUrl` 引用入口；没有历史版本回滚界面，只列出并打开已校验的固定版本。
- 没有端到端加密；已校验版本和实时文档快照都以可读或标准 Yjs 数据保存。

## 路线图

- [x] 场景格式 v0（Schema + 语义校验）
- [x] 纯函数时间采样 `sampleScene(scene, timeMs)`
- [x] SVG 渲染 `renderSceneSvg(scene, timeMs)`
- [x] 示例播放器（播放 / 时间轴 / 步骤跳转）
- [x] 编辑器（对象与关键帧编辑、拖拽、步骤编辑、撤销重做）
- [x] 场景修改操作模型与 Yjs 实时文档
- [x] 在线协作（无账号、编辑链接、按场景分房间、实时同步、在线成员、结构性操作服务端协调、校验后保存固定版本、固定版本只读页、令牌轮换、删除场景）
- [ ] M11S「星轨链」P1 正式场景（射线、扇形、标点、机制文字；坐标与时间需依据攻略和原图核对，不能编造）
- [ ] 事件与绑定（跟随、锁定目标、判定、消失；锁定位置 = 锁定时刻的采样结果）
- [ ] 步骤复制等编辑增强、本地 JSON 导出
- [ ] 背景素材上传与对象级在线状态（光标、选中对象）
- [ ] 站点接入与构建期数据校验（场景 ↔ 攻略节点映射表、素材 ID 交叉核对）

## 参考

- 可行性评估：`docs/feasibility.md`
- 本仓库是 `xivstrat-site` / `xivstrat-platform` / `xivstrat-content` 之外的独立仓库，通过场景 JSON 与站点对接，不直接修改站点内容。
