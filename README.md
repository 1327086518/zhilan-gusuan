# 知澜用量估算

知澜 DSH Web 插件：在聊天输入框附近常驻显示 **今日预计应付** 和 **本月预计应付**，自动识别实际模型并计价。点击胶囊可按官方账单的扣减顺序查看：目录原价 → 免费额度 → 活动优惠 → 学生券抵扣 → 预计应付，以及目录用量和模型明细。学生券足额抵扣时，主数字与官方「应付金额」一样为 ¥0.00。

GitHub 仓库：[1327086518/zhilan-gusuan](https://github.com/1327086518/zhilan-gusuan)，中文名「知澜估算」。GitHub 的仓库地址只支持 ASCII 字母、数字和 `-_.`，所以仓库 slug 使用拼音 `zhilan-gusuan`。

![知澜用量估算图标](./icon.svg)

实机深色主题预览（展开后）：![知澜用量估算面板](docs/screenshots/dark-panel.png)

## 功能

- 多模型自动识别与分别计价：输入、输出、缓存命中、缓存写入分项计算。
- 今日、本月的预计应付合计；按北京时间自然日/自然月归属，跨日自动刷新。抵扣金卡片内同时显示扣除免费额度后的目录用量。
- 内置 DeepSeek、GLM、Kimi、MiniMax、Qwen 等截图中模型的价格，并处理 DeepSeek V4.1 Flash 忙闲时价格。
- 按实测官方账单核对并内置 DeepSeek V4.1 Flash 的 **¥1.00 新人免费额度** 与 **1.1% 活动优惠**；学生券只抵扣活动优惠后的金额，预计应付为券后金额。两项均可覆盖配置。
- 抵扣金卡片标题自动显示你在 DSH 模型设置里为计费路由配置的名称；每个使用者看到自己的名称，改名后下一次刷新即更新，不在代码里写死任何人的名称。
- 学生抵扣金按面额 300 元、本机累计消耗顺序扣减；同时显示扣减公式、余额与预计应付。未定价模型只记录 token，不编造金额。
- 无 API Key、无外部请求、无额外依赖；只读 DSH 本机会话里的模型名和 token 计数，不读取消息正文。

> 估算基于公开按量目录价与本机 DSH 用量，不是任何计费主体的官方账单，也不代表真实卡券余额。详细口径、原始价格来源、限制与配置见 [docs/DETAIL.md](./docs/DETAIL.md)。

## 下载与安装

安装包位于 [`dist`](./dist) 目录：

- [dsh-zhilan-meter-0.3.0.zip](./dist/dsh-zhilan-meter-0.3.0.zip)：Windows 推荐。解压后得到 `dsh-zhilan-meter` 文件夹，在 DSH 的「插件」中选择添加本地插件并选中该文件夹。
- [dsh-zhilan-meter-0.3.0.tgz](./dist/dsh-zhilan-meter-0.3.0.tgz)：npm 风格压缩包。解压后选中包含 `package.json` 的目录进行安装。
- [SHA256SUMS.txt](./dist/SHA256SUMS.txt)：两个安装包的 SHA-256 校验值。

两个压缩包都是运行时产物（package name：`dsh-zhilan-meter`，version：`0.3.0`）；完整源码与测试保留在仓库根目录。

## 校验与测试

在仓库根目录或解压后的插件目录运行：

```text
npm run check
npm test
```
