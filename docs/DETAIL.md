# 知澜用量估算

知澜是插件的显示品牌；实际计费主体、价格与优惠规则仍以原始模型服务方为准。

在 DSH 聊天输入框附近常驻显示 **今日花费** 和 **本月花费**。按用户批准的 C 口径，“花费”等于未扣任何优惠的**目录原价** `grossAmount`：它既是实际用量按公开目录价折算的总消耗，也等于免费额度、活动优惠、学生券和自付四者之和。插件自动识别 DSH 每次实际调用的模型，分别按输入、输出、缓存命中与缓存写入计价；不是按字数或 token 启发式估算。

点击输入框下方的「知澜估算」胶囊，可查看今日/本月总花费、每个模型的调用次数与 token 构成，以及抵扣金卡片里的分摊恒等式：**目录原价（总花费）= 免费额度抵扣 + 活动优惠 + 学生券已抵扣 + 预计自付**。卡片同时显示目录用量、学生券估算余额与预计自付；抵扣金卡片的大标题会显示当前用户在 DSH 里设置的模型路由名称，而不是固定文字。

> 这是按公开目录价计算的**本机估算**，不是服务商账单，也不能代替卡券中心的真实余额。

## 为什么官网和知澜看起来差很多

官网的费用详情不是“总共用了多少钱”这一个数字，而是分摊后的多个阶段：

1. **原始用量 × 目录单价 = 目录原价**，这是知澜现在的“花费”主数字。
2. 减新人免费额度，得到官网的**目录用量总价**；它已比总花费低。
3. 再减活动优惠、学生券等，最后才得到**应付金额**。学生券足额覆盖时，官网应付必然是 ¥0.00。

因此官网的折后应付 ¥0 或已扣免费额度的目录用量，本来就不等于知澜的总花费。以实际截图为例：官网当时目录用量总价 ¥9.65227832、活动优惠 ¥0.1061750614、学生券抵扣 ¥9.5461032586、应付 ¥0；同一时点的原始目录原价是 ¥10.65227832，而当天 17:39 的知澜实时累计约为 ¥19.09——后者还包含了截图时点之后继续产生的调用。官网数据可能延迟或停留在旧页面快照，知澜则随本机每次模型回复更新，所以比较时需先刷新官网并对齐时间。

## 动态模型名称

抵扣金卡片原先固定显示「学生抵扣金」的位置，现在读取 DSH 当前配置的 provider 显示名称。Host 在每次页面取数时调用 `ctx.llm.listProviders()`，从返回的 `{ id, name }` 中选择插件正在计费的那条路由（默认 `id` 为 `aliyun`），把 `name` 放进报告的 `configuredModelName` 字段。`llm-pi-ai` 的 `name` 正是用户在 DSH「模型」设置里填写的显示名称（未填写时官方回退为路由 id）。

- 每个使用者读到的都是自己 DSH 的配置。例如甲把显示名称设为「网关 A」，乙设为「我的模型」，两人安装同一份插件后各自看到自己的名称。
- 在 DSH 中改名后，下一次页面刷新（约 1.5 秒）即显示新名称，不需要改插件或重启。
- 报告每次重新读取名称，不缓存到源码或磁盘。源码中没有写死任何用户的具体名称。
- 展示名称只用于文字：去除控制字符、合并空白、Unicode NFC 规范化，最长 64 个字符，超出部分用省略号。React 文本渲染会转义内容。
- 路由未注册、服务不可用或名称解析失败时，中文界面回退为「用量估算」，英文为「Usage estimate」，不会显示旧文案或报错。学生抵扣金的金额、进度和预计自付不受名称影响。
- 这里只读取 provider 的 `id` 与显示名称，不读取或传输 API Key、Base URL、请求头或账号凭据。

## 数据怎样得出

1. Host 端启动时通过 DSH 的 `sessionQuery` 读取本机逻辑会话历史，随后监听已经提交的 `session/event`。
2. 只处理最终 `assistant/message` 中由 provider `aliyun` 报告、且带 `usage` 的调用。使用会话 ID 与事件序号去重，继承的 fork 历史不会重复计数。
3. 直接使用提供方报告的 `inputTokens`、`outputTokens`、`cacheReadTokens`、`cacheWriteTokens`。在 DSH 中 `inputTokens` 是未命中缓存的输入，缓存命中另列，不能把 `totalTokens` 再整体乘一次单价。
4. 按事件记录的时间换算到北京时间，归属自然日（00:00 换日）和自然月（每月 1 日 00:00 换月）。页面约每 1.5 秒读取一次最新汇总；每次模型回复完成后金额即更新。生成过程中的流式 token 不会提前计费。

插件不保存提示词、回复、工具参数、文件内容或 API Key。Host 与页面的接口只返回金额、调用次数、模型名、token 数和当前用户的 provider 显示名称，并要求已认证的 DSH 页面访问。账本只保存在内存中，DSH 重启后从会话记录重建。

## 内置价目（人民币元 / 百万 token）

目录价快照：**2026-12-28**。以下是公开按量目录价，不是你的实际结算账单。

| 模型 | 输入 | 输出 | 缓存命中 | 说明 |
| --- | ---: | ---: | ---: | --- |
| `deepseek-v4.1-flash-1214`、`deepseek-v4.1-flash` | 闲时 1 / 忙时 2 | 闲时 4 / 忙时 8 | 闲时 0.02 / 忙时 0.04 | 同一价目也适用于页面列出的 `-1017` 快照 |
| `deepseek-v4-pro` | 12 | 24 | 1 |  |
| `glm-5.4` | 8 | 28 | 2 | `ZHIPU/GLM-5.4` 是另一条直供路由 |
| `glm-5.3` | 8 | 28 | 2 |  |
| `kimi-k3.1-pro` | 13 | 68 | 1.3 | 缓存写入暂按 5 分钟显式缓存创建价 13 估算 |
| `MiniMax/MiniMax-M4` | 5 | 20 | 0.3 | 稀宇科技直供 |
| `qwen4-max` | 10 | 30 | 2 | 隐式缓存命中按输入价 20% 估算；缓存写按 125% 估算 |

**DeepSeek V4.1 Flash 忙时**为北京时间周一至周五 09:00–12:00、14:00–18:00；其余为闲时。周末（包括调休上班的周末）及法定节假日全天按闲时估算。内置了中国国务院公布的 2026、2027 年法定节假日日期；其他年份只按周末规则判断。

原始公开价目来源：

- <https://help.aliyun.com/zh/model-studio/deepseek-v4-1-flash>
- <https://help.aliyun.com/zh/model-studio/deepseek-v4-pro>
- <https://help.aliyun.com/zh/model-studio/glm-5-4>
- <https://help.aliyun.com/zh/model-studio/glm-5-3>
- <https://help.aliyun.com/zh/model-studio/kimi-k3-1-pro>
- <https://help.aliyun.com/zh/model-studio/minimax-m4>
- <https://help.aliyun.com/zh/model-studio/qwen4-max>
- <https://help.aliyun.com/zh/model-studio/explicit-cache-qwen4>
- <https://help.aliyun.com/zh/model-studio/model-pricing>

模型若不在内置表中，仍会显示调用次数和 token 用量，但金额显示「未定价」，**不会猜一个单价混进总额、抵扣金或现金支出**。可在配置里为它补充单价，见下文。

## 总花费与官方账单的分摊

胶囊、面板顶部与模型明细的主金额都是目录原价 `grossAmount`。面板内部同时展示官方账单式的分摊关系：

```text
目录原价（grossAmount，胶囊与顶部“花费”主数字）
= 免费额度抵扣（freeAllowance）
+ 活动优惠（promotionDiscount）
+ 学生券已抵扣（voucherDiscount）
+ 预计自付（estimatedPayable）

目录用量（amount）= 目录原价 − 免费额度抵扣
券前金额（netAmount）= 目录用量 − 活动优惠
预计自付 = 券前金额 − 学生券实际可抵扣部分
```

这个恒等式对今日、本月、累计和每个模型都成立（未定价模型只显示 token，不参与金额）。300 元学生券只约束 `voucherDiscount`：用完后它停在可用余额，后续消耗进入 `estimatedPayable`，主花费 `grossAmount` 仍继续增长，不封顶在 ¥300。

界面金额显示到分。各项独立四舍五入可能产生最多一两分的尾差，因此界面把这一分钱级的显示尾差归入最大的分摊项，保证用户看到的四项相加恰好等于主花费；账本内仍保留完整精度，不改变任何计费结果。

**DeepSeek V4.1 Flash 的内置校准值**来自实际官方账单逐项验算（2026-12-28）：

- 原始目录价 ¥10.65227832，扣除 100 万 Token 新人免费额度 ¥1.00，官方「目录用量总价」为 ¥9.65227832。
- 官方「优惠活动」¥0.1061750614 = 目录用量总价 × **1.1%**；扣除后 ¥9.5461032586。
- 官方「优惠券抵扣」¥9.5461032586 正好覆盖该券前金额，所以应付 ¥0.00。
- 新版插件在更新到该笔调用后估算：目录原价 ¥10.65227832、免费额度 ¥1.00、目录用量 ¥9.65227832、活动优惠约 ¥0.106175、学生券抵扣约 ¥9.546103、预计应付 ¥0，精确到官方显示的小数位。

免费额度按模型只发放一次，并按使用时间顺序从最早的合格消耗中扣减；不会在每个自然日或自然月重复扣 ¥1。活动优惠按每笔免费额度后的目录消耗计算。学生券随后按时间顺序消耗，余额 `300 − 已实际抵扣`，超过余额的部分才进入预计应付。

这两项调整是**根据公开目录价之外的实际账单观察值校准的估算参数**，不是所有账号永远适用：其他模型默认 `freeAllowanceCny: 0`、`activityDiscountRate: 0`；其他账号、免费额度已过期或被别处使用、限时活动变化时，可通过配置覆盖或设为零。当前优惠活动的确切资格以服务商页面为准。

## 300 元大学生抵扣金怎样估算

「云工开物」高校计划的学生优惠是 **300 元无门槛抵扣金**，不是所有模型永久打三折，也不是充值余额。官方说明的要点：

- 自领取之日起一年内有效，可用于符合条件的后付费模型推理等费用。
- **2026-07-14 及之后领取**的抵扣金，不适用于账单所属产品为「云市场三方」的三方直供模型，例如带 `MiniMax/` 前缀的稀宇科技直供版本。
- 已享受折扣或优惠的账单、Token Plan 订阅费、部分指定商品不适用。具体能否抵扣以服务商账单中的商品名称、优惠字段和卡券中心为准。

官方来源：<https://help.aliyun.com/zh/model-studio/introduction-to-yungongkaiwu>

插件因此分别显示：

- **学生券已抵扣估算**：先扣免费额度与活动优惠后的合格金额中，实际由学生券覆盖的部分（累计不超过 300 元）。
- **估算余额**：`300 - 学生券已抵扣估算`，最低为 0。
- **预计应付**：不适用学生券的第三方直供券前金额，加上超过 300 元面额的部分。若学生券仍足额覆盖，此数为 ¥0.00，与官方「应付金额」的当前状态一致。

插件读不到你的领券日期、真实卡券余额、是否在其他软件或设备上使用过、券是否到期，以及是否已享受其他活动折扣。因此余额是**上限估算**，只适合观察本机 DSH 的消耗进度。若你的抵扣金是在 2026-07-14 之前领取并仍可覆盖 `MiniMax/MiniMax-M4`，可把 `coupon.thirdPartyEligible` 设为 `true`。

## 已知边界

- 只统计本机、当前 DSH 数据目录内、provider 为 `aliyun` 的最终模型调用，包含子代理。历史官方账号（`deepseek-account`）或本地 Ollama 等路由不计入。其他会话标题生成、联网搜索等若没有以 `aliyun` 的 `assistant/message` 记录，也不会被计入。
- 免费额度与活动优惠只为 DeepSeek V4.1 Flash 内置了上述从实际账单校准的参数；其他模型、其他账号、节省计划、额外代金券、退款、欠费或新活动不会被自动识别。可在 `tariffs.<model>` 中分别设置 `freeAllowanceCny`、`activityDiscountRate`，不需要时设为零。
- 本插件在每次模型回复完成后即时更新；服务商控制台可能延迟数分钟甚至保留打开页面时的旧快照。比较时请先刷新官方费用明细，并尽量对齐同一时刻和同一模型。官方页面上的「调用次数」还可能包含未形成最终 DSH `assistant/message` 的辅助/失败请求，本插件只能统计本机日志中最终报告的 usage。
- `qwen4-max` 的隐式/显式缓存共用同一组提供方计数，无法从 token 字段分辨；当前按隐式缓存价估算。`kimi-k3.1-pro` 的 1 小时显式缓存创建价不同，当前未单独模拟。对于未声明的缓存写入桶，按对应标准输入价估算。
- 时间归属按 DSH 持久化事件时间；跨午夜、跨月或跨越忙闲时边界的单次调用，可能有一笔的归属与服务商最终账单不同。
- 被取消、失败且在 DSH 日志中没有最终 `usage` 的请求没有可用的计费 token，不会计入；实际服务方是否对部分失败请求计费无法从本地得知。

## 可选配置

默认无需填写 API Key 或账号信息。`provider: aliyun` 是 DSH 记录用量时使用的原始路由标识，为准确读取真实调用而保留，不用于界面显示。以下是可选的覆盖项（写进该插件在 profile 中的 `config`）：

```yaml
provider: aliyun
coupon:
  enabled: true
  faceValue: 300
  thirdPartyEligible: false
tariffs:
  some-new-zhilan-model:
    displayName: Some new model
    rates:
      input: 6        # 元 / 百万输入 token
      output: 24
      cacheRead: 1.2
      cacheWrite: 6
    couponEligible: true
  deepseek-v4.1-flash-1214:
    freeAllowanceCny: 1       # 账号没有新人免费额度时改为 0
    activityDiscountRate: 0.011  # 没有该活动时改为 0
    peak:
      input: 2
      output: 8
      cacheRead: 0.04
      cacheWrite: 2
    offPeak:
      input: 1
      output: 4
      cacheRead: 0.02
      cacheWrite: 1
```

`couponEligible` 可为 `true`、`false` 或 `"third-party"`。覆盖只影响计价，不会修改内置价目文件。

## 可选的多电脑同步客户端

默认不开启。Host 配置中的 `sync.url` 与 `sync.token` 同时存在，且 `sync.enabled` 不为 `false` 时，启用 `lib/sync-agent.js`。`token` 是百炼账钥为该设备单独签发的随机凭据，不是百炼或 DSH 的登录凭据；它只放在 HTTP `Authorization: Bearer` 请求头。远程地址必须经加密私网或 HTTPS。

本地面板仍用原来的 `report()` 计算费用和抵扣分摊。面向百炼账钥的同步从 v0.6.0 起使用协议版本二：`rawDailyUsage()` 直接读取账本里的最终 usage，按北京时间自然日、模型、小时汇总调用次数和输入／输出／缓存命中／缓存写入 Token。导出器 `lib/estimate-export.js` 只发送这些原始计量、扫描完整性、是否使用自定义 `tariffs` 和公开价目版本标识，不发送本地金额。接收端再用自己的独立价目按模型、小时与忙闲时重新计算，所以不能把客户端金额当作中心估算输入。金额单位率仅属于本地面板或接收端各自的计价器。

v0.7.0 增加协议 v3：开启 `sync.trackRoute: true` 后，分钟桶可附带 DSH 的 provider 路由 ID；只上报路由标识，不含 API Key、端点或凭据。首次启用时刻持久化，早于该时刻的回放保持无路由，中央可用 `bind-provider` 将路由映射到真实官方 Key ID，未绑定路由不猜测。

扫描未完成或失败时不上报部分计量，只发 `loading`／`error` 状态。协议 v1 的旧日桶和本地 `grossAmount` 只保留给旧安装升级前的短暂兼容，接收端把旧版金额标为自报、不混入直接估算。v2 不改变原 `report()`、认证快照接口或客户端面板。

v0.7.1 适配 DSH Desktop `0.4.0-rc.1`：`engines.dsh` 提升为 `^0.4.0-rc.1`。对照该版本安装包源码确认本插件使用的扩展点均保持不变——Host 注入 `sessionQuery` 与 `webServer`，读取 `listSessions()` / `readSession()` 的 `{ session, inheritedEventCount, events }`、监听 `session/event` 的 `(session, event)`、注册 `webServer.register({ kind: 'exact', resource })`，并按需调用 `llm.listProviders()`；Client 只注入 `slots`、`locale`，注册 `conversation.composer.dock`，没有使用 v0.4 中需要改为冒号形式的点号关联服务键（如 `remote.commands` → `remote:commands`）。`assistant/message` 的 `data.usage` 与 `data.message.source`、`TokenUsage` 的四个互斥 token 字段仍然存在，计量逻辑无需改动。

客户端用 `streamId`（首次运行随机生成）加本机递增修订号标识来源。修订号在请求发出前先原子写入用户目录 `.dsh/zhilan-sync/device-<摘要>.json`，其中没有凭据；同目录的 `*.tmp` 是写入中的临时文件，成功替换后消失。每台设备首次安装可从同一登记凭据获得新的修订流；若状态文件损坏后自动换了流，接收端会拒绝并要求管理员确认后重置，避免旧重放覆盖新数据。

历史扫描完成后立即上报；只有真正新增了 usage 的最终调用才唤醒下一次防抖上报，心跳约每 60 秒重发当前汇总。网络失败或非成功响应时保留最新数据并按指数退避重试，最大约五分钟一次；新调用会重置等待并合并到下一修订。独占的上报串行化，不阻塞 DSH 会话。停用插件清除定时器；进程退出后重新启动会重放会话重建，不依赖上一次进程内存。接收端保存的是聚合快照，不是本地面板数据的镜像数据库。

`firstRecordedAt` 是本账本最早一条可计价／可追踪使用的时间。接收端把所选开始早于该日期视为覆盖不足，因为已删除或从未保留的更早会话无法证明为零；这是保守标记，不代表一定有过用量。停止运行的设备保留最后快照，页面按送达时间辨认，不把它当成实时连接。

## API 共享（v0.8.0 合并）

v0.8.0 把原独立插件 API 共享（`dsh-api-share`）合并进知澜估算。Host 入口 `index.js` 仍只把 `sessionQuery` 与 `webServer` 作为必需注入；只有当 `configEditor` 与 `credentials` 同时可用时，才通过 `ctx.inject([...], child => applyApiShare(child))` 加载 `lib/api-share-host.js`。缺少这两个服务的精简组合里，用量估算照常工作。

API 共享的 A/B 机配置、连接 Key、`/api-share/state` 与 `/api-share/action` 管理接口、`/health` + `/v1/models` + `/v1/chat/completions` 中转接口、本地状态文件 `$DSH_HOME/data/dsh-api-share/state.json` 以及 DSH 的 `api-share-remote` / `apishare` 路由行都与独立版一致，升级后可沿用已有配置。浏览器端 `conversation.composer.dock` 仍只注册一个知澜估算入口胶囊；展开后的面板顶部有「用量估算 / API 共享」页签，切到 API 共享后在同一面板内渲染 `ApiShareView`（内部再分 A 机 / B 机两个子页签），不再单独注册第二个按钮或 `shell.overlay` 面板。它不改变用量估算的账本、同步协议或本地快照接口，也不会把上游 API Key 或连接 Key 写入报告。

完整用法与边界见 [API-SHARE.md](./API-SHARE.md)，实现细节见 [API-SHARE-ARCHITECTURE.md](./API-SHARE-ARCHITECTURE.md)。

## 验证

当前共 51 项自动化测试（用量估算原有 37 项 + API 共享 14 项）。用量估算覆盖：总花费恒等式 `grossAmount = 免费额度 + 活动优惠 + 学生券已抵扣 + 预计自付`、300 元券耗尽后学生券抵扣封顶而总花费继续累计、官方账单分层公式、免费额度跨周期只发一次、小面额券超额自付、参数可覆盖；动态名称按路由匹配、不同用户配置得到不同名称、改名后的实时更新、空名称回退与文本清理；忙闲时边界、2026/2027 法定节假日、输入/输出/缓存分项计价、上海时区跨日跨月、启动与实时事件去重、继承历史排除、其他 provider 排除、多模型合计、三方直供与旧券、券耗尽后的自付、未定价模型不入账；原始小时计量与累计恒等、脱敏导出不含金额、自定义费率标记、失败重试不重复、进程重启修订号递增、请求在途时新调用不会丢失；DSH 0.4 兼容声明（`engines.dsh`、Host/Client 注入键、composer dock 插槽）。API 共享覆盖访问 Key/连接 Key 编解码与篡改、中转鉴权与流式转发、吊销、HubRuntime 启停与端口占用、模型列表归一化、动态 provider 行写入/更新/移除及完整 Host 流程，详见 [API-SHARE-ARCHITECTURE.md](./API-SHARE-ARCHITECTURE.md)。

运行：

```text
npm test
```
