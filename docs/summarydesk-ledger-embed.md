# SummaryDesk — 生成日报/周报自动带出统一计时账本

## 目的
二期"复盘自动算数"的收口环节：用户写日报时系统自动给出真实时间投入，不再手算。

## 改动（仅 summarydesk/index.html，三处）
1. 新增 `externalLedgerText(start, end)`：只读聚合同源 `work-status-app-data.timeRecords`（与外壳 TodayLedger 同口径：startTimestamp 数字优先、退回 startTime 解析；归日按段开始时刻；进行中段按 now 计；坏数据跳过）。按任务名分组按时长倒序，产出如：
   ```
   【时间账本（系统自动汇总，来自统一工作台计时）】合计 30分钟 · 3 段
   - 在途库存要计算：25分钟（2段，中断1次）
   - 3欧税金计算：5分钟（1段，进行中）
   ```
2. `buildPrompt`：素材之后追加账本段（有则加）。
3. `focusReq` 增加约束：有【时间账本】时它是时间投入唯一数据源、逐项列出、禁止改写数字；"省略该节"条件改为"无专注数据**且**无账本"。

## 边界
- 纯只读：不写回、不进 sdw 存储、不参与 SummaryDesk 同步层与报告存档（账本随生成的日报正文进入报告文本，属正常素材）。
- 多设备一致性：timeRecords 由 achieve 同步链路负责；SD 读的是本机缓存。未同步的当日记录照常计入（本机产生的），换设备所见的当日账本可能不同步——记录同步后即一致。

## 验证
- Node 单测（scratch/ledger_sd_test.js，从 HTML 抠函数直跑）：25分钟/2段/中断1 聚合、进行中按 now、跨日排除、坏数据跳过、空返回 ''，全绿。
- `extract-inline-scripts.js` 8 块语法 OK；根 build + assemble 通过；dist 页面含 3 处引用。
- 页面冒烟：总结页签加载正常、无 JS 报错。
