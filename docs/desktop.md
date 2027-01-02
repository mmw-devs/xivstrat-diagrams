# StratBoard Lite 桌面版

StratBoard Lite 是基于 **XivStrat Diagrams** 同源单码构建的独立桌面编辑器，面向需要离线、单人本地文件工作流的 Windows 与 macOS 用户。它完整剔除了实时协作、WebSocket 房间、Agent 接口与管理页依赖，安装包小巧轻快。

## 架构设计：同源单码 + 编译期裁剪 + 极薄原生壳

为了确保 Web Docker 全量版作为主干持续演进的同时，Lite 版拥有**最高同步效率、最高功能留存与最低维护成本**，本项目不维护长期分叉的 Git 分支，也不复制两套编辑器 UI：

- **`apps/web/`（唯一前端真相源）**：所有画布、素材、图元、路径、时间轴、导出与快捷键改动自动同时生效于 Web 全量版与 Lite 桌面版。
- **`apps/web/src/platform/`（唯一差异收口）**：通过编译期常量 `__XIVSTRAT_LITE__`（`IS_LITE`）与 Vite `--mode lite` 精确替换 5 个切点文件，打包产物输出至 `apps/web/dist-lite/`（与 Web Docker 的 `apps/web/dist/` 完全隔离）。
- **`desktop/`（极薄 Tauri v2 原生壳）**：独立于根目录 npm workspaces 之外，不影响 Web Docker 镜像与主 `npm ci`。仅提供原生文件对话框/读写、原生菜单、未保存关闭确认、单实例、`.xivstrat.json` 文件关联、本地背景图落盘与无 CORS 远程图片代理。

```text
apps/web/dist/        ← Web Docker 全量版（默认 npm run build）
apps/web/dist-lite/   ← Lite 前端产物（npm run build:lite）
desktop/src-tauri/    ← Tauri v2 原生壳，直接打包 dist-lite/
```

## Lite 版特性与边界

- **全操作撤销 / 重做**：单人模式下结构性操作（增删对象、关键帧、步骤与调整帧时间）均带独立撤销边界纳入 `UndoManager`，支持逐步 `Ctrl/⌘+Z` 撤回。
- **本地文件工作流**：支持 `Ctrl/⌘+N` 新建、`O` 打开、`S` 保存、`Shift+S` 另存为、`E` 导出 PNG/GIF/JSON；支持未保存关闭三选确认、最近打开文件（最多 12 条）、崩溃自动恢复草稿以及拖入 `.json` 打开场景。
- **文件关联与单实例**：主关联扩展名为 `.xivstrat.json`（打开与拖放兼容普通 `.json`）；Windows 与 macOS 均支持双击打开并复用已运行的单实例窗口。
- **本地场地背景图**：选择或拖入 PNG / WebP / JPG（≤ 10 MB）后按内容 SHA-256 哈希去重存入应用数据目录 `local-assets/`，场景 JSON 仅写入合法短标识 `local:<hash16>.<ext>`（满足 `diagram/0.2` Schema 的 120 字符限制，无需升级 `SCENE_VERSION`）。
  - 含 `local:*` 的场景导入 Web 版或另一台设备时，会自动回退为默认浅色场地底图并提示该素材仅存于创建者本机。
- **防漂移门禁**：`npm run check` 会同时执行类型检查、全部单测、Web 全量构建、Lite 构建与 `npm run check:lite-bundle`（扫描 `dist-lite` 产物，断言不包含 `y-websocket`、`WebsocketProvider`、`/api/scenes`、`RemotePresenceLayer` 等协作代码）。

## 本地开发与构建

### 1. 仅调试 Lite 前端（无需 Rust）

```bash
npm install
npm run dev:lite          # 启动 Lite 前端（http://localhost:5173）
npm run build:lite        # 输出 apps/web/dist-lite/
npm run check:lite-bundle # 校验 dist-lite 不含协作代码
```

### 2. 构建 Tauri v2 桌面端（需安装 Rust 工具链）

前置要求：
- Node.js >= 24
- Rust stable（通过 `rustup` 安装）
- macOS：Xcode Command Line Tools
- Windows：MSVC Build Tools 与 WebView2 Runtime

```bash
npm --prefix desktop install
npm run dev:desktop       # 启动 Tauri 桌面开发窗口
npm run build:desktop     # 构建当前平台的安装包（.dmg / .exe / .msi）
cargo test --manifest-path desktop/src-tauri/Cargo.toml
```

## GitHub Actions 双端打包与签名

工作流位于 [`.github/workflows/desktop-build.yml`](../.github/workflows/desktop-build.yml)，独立于主 PR CI（`ci.yml`）：

- 手动触发：在 GitHub Actions 页面运行 `Desktop Build`（`workflow_dispatch`），构建 `macOS-arm64`（`.dmg`）、`macOS-x64`（`.dmg`）与 `Windows-x64`（NSIS `.exe` / `.msi`）并上传为 Artifact。
- 发版触发：推送 `desktop-v*` 标签（例如 `git tag desktop-v0.1.0 && git push origin desktop-v0.1.0`）时，构建完成后自动创建草稿 GitHub Release 并附带全部平台安装包。

### 未签名安装包首次运行说明

在未配置开发者证书前，产物为未签名安装包：
- **macOS**：首次打开如提示「已损坏」或「无法验证开发者」，可在终端执行 `xattr -cr "/Applications/StratBoard Lite.app"` 或在「系统设置 → 隐私与安全性」中点击「仍要打开」。
- **Windows**：SmartScreen 提示未知发布者时，点击「更多信息 → 仍要运行」。

后续如需启用正式签名与公证，只需在仓库 Secrets 中配置 `.github/workflows/desktop-build.yml` 已预留的环境变量（`APPLE_CERTIFICATE`、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_SIGNING_IDENTITY`、`APPLE_ID`、`APPLE_PASSWORD`、`APPLE_TEAM_ID` 等）。
