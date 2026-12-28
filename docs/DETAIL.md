# 知澜用量估算

知澜是插件的显示品牌；实际计费主体、价格与优惠规则仍以原始模型服务方为准。

在 DSH 聊天输入框附近常驻显示 **今日消耗估算** 和 **本月消耗估算**。插件自动识别 DSH 每次实际调用的模型，分别按输入、输出、缓存命中与缓存写入计价，再合计金额；不是按字数或 token 启发式估算。

点击输入框下方的「知澜估算」胶囊，可查看每个模型的今日/本月金额、调用次数、token 构成，以及学生抵扣金的估算消耗和预计现金支出。抵扣金卡片的大标题会显示当前用户在 DSH 里设置的模型路由名称，而不是固定文字。

> 这是按公开目录价计算的**本机估算**，不是服务商账单，也不能代替卡券中心的真实余额。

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

## 300 元大学生抵扣金怎样估算

「云工开物」高校计划的学生优惠是 **300 元无门槛抵扣金**，不是所有模型永久打三折，也不是充值余额。官方说明的要点：

- 自领取之日起一年内有效，可用于符合条件的后付费模型推理等费用。
- **2026-07-14 及之后领取**的抵扣金，不适用于账单所属产品为「云市场三方」的三方直供模型，例如带 `MiniMax/` 前缀的稀宇科技直供版本。
- 已享受折扣或优惠的账单、Token Plan 订阅费、部分指定商品不适用。具体能否抵扣以服务商账单中的商品名称、优惠字段和卡券中心为准。

官方来源：<https://help.aliyun.com/zh/model-studio/introduction-to-yungongkaiwu>

插件因此分别显示：

- **本机已记录可抵扣**：本机 DSH 记录中，属于公开规则适用范围内且可由抵扣金覆盖的目录价消耗。
- **估算余额**：`300 - 本机已记录可抵扣`，最低为 0。
- **预计现金支出**：不适用抵扣金的第三方直供消耗，加上超过 300 元面额的可抵扣消耗。若抵扣金仍足额覆盖，此数为 ¥0.00。

插件读不到你的领券日期、真实卡券余额、是否在其他软件或设备上使用过、券是否到期，以及是否已享受其他活动折扣。因此余额是**上限估算**，只适合观察本机 DSH 的消耗进度。若你的抵扣金是在 2026-07-14 之前领取并仍可覆盖 `MiniMax/MiniMax-M4`，可把 `coupon.thirdPartyEligible` 设为 `true`。

## 已知边界

- 只统计本机、当前 DSH 数据目录内、provider 为 `aliyun` 的最终模型调用，包含子代理。历史官方账号（`deepseek-account`）或本地 Ollama 等路由不计入。其他会话标题生成、联网搜索等若没有以 `aliyun` 的 `assistant/message` 记录，也不会被计入。
- 采用官方公开目录价；不会自动识别限时活动折扣、节省计划、新用户免费额度、其他代金券、退款或欠费。尤其是官方页面标注的免费额度可能让前若干调用实际为 ¥0，但本插件仍按目录价展示其消耗估算。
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

## 验证

当前共 21 项自动化测试，覆盖：动态名称按路由匹配、不同用户配置得到不同名称、改名后的实时更新、空名称回退与文本清理；忙闲时边界、2026/2027 法定节假日、输入/输出/缓存分项计价、上海时区跨日跨月、启动与实时事件去重、继承历史排除、其他 provider 排除、多模型合计、三方直供与旧券、券耗尽后的自付、未定价模型不入账。

运行：

```text
npm test
```
