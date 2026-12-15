# dsh-iris-cost-meter

[github.com/Yuntao719/dsh-iris-cost-meter](https://github.com/Yuntao719/dsh-iris-cost-meter) · MIT

输入框下方「几轮几步」那一行末尾的两段小字（保留原轮次/步数/速度，隐藏原来那条 token 总量·缓存命中）：

`本会话 ¥1.635 · 今日 ¥0.789`

- **本会话**：当前会话从日志开头累计的估算花费（安装插件前已有的历史也算）。
- **今日**：**当前会话**今天（北京时间 00:00–24:00）的估算花费；过了零点自动归零（底栏里的「今日」只指当前会话；全部会话合计看卡片「今日消耗白饭」）。

侧栏左下角头像和名称上方还有一张迷你小卡片（`sidebar.footer.action` 列表槽，id `iris-cost-today-all`）：

`● 今日消耗白饭　　¥4.540`

- **今日消耗白饭**（原「今日全部会话」）：当天全部 DSH 会话（包括没在当前页面打开的会话）的估算合计；零点按北京时间切日。侧栏折叠成窄栏时（`wide=false`）不显示。
- 这张卡是「今日消耗白饭」的唯一入口；输入框那行的「今日」只管当前会话。
- **计价时段的小圆灯**：卡片本身是无色的普通液体玻璃（半透明模糊底 + Glassy UI bevel + 1px 蒙版 specular ring + LiquidGlassSkill 的 rim 高光与 `backdrop-filter`）；文字左边有一颗 6px 的圆形指示灯——**高峰黄**、**空闲蓝**。切换时 `background-color` / `box-shadow` 用 900ms `cubic-bezier(0.22,1,0.36,1)` 淡变。输入框底栏不显示 H/L 字母。悬停卡片可看中文/英文的峰谷与估算说明。
- 卡片文字（「今日消耗白饭」）与右侧金额都是 11px，上下 padding 从 8px 收到 6px，比上一版矮一点。值仍 3 位小数、¥、无 ≈。

液玻配方参考（均为 MIT，详见 `THIRD_PARTY_NOTICES.md`）：

- [Glassy UI](https://github.com/alexburlis/glassyui)：面板 bevel（`--glassy-bevel`）与 1px specular ring 的 mask-composite 做法；
- [Liquid Glass Skill](https://github.com/stormaref/LiquidGlassSkill)：三 inset 边缘高光思路与 `backdrop-filter: blur() saturate()` 的玻璃底；
- [kevinbism/liquid-glass-effect](https://github.com/kevinbism/liquid-glass-effect)：纯 CSS glass + inset 内发光的早期参考。

（没有引入它们的 JS/React 运行时；只改写成这张小卡片可用的十几行内联样式，所以不增加依赖。）

悬停有「按官方价目表估算，不是账单」的说明。没有按钮、弹窗、设置页或独立账本文件。

「今日消耗白饭」要算到没在当前页面打开的会话：客户端发现某个列表内的会话还没有本插件的投影值（例如刚装好、旧列表快照里没有这个新 key）时，会调 `sessions.refreshProjections(id)` 让 Host 按日志算出该会话的投影，再通过正常的 `useSessions` 摘要更新合计；客户端 apply 时还调一次 `sessions.refresh()` 拉齐会话列表。

原来的 `usage`（token 总量 · 缓存命中）由本插件用同 `id: 'usage'`、同 `order: 1`、`priority: -1` 的空组件替换，所以**启用本插件时隐藏**，卸载或禁用后自动恢复。`activity`（几轮几步 · tok/s）和右侧上下文百分比没动。

## 算法

- 数据来自会话日志里的 `assistant/message`、`assistant/attempt`、`compaction/summary` 事件里的 token 用量；没有 token 的事件不计。完成消息与同一步骤的流式用量按 DSH `tokenUsage` 投影的替换规则去重，`llm/retry-started` 后重新计；fork 的继承前缀（`inheritedEventCount`）跳过，不重复计。
- 每条用量按它发生时刻的 DeepSeek 官方价和 provider / model 计费。`deepseek-official` 与 `deepseek-account` 按官方价；`ollama` 视为本地零价；其它未知 provider/model 不猜价，金额后带 `?`（视图里的 `unpriced` 为真）。
- 计四个互不重叠的桶：未缓存输入 `inputTokens`、缓存命中 `cacheReadTokens`、缓存写入 `cacheWriteTokens`（DeepSeek 当前为 0；若出现按未命中输入价估）、输出 `outputTokens`（模型 API 的 output 已含 reasoning）。不把 `totalTokens` 再加一遍。
- 内部用整数纳元累计（1 元 = 1,000,000,000 纳元）避免浮点误差；显示保留 **3 位小数**。**这是按官方价目表估算，不是账单**，没有计入账号折扣、赠送余额、汇率等。

### 当前内置价目表（元 / 百万 tokens；空闲 → 高峰）

来源：DeepSeek 官方《模型 & 价格》页面（2026-12-15 核对）。

| 模型 | 缓存命中输入 | 未命中输入 | 输出 |
|---|---|---|---|
| `deepseek-flash`（含仍被接受的 `deepseek-v4-flash` 别名） | 0.02 → 0.04 | 1 → 2 | 4 → 8 |
| `deepseek-v4-pro` | 0.15 → 0.30 | 4.5 → 9 | 13.5 → 27 |

高峰：北京时间周一至周五 09:00–12:00、14:00–18:00（不含中国法定节假日）；其余全为谷时。法定节假日表内置 2026、2027 年（国务院办公厅公告）；2028 年起需补表，未补的年份按周一至周五判定（会标注为没有节假日例外）。周末的调休上班日仍按周末谷价处理。

2026-12-15 后官方改价时修改 `cost.js` 的 `PRICES`；若只改单价，小圆灯和时段规则不用动。

## 安装

这是一个本地 DSH bundle（在 DSH `0.3.0-rc.2` 上开发和实机测试），不是 npm 包。

1. 克隆或下载本仓库，例如放到某个本地目录。
2. 在 DSH 的 profile 里把该目录作为本地 bundle 安装并启用：`plugin_manager` 的 `install_bundle` 接受本目录的绝对路径（装好后在插件列表启用 `dsh-iris-cost-meter`）。手动安装等价于 profile 的 `dependencies["dsh-iris-cost-meter"] = "link:<该目录的绝对路径>"`，并把 `dsh-iris-cost-meter` 加入 profile 的 `dsh.profile.bundles`。
3. 打开或刷新 DSH 页面。启用后输入框下方的读数和侧栏小卡出现；禁用或卸载插件后原读数自动恢复。

## 测试

测试只用 Node 自带的 `assert`，无需安装依赖（Node 18+）：

```sh
node test/cost-model.test.mjs
node test/client-rules.test.mjs
```

`cost-model.test.mjs` 测投影 fold/重试去重/fork 前缀/跨日/未知模型；`client-rules.test.mjs` 测客户端与 Host 的峰谷与切日边界一致。`pnpm test` / `npm test` 会依次跑这两个文件。

## 文件

- `index.js`：Host 端，注册 `irisCostMeter` session projection。
- `cost.js`：价格表、峰谷判定、`irisCostMeter` 的纯 fold 与 view。
- `client.js`：浏览器端，`conversation.composer.dock` 文本、`usage` 隐藏、`sidebar.footer.action` 迷你卡片与峰谷时钟 timer。
- `locale/zh.json`、`locale/en.json`：插件管理页标题与说明。
- `test/`：成本模型和时段规则的 Node 测试。
- `LICENSE`：MIT；第三方液态玻璃 CSS 的归属见 `THIRD_PARTY_NOTICES.md`。

卸载：在「插件」页移除 `dsh-iris-cost-meter`，或在 profile 里用 plugin_manager 移除该 bundle。
