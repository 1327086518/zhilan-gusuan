# 知澜估算 · API 共享：架构与实现说明

## 1. 目标与角色

一台电脑（A）配置第三方 OpenAI 兼容模型供应商，另一台电脑（B）只输入 A 机插件生成的连接 Key 即完成接入。

自 **知澜估算 v0.8.0** 起，本功能合并进 `dsh-zhilan-meter` 插件：Host 实现在 `lib/api-share-host.js`，由 `index.js` 在 `configEditor` 与 `credentials` 可用时调用 `applyApiShare(ctx)` 挂载；浏览器端与用量胶囊一起注册在 `client.js`。数据目录与 DSH 路由行保持不变，独立版 `dsh-api-share` 已有数据可以直接沿用。

```
┌──────────────── A 电脑（DSH + 知澜估算 / API 共享） ───────────────────────────┐
│                                                                               │
│  插件面板（A 机页）                                                           │
│   ├─ 供应商：id / 显示名 / baseURL / 上游 apiKey / 模型列表 / 能力开关        │
│   ├─ 访问 Key：每台 B 机一把，A 只存 SHA-256 哈希                             │
│   └─ 中转服务：node:http，监听 0.0.0.0:43820（可改）                          │
│                                                                               │
│  B 机请求 ──► GET  /v1/models            （校验 Bearer 访问 Key）             │
│              └► POST /v1/chat/completions                                      │
│                    │ 解析 model = "<供应商id>/<上游模型id>"                    │
│                    ▼                                                          │
│              对应上游 baseURL + /chat/completions                             │
│              Authorization: Bearer <上游 apiKey>（只在本机注入）              │
└───────────────────────────────────────────────────────────────────────────────┘
                                    ▲
                                    │ HTTP / SSE，Bearer dsas_…
┌──────────────── B 电脑（DSH + 知澜估算 / API 共享） ───────────────────────────┐
│  插件面板（B 机页）粘贴 dsapi1_…                                              │
│    → 解出 { apiBase, accessKey }                                              │
│    → GET {apiBase}/models（Bearer accessKey）拉取模型                         │
│    → credentials.set("DSH_API_SHARE_REMOTE_KEY", accessKey)                  │
│    → configEditor.insert / editRow：                                           │
│         id: api-share-remote                                                  │
│         name: @deepseek-ai/dsh-llm-pi-ai/provider                             │
│         config: { provider: apishare, api: openai-completions, … }            │
│    → DSH 模型选择器出现“API 共享”下的模型，对话请求经 pi-ai 发往 A 机中转     │
└───────────────────────────────────────────────────────────────────────────────┘
```

- 插件包名 `dsh-zhilan-meter`（显示名「知澜估算」），Host 半为 `index.js` + `lib/api-share-host.js`，浏览器半为 `client.js`；A、B 两台装同一份知澜估算。
- 一个面板两个页签：A 页（提供 API）和 B 页（连接 A）。同一台电脑也可以同时作为 A 和 B（用于本机验证）。
- 合并版本知澜估算 0.9.0（API 共享中转模块版本 1.1.0）；原 API 共享 1.0.0 已在 DSH 0.4.0-rc.1 上完成界面联调，合并后沿用同一实现并增加上游自动切换。

## 2. 密钥与连接 Key

### 2.1 访问 Key（B → A）

- 格式：`dsas_` + `base64url(randomBytes(32))`（43 字符）。
- A 机状态只保存 `sha256(key)`（hex）、`keyPrefix`（前 4 位）和 `keyTail`（后 4 位），用于界面辨识，不保存明文。
- 鉴权：`Authorization: Bearer dsas_…`，逐一比对未吊销客户端记录的哈希，使用 `crypto.timingSafeEqual`。
- 吊销立即生效（每个请求重新读取当前状态）；重置会换新 key 并清除 `lastUsedAt`。

### 2.2 连接 Key（B 粘贴的那一个字符串）

- 前缀 `dsapi1_` + `base64url(JSON.stringify({ v: 1, u: "<apiBase>", k: "<访问Key>" }))`。
- `apiBase` 由 A 机的“对外地址”归一化得到，形如 `http://192.168.1.20:43820/v1` 或 `https://api.example.com/v1`。
- `parseConnectionKey()` 校验前缀、版本、URL（仅 http/https）、访问 Key 形状；只接受 `dsas_` 时给出“还缺少 A 机地址”的提示。
- 连接 Key 不签名、不加密，只是打包地址和凭据；A 机仍会校验其中的访问 Key。它只在创建/重置客户端的响应里出现一次，插件状态不保存连接 Key 全文（只记 `lastUrl` 与 `keyTail` 作为界面提示）。
- 重置 Key 后旧 key 哈希被覆盖，旧连接 Key 立即失效。

### 2.3 URL 归一化

- `normalizeApiBase(input)`：要求 http/https、禁止 URL 带用户名密码、去掉末尾斜杠；路径不以 `/v1` 结尾就补 `/v1`。
- `normalizeOrigin(input)`：`normalizeApiBase(input)` 去掉末尾 `/v1`，用于保存供应商 `baseURL` 和 A 机 `publicOrigin`。
- 这样 `http://host:43820`、`http://host:43820/`、`http://host:43820/v1/` 都归一为同一 API base；带路径前缀的反向代理（`https://example.com/dsh`）归一为 `https://example.com/dsh/v1`。

## 3. A 机状态（`$DSH_HOME/data/dsh-api-share/state.json`）

```json
{
  "version": 1,
  "server": { "enabled": false, "port": 43820, "host": "0.0.0.0", "publicOrigin": "" },
  "providers": [
    {
      "id": "bailian",
      "name": "阿里云百炼",
      "baseURL": "https://dashscope.aliyuncs.com/compatible-mode",
      "apiKey": "sk-…",
      "models": ["qwen4-max", "deepseek-v4"],
      "vision": true,
      "reasoning": false,
      "createdAt": "…",
      "updatedAt": "…"
    }
  ],
  "clients": [
    {
      "id": "c_0640612dd78d",
      "name": "办公室笔记本",
      "keyHash": "<64 位 hex>",
      "keyPrefix": "dsas_5Jlf",
      "keyTail": "6JhU",
      "createdAt": "…",
      "lastUsedAt": null,
      "revoked": false
    }
  ],
  "remote": { "lastUrl": "", "keyTail": "", "connectedAt": null, "modelCount": 0 }
}
```

- `StateStore.load()` 校验并修正字段；损坏的 JSON 会重命名为 `state.json.corrupt-<时间戳>` 后重置为空状态，并在界面 `warnings` 中提示。
- `save()` 使用同目录临时文件 + `rename` 原子替换，权限 0600；读取/写入逻辑在 `lib/store.js`。
- `remote` 只是 B 机页的“上次连接地址/Key 尾号”提示；B 机是否已连接的权威来源是 DSH 配置里是否存在 `api-share-remote` 行（`remoteRowView(ctx.configEditor)`）。
- `lastUsedAt` 最多每 30 秒更新一次，延迟 1.5 秒合并落盘，不阻塞请求。

## 4. A 机中转服务（`lib/hub.js`）

### 4.1 端口与启动

- `HubRuntime.reconcile()` 根据当前 `server.enabled/port/host` 启动、停止或保持监听。
- 默认端口 `43820`，默认绑定 `0.0.0.0`。`saveServer` 会检查端口不与 DSH Web 端口冲突，并在保存后调用 `reconcile()`；若返回 `status.error`，动作以错误返回界面（但设置已保存，方便改端口后重试）。
- 绑定 `0.0.0.0` 前先探测 `127.0.0.1:<port>`：在 Windows 上，另一个进程只绑回环时通配地址仍可能绑定成功，导致本机回环请求被别的服务截走（本次联调遇到：端口 4320 已被一个旧的 Node 服务占用）。探测占用则拒绝启动并提示换端口。
- 停止时销毁全部连接并 `server.close()`，等待关闭完成；插件卸载的 `ctx.effect` 清理器会 flush 状态并调用 `hub.stop()`。
- 已启动且 host/port 未变时，`reconcile()` 直接返回；供应商/客户端变更不需要重启监听（每次请求读取 `getState()` 的最新状态）。

### 4.2 路由与鉴权

| 路由 | 鉴权 | 行为 |
| --- | --- | --- |
| `GET /health` | 无 | `{ ok:true, service:"dsh-api-share", version, providers, models }` |
| `GET /v1/models` | Bearer | `{ object:"list", data:[ { id:"<pid>/<mid>", object:"model", created:0, owned_by:pid, name, input?, reasoning? } ] }` |
| `POST /v1/chat/completions` | Bearer | 校验 JSON 与 `model`，转发上游，流式透传 |
| 其他 | — | 404（`/v1/*` 非上述路径即使未鉴权也是 404，不泄露内部信息） |

- `/v1/*` 先做鉴权：缺失/格式错/无效/已吊销 → 401，`WWW-Authenticate: Bearer realm="dsh-api-share"`，OpenAI 风格 `{error:{message,type:"authentication_error",code:"invalid_api_key"}}`。
- 鉴权通过后对 `/v1/models` 仅接受 GET，`/v1/chat/completions` 仅接受 POST，其他方法 405 + `Allow`。
- 请求体上限 25 MiB；超过返回 413。非 `application/json` 返回 415；不是合法 JSON 返回 400；缺少/非字符串 `model` 返回 400。
- 鉴权成功后异步通知调用方更新 `lastUsedAt`，该回调异常被捕获，不影响转发。

### 4.3 模型 ID 解析与转发

- `resolveCatalogModel(state, requested)`：
  1. 先按第一个 `/` 拆成 `<providerId>` / `<upstreamModelId>`，要求在对应供应商的 `models` 列表里；
  2. 否则在所有供应商里找未加前缀且**唯一**的模型 ID；
  3. 找不到或裸 ID 有歧义 → 404 `model_not_found`。
- 上游 URL：`normalizeApiBase(provider.baseURL) + "/chat/completions"`。
- 请求体：复制原 JSON，仅把 `model` 改成上游模型 ID；`messages`、`tools`、`stream`、`stream_options`、`temperature` 等全部原样透传，不做协议转换。
- 上游请求头：`content-type: application/json`、传入的 `accept`、`authorization: Bearer <candidate.apiKey>`、`user-agent: dsh-api-share/1.1.0`。
- 上游响应：原样返回状态码、`content-type`、`cache-control`、`retry-after`、`x-request-id`；SSE 响应额外设置 `x-accel-buffering: no` 并立即刷新响应头。响应体用 `ReadableStream` reader 逐块写出并处理背压；不缓存整段流。
- 客户端断开（`res` 在完成前 close）会 abort 上游 fetch；上游连接失败/网络错误 → 502 OpenAI 风格 `error.type:"upstream_error"`，错误文本只含供应商显示名与网络错误摘要，不含上游 Key。
- 未配置上游 Key 的供应商（例如数据修复导致）→ 502 `provider_without_key`；若另有配置了同一上游模型 ID 且有 Key 的供应商，会直接跳过无 Key 的首选项使用它。

#### 上游自动切换（v0.9.0）

- `buildFailoverCandidates(state, primary, modelId)`：候选顺序是请求前缀对应的**首选供应商**（若它有 API Key），然后是配置顺序中其他所有 `models` 列表包含**同一上游模型 ID** 且有 API Key 的供应商；按 provider id 去重。
- 每个候选按顺序向 `${normalizeApiBase(candidate.baseURL)}/chat/completions` 发起同样的请求体（`model` 为上游模型 ID）。在首个成功响应或最终错误发出之前，不向客户端写任何字节。
- 网络异常（fetch 抛错/超时）直接尝试下一个候选；非 2xx 响应会读取错误体（用于判断），当 `isFailoverResponse(status, bodyText)` 为真且还有候选时继续：
  - 状态码 401/402/403/404/408/409/425/429 或 ≥500；
  - 或 4xx 响应体匹配 `insufficient_quota|quota|rate[_ -]?limit|throttl|too many requests|access[_ -]?denied|arrearage|overdue|balance|billing|欠费|余额|额度|配额|限流|未开通|未授权`。
- 普通 400 参数/请求错误（不在上述分类内）不切换，直接原样返回；一旦成功响应开始向客户端写出（特别是 SSE），不再中途重试，避免把半段回答拼接或重复扣费。
- 全部候选失败时：网络失败返回 502 `upstream_unreachable`；否则原样返回最后一个上游的 HTTP 状态码、错误体和相关头（含 `retry-after`）。
- 响应头 `x-api-share-provider` 标明实际提供服务的供应商 id，`x-api-share-attempts` 为尝试次数，发生切换时 `x-api-share-failover: 1`；B 机的连接 Key、模型名和 DSH 配置无需改变。
- 当前只在同一上游模型 ID 上匹配，不支持把不同模型名归为同一模型的别名表，也没有跨请求熔断/冷却；候选列表来自每次请求时的当前状态（供应商增删即时生效）。

### 4.4 为什么是 OpenAI Chat Completions

DSH 的 `@deepseek-ai/dsh-llm-pi-ai` 适配器用 `api: openai-completions` 时会向 `baseURL + /chat/completions` 发送 OpenAI Chat Completions 格式（含 SSE 流、工具调用、usage），并向 `baseURL + /models` 做模型发现。因此中转层只需实现这两个端点，B 机的 DSH 就能像直连第三方一样使用 A 机的模型。

## 5. B 机接入（`lib/remote.js`）

### 5.1 连接流程（`connectRemote`）

1. 输入是连接 Key：`parseConnectionKey` 得到 `{ apiBase, key }`；也接受已保存过 `remote.lastUrl` 时的裸 `dsas_` key（否则提示需要完整连接 Key）。
2. `fetchModelsFromEndpoint({ apiBase, key, timeoutMs: 15000 })`：`GET {apiBase}/models`，Bearer 鉴权；401/403 → “A 机拒绝了访问 Key（HTTP 401）：…”，404 → “没有 /v1/models 接口”，网络错误/超时给出明确中文提示。
3. `modelsFromListing(payload)` 归一化模型：支持标准 OpenAI `{data:[{id,…}]}`、`{models:[{name, displayName, inputTokenLimit, outputTokenLimit}]}`、纯字符串数组；保留本插件中转附带的 `context_window`、`max_tokens`、`input`、`reasoning` 提示；对 `models/` 前缀做剥离；去重、限制 500 个。
4. `applyRemote`：
   - `ctx.credentials.set('DSH_API_SHARE_REMOTE_KEY', key)` 保存访问 Key；
   - 若 `configEditor.entries()` 中已有 id 为 `api-share-remote` 的条目，用 `editRow(entry, () => rowConfig)` 更新；否则 `insert({ id:'api-share-remote', name:'@deepseek-ai/dsh-llm-pi-ai/provider', config: rowConfig })`。
5. 成功后记录 `state.remote = { lastUrl, keyTail, connectedAt, modelCount }`。

写入的 provider 行示例：

```yaml
- id: api-share-remote
  name: "@deepseek-ai/dsh-llm-pi-ai/provider"
  config:
    provider: apishare
    displayName: API 共享
    apiKeyEnv: DSH_API_SHARE_REMOTE_KEY
    api: openai-completions
    baseURL: http://192.168.137.1:43820/v1
    models:
      - id: mock/mock-chat
        name: 模拟供应商 · mock-chat
        input: [text, image]
```

- `rowConfig` 由 `buildRemoteRowConfig` 生成：`provider` 固定为 `apishare`，`apiKeyEnv` 固定为凭据引用，访问 Key 明文不进入 YAML。
- 模型能力映射：`input` 仅保留 `text`/`image`；`reasoning: true` → `reasoningEfforts: { low:'low', medium:'medium', high:'high' }`，`reasoning: false` → `reasoningEfforts: false`，未提供则省略；`contextWindow`/`maxTokens` 为正整数时才写入。
- `configEditor` 是对 DSH 当前 profile patch 的正式编辑接口：插入/更新后 Loader 会立即激活 `@deepseek-ai/dsh-llm-pi-ai/provider` 行；写入失败时会回滚 YAML 并由动作返回错误。

### 5.2 查看、刷新与断开

- `remoteRowView(ctx.configEditor)` 从真实条目 `entry.options.config` 读取 `provider/baseURL/displayName/models`；界面“已连接/模型列表”反映的是 DSH 的当前配置，不是本地假状态。
- `refreshRemote`：从 `ctx.credentials.resolve('DSH_API_SHARE_REMOTE_KEY')` 取回访问 Key → 重新拉取模型 → `applyRemote` 原地 `editRow`（不会重复插入行）。
- `disconnectRemote`：`removeRemote` 删除 `api-share-remote` 行并 `credentials.unset('DSH_API_SHARE_REMOTE_KEY')`，清空 `state.remote` 提示。`remove()` 只接受 profile patch 插入的行；该行正是本插件用 `insert` 写入的。
- `setDefaultModel`：确认模型在已连接列表里后调用 `ctx.agentDefaultModel.saveSelection({ provider:'apishare', model })`，由 DSH 写入默认模型设置（仅影响新对话）。

## 6. DSH Host 管理路由与界面

插件通过 `ctx.webServer.register({ kind:'exact', path, auth:'required', handler })` 注册两个同源管理端点，受 DSH 自带网页鉴权保护：

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/api-share/state` | 返回脱敏状态：server + 运行时状态 + 本机地址、providers（不含 apiKey）、clients（不含 keyHash）、remote、warnings |
| `POST` | `/api-share/action` | JSON `{action,…}`；成功返回 `{ok:true, …, state}`，业务校验失败返回 400 `{ok:false, error, state}` |

支持的动作：

- `saveServer`：`{enabled, port, lan, publicOrigin}` → 校验端口/地址、写状态、`hub.reconcile()`，错误（如端口占用）以 400 返回。
- `saveProvider`：`{providerId, name, baseURL, apiKey, models, vision, reasoning}` → 新建必须带 apiKey；编辑留空保留旧 Key；至少一个模型；返回不含 Key 的状态。
- `deleteProvider`：`{providerId}`。
- `fetchModels`：`{providerId?, baseURL?, apiKey?}` → 用给定或已存凭据请求上游 `GET {baseURL}/models`，返回模型 ID 数组。
- `createClient`：`{name}` → 生成访问 Key 与连接 Key（用当前对外地址）；响应中仅此一次包含完整连接 Key。
- `rotateClient`：`{id}` → 新访问 Key + 新连接 Key；旧 key 立即失效。
- `setClientRevoked`：`{id, revoked}`。
- `deleteClient`：`{id}`。
- `connectRemote`：`{connectionKey}` → 拉取模型 + 写入/更新 DSH provider 行。
- `refreshRemote`、`disconnectRemote`。
- `setDefaultModel`：`{model}`。

浏览器端（`client.js`，与用量胶囊共用同一个 factory）：

- 用 `window.__ModuleLoader__.load({ id:'dsh-zhilan-meter', factory(require){…} })` 注册；`inject: ['slots','locale']`。
- `conversation.composer.dock` 仍只注册一个入口：id 为 `zhilan-meter`、order 2 的知澜估算胶囊。展开后的同一个面板顶部提供「用量估算 / API 共享」两个页签；切到 API 共享时面板变宽，并在内部渲染 `ApiShareView`（其中再分 A 机 / B 机两个子页签，子页签状态保存在模块内的 `asUi.tab`）。不再单独注册 API 共享按钮，也不使用 `shell.overlay`。
- 使用 DSH 的 `--dsw-alias-*` 主题 token；不加载 DSH 内部 UI 包；不直接操作 DOM（除注入自身 `<style>` 和复制文本的降级 textarea）。
- 面板打开时每 3 秒 `GET /api-share/state` 刷新服务状态和列表；表单使用本地状态，不会被轮询覆盖。
- 连接 Key 显示在只读 `code` 框中，带“复制”按钮；生成/重置/保存时显示一次性提示；关闭面板即丢失（符合“只显示一次”）。

## 7. 数据流示例（本机实测）

1. 启动模拟上游 `node test/fixtures/mock-upstream.mjs 48765 127.0.0.1`（提供 `/v1/models` 返回 `mock-chat`、`mock-vision`；`/v1/chat/completions` 返回普通/流式内容；要求 `Authorization: Bearer sk-mock-upstream`）。
2. A 机面板：添加供应商 `mock` → `http://127.0.0.1:48765/v1` → 拉取模型 → 保存；启用服务并保存（状态“运行中”，对外地址 `http://192.168.137.1:43820`）。
3. A 机生成连接 Key（`dsapi1_…`，137 字符）并复制。
4. B 机页粘贴连接 Key → 连接：插件请求 `http://192.168.137.1:43820/v1/models` → 得到 2 个模型 → 在 profile patch 插入 `api-share-remote` 行，`cordis_inspect` 显示该行 `status: schema`（已激活）。
5. 用连接 Key 解出的访问 Key 直接请求 A 机中转（PowerShell）：`POST /v1/chat/completions` 模型 `mock/mock-chat` 返回 `MODEL=mock-chat CONTENT=mock upstream received model=mock-chat`；`GET /v1/models` 返回 `mock/mock-chat,mock/mock-vision`。
6. B 机页“断开连接” → 确认对话框 → profile patch 中 `api-share-remote` 行消失、`state.remote.lastUrl` 清空、DSH 凭据删除。
7. 清理：删除供应商、删除访问 Key、关闭中转服务；端口 43820 释放。

## 8. 自动化测试覆盖

`npm test` 使用 Node 内置测试运行器（无第三方依赖），合并后共 57 项（知澜原有 37 项 + API 共享 20 项）。API 共享测试文件：

- `test/apishare-keys.test.mjs`：访问 Key 生成/哈希/比较、URL 归一化、连接 Key 往返/错误输入/篡改后访问 Key 不同。
- `test/apishare-hub.test.mjs`：鉴权失败、模型目录与能力提示、普通与 SSE 对话转发（模型重写、上游 Key 注入、流顺序）、未知模型/非法 JSON/错方法/上游故障 502、吊销立即生效、裸模型 ID 唯一解析、HubRuntime 启停、端口占用（含 0.0.0.0 与回环占用）。
- `test/apishare-remote.test.mjs`：模型列表归一化、provider 行配置映射、`applyRemote` 插入/更新与凭据不落入 YAML、凭据写入失败不插入、`fetchModelsFromEndpoint` 成功/401/不可达、上游模型拉取与超时。
- `test/apishare-host.test.mjs`：完整 Host 流程（保存供应商 → 拉取模型 → 启用服务 → 生成连接 Key → 中转调用 → `connectRemote` 插入行 → 设默认 → 刷新行 → 吊销/恢复/重置/删除 → 断开移除行与凭据 → 错误动作/非法 Key 返回 400 → 状态文件保存）。
- `test/apishare-failover.test.mjs`：候选顺序与错误分类、429 额度耗尽切换、SSE 切换、403 拒访/欠费类 400/网络失败切换、普通 400 不重试、全部失败返回最后上游错误、首选无 Key 时跳过并用有 Key 的备用供应商。

## 9. 设计取舍与未覆盖部分

- **单 A 机路由**：B 机只有 `api-share-remote` 一行，重新连接另一个 A 机会替换；多 A 机并存需要为每个 A 分配独立行 ID，本版未做。
- **仅 Chat Completions**：不解析/转换 Responses、Anthropic Messages；上游 `/models` 不开放时需手动填模型。
- **能力开关为供应商级**：同一供应商所有模型共享 vision/reasoning 标志；不支持逐模型配置（可拆多个供应商条目绕过）。
- **无计费/配额/请求日志**：中转只做鉴权与透传；请求量统计未持久化。
- **自动切换的边界**：只按相同上游模型 ID 归组，不做跨供应商模型别名/能力映射；只在响应开始发送前切换，流式已开始后断线不重试；没有跨请求熔断或配额探测，额度耗尽的供应商每次请求仍会先被试一次再切换。
- **本地状态明文上游 Key**：`state.json` 包含上游 API Key；依赖用户目录与文件权限隔离。若需系统凭据库存储，可后续把 `providers[].apiKey` 改为 DSH `credentials` 记录引用。
- **依赖 DSH 0.4.0-rc.1 的稳定接口**：`webServer.register`、`configEditor.entries/insert/editRow/remove`、`credentials.set/resolve/unset`、`agentDefaultModel.saveSelection`、`llm-pi-ai/provider` 扩展行、客户端 `slots`/`locale`。升级 DSH 后先运行 `npm test` 与一次界面连接验证。
