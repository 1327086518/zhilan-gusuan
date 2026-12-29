# 知澜估算 · API 共享

自 **知澜估算 v0.8.0** 起，原独立插件 API 共享（`dsh-api-share`）已合并进知澜估算：**A 机配好第三方模型，B 机只填一个连接 Key 就连上。** A、B 两台电脑只需安装同一份知澜估算，不需要再单独安装 `dsh-api-share`。

- **A 机**：在插件里添加第三方 OpenAI 兼容供应商（Base URL、上游 API Key、模型列表），一键启动中转服务，给每台 B 机生成一把连接 Key。
- **B 机**：在插件里粘贴连接 Key 并点“连接”，插件自动识别 A 机地址、拉取模型，并往 DSH 写入一条名为 `API 共享` 的模型路由（`apishare`）。B 机不需要填写 Base URL，不需要手动改 YAML，不需要接触上游供应商的 Key。

上游供应商的 Key 只保存在 A 机；B 机拿到的连接 Key 只能调用 A 机已经配置好的模型。

## 安装与入口

安装 [知澜估算 v0.8.0 或更新版本](../README.md#下载与安装) 即可，插件没有第三方运行依赖，不需要 `npm install`。**请先停用/移除旧的独立版 `dsh-api-share`**，避免两份插件同时注册 `/api-share/*` 路由和占用同一个中转端口。

打开任意对话，输入框下方仍只有一个 **「知澜估算」** 胶囊按钮；点击后在面板顶部切到 **「API 共享」** 页签（同排还有「用量估算」页签，可随时切回）。API 共享页签内再分两个子页签：

- **A 机 · 提供 API**：中转服务设置、第三方模型供应商、访问 Key（发给 B 机）。
- **B 机 · 连接 A**：粘贴连接 Key、查看模型、刷新模型、设为默认、断开连接。

合并后的 API 共享继续使用 `$DSH_HOME/data/dsh-api-share/state.json` 和 `api-share-remote` 路由行；从独立版升级时，之前配置好的供应商、访问 Key、端口与已连接状态会直接沿用。

## 快速开始

### 一、A 机（提供 API 的电脑）

1. 打开 **API 共享 → A 机 · 提供 API**。
2. 在 **第三方模型供应商** 卡片点 **“添加供应商”**，填写：
   - **供应商标识**：小写字母/数字/`-`/`_`，如 `bailian`、`deepseek`、`kimi`。它会成为 B 机看到的前缀，例如 `bailian/qwen4-max`。
   - **显示名称**：例如“阿里云百炼”。
   - **上游 Base URL**：OpenAI 兼容接口地址，例如 `https://dashscope.aliyuncs.com/compatible-mode/v1`、`https://api.deepseek.com/v1`。
   - **上游 API Key**：只保存在 A 机。编辑时留空表示保持原 Key。
   - 点 **“从上游拉取模型”** 可自动填入模型 ID；也可以手动每行一个（或逗号分隔）。
   - 按需勾选 **“这些模型支持图片输入”**、**“这些模型支持思考强度（low / medium / high）”**；它们对该供应商下所有模型生效。
   - 点 **“保存供应商”**。
3. 在 **中转服务** 卡片：
   - 勾选 **“启用中转服务”**；默认端口 `43820`，默认监听 `0.0.0.0`（允许局域网/Tailscale 访问）。
   - **对外地址** 留空会自动使用本机第一个可用 IPv4；也可以点下方列出的本机地址自动填入，或填写 HTTPS 反向代理地址。这个地址会写进连接 Key，是 B 机实际访问的地址。
   - 点 **“保存并应用”**，右上角状态变成 **“运行中”** 即成功。
   - A 机防火墙需要放行该端口（Windows 首次监听时通常弹出防火墙提示，请允许专用网络/所需网络）。
4. 在 **访问 Key（发给 B 机）** 卡片：
   - 填写设备名称（例如“办公室笔记本”），点 **“生成连接 Key”**。
   - 复制形如 `dsapi1_…` 的连接 Key 发给 B 机。**完整连接 Key 只在生成/重置时显示一次**，关闭面板后无法再次查看；丢失就点 **“重置 Key”**（旧 Key 立即失效）。
   - 列表里可以随时 **重置 Key / 吊销 / 恢复 / 删除**；B 机请求后“最近使用”时间会更新。

### 二、B 机（连接 A 的电脑）

1. 确保 B 机也安装了本插件，打开 **API 共享 → B 机 · 连接 A**。
2. 把 A 机生成的 `dsapi1_…` 连接 Key 粘贴到 **连接 Key** 输入框，点 **“连接”**。
3. 成功后显示 A 机地址、模型数量、模型列表（例如“阿里云百炼 · qwen4-max”）。插件已在 DSH 写入 `API 共享` 路由，并在 DSH 凭据存储中保存访问 Key。
4. 在模型列表里点 **“设为默认”** 可把某个模型设为新对话的默认模型；也可以直接在聊天输入框的模型选择器里选 **API 共享** 下的模型。
5. **刷新模型** 会重新向 A 机拉取模型并更新 DSH 里的路由；**断开连接** 会移除 `API 共享` 路由并清除本机保存的连接 Key。

B 机仅粘贴连接 Key 即可，不需要填写端口或 Base URL，因为 `dsapi1_…` 里已经打包了 A 机的 API 地址（`…/v1`）和访问 Key。

## 连接 Key 是什么

- 访问 Key：`dsas_` + 32 字节随机数的 base64url，A 机只保存 SHA-256 哈希；界面只显示前缀和尾号。
- 连接 Key：`dsapi1_` + base64url(`{"v":1,"u":"http://A的地址:43820/v1","k":"dsas_…"}`)。
- 连接 Key 含访问凭据，请像密码一样只发给信任的 B 机；不要发到群聊、截图或提交到 Git。
- A 机对外地址（IP/域名/端口）变化后，旧连接 Key 里的地址会失效，需要 A 机重置 Key 并让 B 机重新粘贴。

## 支持的接口

A 机中转服务实现了 OpenAI 兼容的两个接口：

| 方法 | 路径 | 鉴权 | 作用 |
| --- | --- | --- | --- |
| `GET` | `/health` | 无 | 最小健康检查，只返回供应商数/模型数 |
| `GET` | `/v1/models` | `Authorization: Bearer <访问 Key>` | 返回 A 机配置的全部模型，模型 ID 为 `<供应商标识>/<上游模型ID>` |
| `POST` | `/v1/chat/completions` | `Authorization: Bearer <访问 Key>` | 转发到对应上游供应商的 `/chat/completions`，支持普通 JSON 与 SSE 流式返回 |

因此它适用于所有提供 OpenAI 兼容 Chat Completions 的第三方模型服务（百炼 compatible-mode、DeepSeek、Kimi、GLM、MiniMax、SiliconFlow、OpenRouter 等）。**不支持**仅提供 Anthropic Messages、Gemini 原生协议或 OpenAI Responses API 的服务；也不做模型参数/响应格式的跨协议转换。

## 限制与注意事项

- **只支持 OpenAI 兼容接口**；上游 Base URL 通常需要包含 `/v1`（不写也会自动补上，除非路径已以 `/v1` 结尾）。
- A 机上该供应商的所有模型共用一组 **图片输入 / 思考强度** 开关；如果一个供应商里只有部分模型支持，请拆成两个供应商条目（不同标识）。
- **A 机需要保持 DSH 打开且插件启用**，中转服务才在运行；关闭 DSH 后 B 机报连接失败。
- 默认端口 `43820`。如果被占用，A 机插件会显示“启动失败”并指出端口被占用；换一个端口后保存即可。启动前会探测 `127.0.0.1` 占用，避免 Windows 上通配地址看似绑定成功、回环请求却被别的程序接走。
- 跨公网使用请把中转服务放在 **HTTPS 反向代理** 后面（对外地址填 `https://你的域名`；反代需同时代理 `/health`、`/v1/models`、`/v1/chat/completions`），或使用 Tailscale 等加密私网。不要直接把 HTTP 端口映射到公网，因为访问 Key 以 Bearer 形式在请求里传输。
- 中转服务默认没有 CORS 响应头，它是给 B 机 DSH（服务端调用）用的，不是给浏览器跨域直接调用的公共 API。
- 使用远程 A 机时，B 机需要能访问 A 机的“对外地址”。同机测试可用 `127.0.0.1`；局域网用 A 机的局域网 IP；Tailscale 用 `100.x` 地址。
- 本插件不实现计费、限流、请求日志审计或配额；它只做配置托管、访问 Key 校验与请求转发。

## 数据与安全

- 插件状态文件：`$DSH_HOME/data/dsh-api-share/state.json`（Windows 通常为 `C:\Users\<你>\.dsh\data\dsh-api-share\state.json`，权限由用户目录保护）。里面保存 A 机供应商配置，包括**上游 API Key 明文**（与多数本地工具保存密钥的方式相同）和访问 Key 的哈希。不要把这个文件发给别人。
- B 机的访问 Key 不写入 YAML 配置，而是保存在 DSH 凭据库中，引用名为 `DSH_API_SHARE_REMOTE_KEY`；写入 DSH 的 provider 行只包含 `apiKeyEnv: DSH_API_SHARE_REMOTE_KEY`。
- B 机的模型路由行 id 为 `api-share-remote`，路由名为 `apishare`。如果同时连接多个 A 机，后一次连接会覆盖同一个路由行（本版按单 A 机设计）。
- 访问 Key 在 A 机只存哈希；`/v1/*` 均要求有效且未吊销的 Key；上游 Key 永远不会出现在 `/v1/models` 响应、B 机配置或错误信息里。
- 请求体上限 25 MB；鉴权失败的响应带 `WWW-Authenticate: Bearer`；上游失败统一映射为 502 并返回脱敏错误。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| A 机保存服务设置时提示“端口 43820 已被占用” | 换一个高端口（1024–65535），或找出占用程序。插件启动前会探测 `127.0.0.1`，Windows 上即使别的程序只绑了回环也会如实报占用。 |
| A 机显示“运行中”，B 机连接仍报“无法连接 A 机（…）：连接超时/拒绝连接” | 确认 B 机能访问连接 Key 里的地址（同网段/Tailscale/防火墙放行）；确认 A 机“对外地址”不是 `127.0.0.1` 或 `localhost`（面板会给出回环警告）。跨公网请用 HTTPS 反代。 |
| B 机报“A 机拒绝了访问 Key（HTTP 401）” | A 机上该 Key 已被吊销或重置；重新生成/重置后把新连接 Key 发给 B。 |
| 拉取模型提示“无法连接上游供应商” | 检查 Base URL、A 机到上游的网络/代理；上游需支持 `GET {baseURL}/models`。少数服务不开放 `/models`，可手动填写模型 ID 后直接保存。 |
| 连接 Key 丢失 | A 机点该设备的“重置 Key”，把新连接 Key 给 B 机重新连接；旧 Key 立刻失效。 |
| B 机连接成功但模型没出现在选择器里 | 点击“刷新模型”；确认 DSH 为较新版本（本插件在 DSH 0.4.0-rc.1 上验证）；路由行在 **插件** 或配置里应显示为 `api-share-remote` / `apishare` 且已激活。 |
| B 机更换默认模型后当前对话没变 | 默认模型只影响新建对话；当前对话请在输入框的模型选择器里手动切换。 |

## 开发与验证

在知澜估算仓库根目录运行：

```powershell
cd 知澜估算
npm run check
npm test
```

合并后完整测试包含知澜估算原有 37 项 + API 共享 14 项，共 **51 项**。其中 API 共享部分覆盖：连接 Key 编解码/归一化、中转服务的鉴权/模型目录/普通与流式对话/吊销/错误映射、HubRuntime 的启停与端口占用（含 0.0.0.0 与回环占用）、B 机模型解析与 provider 行配置、动态行写入/更新/移除，以及一条 A 机配置 → 签发 Key → B 机连接的完整 Host 流程。

API 共享在独立版 v1.0.0 时已在 DSH 0.4.0-rc.1 桌面端完成界面联调；合并后由知澜估算的 Host 入口在 `configEditor` 与 `credentials` 可用时加载，沿用相同的 `applyApiShare` 实现与同一份测试。测试用模拟上游脚本在 `test/fixtures/mock-upstream.mjs`，不参与插件运行。

## 文件结构

| 路径 | 作用 |
| --- | --- |
| `index.js` | 知澜估算 Host 入口；在 `configEditor`/`credentials` 可用时挂载 API 共享 |
| `lib/api-share-host.js` | API 共享 Host：管理路由、状态、供应商/客户端/远端连接操作 |
| `client.js` | 知澜估算胶囊 + 同一面板内的「用量估算 / API 共享」页签与 A/B 子页签 |
| `lib/keys.js` | 访问 Key、连接 Key、URL 归一化 |
| `lib/store.js` | 本地状态校验、原子读写、客户端记录 |
| `lib/hub.js` | A 机 OpenAI 兼容中转 HTTP 服务与端口管理 |
| `lib/remote.js` | B 机拉取模型、构建并写入 DSH `llm-pi-ai` provider 行 |
| `locale/zh.json`、`locale/en.json` | 插件市场标题与说明 |
| `icon.svg` | 插件图标 |
| `docs/API-SHARE-ARCHITECTURE.md` | API 共享架构、状态格式与验证细节 |
| `test/apishare-*.test.mjs` | API 共享自动化测试 |

内部实现见 [API-SHARE-ARCHITECTURE.md](./API-SHARE-ARCHITECTURE.md)。

## 卸载与清理

1. A 机：在 **API 共享** 里删除供应商、吊销/删除访问 Key，并取消勾选“启用中转服务”后保存（停止监听）。
2. B 机：在 **B 机 · 连接 A** 点“断开连接”，会移除 `api-share-remote` 配置行与本机凭据。
3. 在 DSH 的插件页面停用/移除 **知澜估算**（用量估算与 API 共享会一起停用）。
4. 可选：删除 `$DSH_HOME/data/dsh-api-share/`（会清除 A 机供应商和访问 Key 数据）。
