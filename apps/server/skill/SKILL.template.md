---
name: xivstrat-diagram
description: 读取并修改 XivStrat 动态站位图的场景 JSON。当用户给出浏览器里打开的站位图编辑器接入信息（服务地址、场景 ID、编辑令牌），或要求调整站位图的场地、对象、位置、关键帧、过渡、步骤时使用；通过场景的 Agent 接口读取、校验并写入当前实时草稿。
---

# 动态站位图编辑技能

> 本文档由服务端请求时生成：场景结构来自 Zod Schema，语义规则来自 SCENE_RULES，接口来自 AGENT_ENDPOINTS。请不要手工复制或修改生成后的字段、规则与接口表；需要了解格式时以本接口返回的内容为准。

## 这个系统由什么组成

一份「场景 JSON」描述一块矩形场地、场地上的若干对象（角色、Boss、标点、图元、文字），以及对象在若干「关键帧」上的位置、朝向和显隐。相邻关键帧之间，每个对象可以用「过渡」描述它是保持不动、瞬间切换、直线移动还是经过若干途经点移动。攻略「步骤」只是挂在时间轴上的时刻，指向某个时间点。

浏览器里的编辑器和服务端通过一个实时文档（Yjs）连接同一个场景房间：人类在编辑器里拖动对象、修改属性时，改动实时同步进房间；Agent 通过 HTTP 接口读写同一个房间。Agent 写回的场景会被服务端按字段合并进实时文档，因此浏览器里的编辑器会立刻看到变化。服务端会在延迟一段时间后校验实时文档，只有通过校验才保存为不可变的正式版本。

Agent 不需要、也不应该直接读写服务端的 SQLite 文件或 Yjs 二进制数据，只使用下面的 HTTP 接口。

## 接入信息

用户会从编辑器页面的「Agent 接入」面板给你一段接入信息，包含：

- `BASE_URL`：服务地址，例如 `http://localhost:8787` 或部署域名。
- `SCENE_ID`：场景 ID。
- `SCENE_TOKEN`：编辑令牌（不是管理令牌）。令牌是编辑凭证，只放在 `Authorization: Bearer <SCENE_TOKEN>` 请求头里，不要写进 URL 查询参数、日志或对外消息。
- 技能地址通常是 `BASE_URL{{ENDPOINT_SKILL}}`，即本文档；读取本文档不需要令牌。

如果用户只给了编辑器链接 `BASE_URL/e/<场景ID>#<令牌>`，从 `/e/` 和 `#` 之间取 `SCENE_ID`，从 `#` 后取 `SCENE_TOKEN`；链接里没有的 `BASE_URL` 需要向用户确认，不要猜测部署地址。除读取技能文档外，所有接口都要求带 `Authorization: Bearer <SCENE_TOKEN>`。

## 接口

{{ENDPOINT_TABLE}}

各接口的限流共用关系（容量与每秒补充速率见上表）：

{{RATE_LIMIT_NOTES}}

限流按令牌桶执行：每个桶初始为满，可突发到容量上限，之后按该桶列出的速率持续补充；同一个桶内的接口共用该桶的容量与补充速率。被拒绝的请求不会执行，也不会排队。超限时服务端返回 `429 rate_limited`，`Retry-After` 响应头与响应体里的 `retryAfterSeconds` 给出建议等待的秒数，必须等待后再重试。

所有请求和响应都是 UTF-8 JSON（SVG 预览除外）。请求或校验失败时返回非 2xx，响应形如 `{ "error": "错误码", "message": "中文说明", "issues": [...] }`，`issues` 只在涉及场景校验时出现。常见处理方式：

- 缺少或无效的令牌：检查是否把编辑令牌放进了 `Authorization` 请求头。
- `409`：如果带 `currentRevision`，说明读取后场景已被修改（`baseRevision` 与当前草稿不一致），必须重新读取并合并，不要盲目重试。如果这是你在没收到上一次写请求响应后的重试，重读后先核对目标改动是否已经生效：已生效就不要再提交一次。如果是 `invalid_draft`，说明当前草稿本身未通过校验，`issues` 会说明原因。
- `413`：请求体超过 {{BODY_LIMIT}}，精简请求内容后再提交。
- `422`：提交的 `scene` 未通过校验，`issues` 逐条说明原因；按规则修正后用同一个或重新读取的 `revision` 重试。
- `429`：按 `Retry-After` 的秒数等待后再重试。写接口在等待期间场景可能被其他人修改，重试前先重新读取并合并更稳妥；不要缩短间隔，也不要尝试换令牌绕过限流。

### 1. 读取当前场景

```bash
curl -sS -H "Authorization: Bearer $SCENE_TOKEN" \
  "$BASE_URL{{ENDPOINT_READ}}"
```

响应包含 `sceneId`、`revision`、`valid`、`scene`、`issues`、`skillUrl`、`endpoints`；`endpoints` 给出当前场景读取、写入、采样与预览四条地址。`scene` 是房间里的实时草稿；`revision` 是这份内容的哈希。`valid` 为 `false` 时，`scene` 是当前草稿的原始读取结果，`issues` 列出校验问题，此时应先把草稿修成合法场景（或请人类恢复有效版本）再继续。

### 2. 写回完整场景（带并发检查）

```bash
curl -sS -X PUT \
  -H "Authorization: Bearer $SCENE_TOKEN" \
  -H "Content-Type: application/json" \
  --data @payload.json \
  "$BASE_URL{{ENDPOINT_WRITE}}"
```

`payload.json` 的顶层结构：

```json
{
  "baseRevision": "刚才读取到的 revision",
  "scene": { "version": "{{SCENE_VERSION}}", "arena": {}, "objects": [], "keyframes": [] }
}
```

这里省略了 `arena`、`objects`、`keyframes` 的具体内容；`scene` 必须是一份完整且合法的场景。成功返回 `{ "ok": true, "changed": true, "revision": "sha256:新", "scene": 写入后的场景 }`。`scene` 是服务端按字段应用后重新读出的结果，可作为下一次修改的起点。

### 3. 查看某个时刻的姿态

```bash
curl -sS -H "Authorization: Bearer $SCENE_TOKEN" \
  "$BASE_URL{{ENDPOINT_SAMPLE}}"
```

响应包含 `sceneId`、`revision` 与 `frame`；`frame` 有 `requestedTimeMs`、`timeMs`、`keyframeIndex`、`stepIndex` 和 `poses`（每个对象 id 对应 `{ x, y, rotation, visible }`）。`atMs` 省略时为 0，超出时间轴时会被限制到 `[0, 最后一帧时间]`。草稿不合法时返回 `409 invalid_draft` 和 `issues`。

### 4. 预览某个时刻的 SVG

```bash
curl -sS -H "Authorization: Bearer $SCENE_TOKEN" \
  "$BASE_URL{{ENDPOINT_PREVIEW}}" -o preview.svg
```

返回 `image/svg+xml`。用于肉眼或转成图片确认布局；SVG 的坐标与场景坐标一致。

## 场景 JSON 结构（version 固定为 `{{SCENE_VERSION}}`）

下面是由 `packages/diagram-core/src/schema.ts` 的 Zod Schema 直接生成的 JSON Schema（包含字段类型、取值范围、必填项、对象种类与“不接受未知字段”的约束）：

```json
{{SCENE_JSON_SCHEMA}}
```

以下语义无法只靠 JSON Schema 表达，修改时必须同时遵守；字段范围、必填项和组合限制以 JSON Schema 与下方语义规则表为准，这里不重复抄写数字：

- 坐标原点固定在场地左上角，`x` 向右、`y` 向下，单位与 `arena.width`、`arena.height` 一致；`metersPerUnit` 表示每个逻辑单位对应多少米。
- `keyframes` 沿时间轴排列。第一帧是初始姿态；之后每帧的 `states` 采用稀疏继承：只写这一帧需要出现或改变的对象，没写的对象沿用上一帧的姿态。状态里 `rotation` 以正上方为 0、顺时针为正，单位为度；`visible` 默认 `true`，第一帧之后要隐藏对象就写 `visible: false`。
- 每个关键帧可选 `transitions`，键是对象 id，描述该对象从上一关键帧到本关键帧的过渡。`mode` 为 `hold`（默认，保持）、`cut`（到本帧瞬间切换）、`linear`（直线移动）或 `via`（按 `via` 途经点移动）。只有 `via` 支持可选的 `curve`（`polyline` 默认折线，`smooth` 向心 Catmull-Rom 平滑曲线）；只有 `linear` 和 `via` 支持可选的 `easing`（`linear` / `ease-in` / `ease-out` / `ease-in-out`）以及 `startAtMs`、`endAtMs`（默认是上一帧时间到本帧时间）；运动过渡期间位置/朝向插值，`visible` 在结束时刻才切换。
- `steps` 是挂在时间轴上的攻略步骤，同一个时刻可以有多步。
- 校验是严格的：不接受未知字段（例如对象的 `x`、`y` 必须写在关键帧的 `states` 里，而不是对象定义上）；不要修改 `version`。

## 语义校验规则

下面每条规则对应校验失败时 `issues[].code` 的取值，由服务端校验实现维护：

{{SCENE_RULES}}

## 工作流程

1. 用接口 1 读取当前场景和 `revision`，先看 `valid` 和 `issues`。
2. 在本地复制得到一份完整场景 JSON，只修改用户要求的部分，其余对象、关键帧、步骤和字段保持原样。**保留所有对象的已有 `id`**；新增对象/关键帧/步骤用不冲突的新 `id`（建议 `前缀_随机串`，如 `obj_ab12cd34`）。
3. 常见改法：
   - 改标题/场地：改 `title` 或 `arena`。
   - 移动对象：在目标时刻找到已有的关键帧，修改该帧 `states[对象id]` 的 `x`/`y`；没有合适的关键帧就新增一帧（`atMs` 插入到合适位置），在该帧写对象的新状态，并给上一帧到该帧之间的运动设置 `transitions[对象id] = { "mode": "linear" }` 或 `{ "mode": "via", "via": [[x1,y1], ...] }`。若只是希望对象在那一刻瞬间出现/改变，用 `mode: "cut"`。
   - 增加对象：在 `objects` 里加定义，并在第一帧 `states` 里补上它的初始状态（通常 `visible: false`），再在它应该出现的关键帧里写 `{ "x": ..., "y": ..., "visible": true }`。
   - 删除对象：从 `objects` 删除，同时从每个关键帧的 `states` 和 `transitions` 里删除它，否则校验会拒绝。
   - 增加/修改步骤：调整 `steps` 数组，保持按 `atMs` 从小到大。
   - 显隐切换：在目标关键帧写 `visible`，运动过渡中显隐在目标时刻才生效。
4. 用接口 2 提交 `{ baseRevision, scene }`。如果收到 `409 conflict`，回到第 1 步重新读取，核对目标改动是否已生效并合并后再提交；收到 `422 invalid_scene`，按 `issues` 修正再提交；收到 `429 rate_limited`，等待 `Retry-After` 后重试（等待期间场景可能被修改，重试前先重新读取并合并）。
5. 用接口 3 或 4 在相关时刻确认姿态/画面符合用户要求（例如用户说「3 秒时 A 应该到右上角」，就查 `atMs=3000`）。若发现改错或未生效，重新读取并修正。
6. 向用户用自然语言汇报你改了哪些对象、关键帧、过渡或步骤，以及是否通过校验；不要只回复「已提交」。如果用户的要求需要编造 FFXIV 机制坐标、时间或依据（例如「按这个攻略站位摆」但没给出数据），先向用户要数据，不要凭空编造真实机制数据；仅用于演示时可以明确标注「示例数据」。

## 注意事项

- 服务端是唯一事实来源。不要用本地文件覆盖服务端数据库，也不要尝试直接写 Yjs 二进制；始终通过接口读写。
- 多个 Agent 和多个浏览器编辑者可以同时处理同一个场景。PUT 是整份场景提交，但服务端只在 `baseRevision` 等于当前草稿哈希时接受，并在同一个事件循环步骤里完成校验与字段级合并；因此两个同时提交的 Agent 只有一个成功，另一个会收到 `409`。冲突时必须重读、合并、再提交，不要关闭检查或反复用旧 `revision` 盲写。
- 人类在浏览器里的实时修改会进入同一个 Yjs 文档，并与 Agent 的字段级写入合并；不同字段的修改可以同时保留，同一字段被同时修改时按 Yjs 的合并结果为准。离线编辑的连接恢复后，其增量会直接合并进当前文档，不经过 `baseRevision` 检查；遇到这种情况以重新读取的草稿和校验结果为准。
- 令牌是编辑凭证，泄露给他人等于交出编辑权；不要把令牌写进公开链接、提交信息或代码。
- 请求体上限为 {{BODY_LIMIT}}，超出返回 `413 body_too_large`；接口限流数值与适用范围以本文档上方由服务端生成的接口表为准。
- `GET /api/scenes/$SCENE_ID`（不带 `/agent`）返回的是最近一次通过校验保存的固定版本，可能滞后于实时草稿；Agent 读取当前状态请用 `/agent` 接口。
- 完成后可以再调用接口 1 确认 `valid: true`，并把新的 `revision` 和修改摘要告诉用户。
