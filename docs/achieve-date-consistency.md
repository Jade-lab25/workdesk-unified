# achieve 日期/时长口径一致性修复（QA 尾巴①②）

日期：2026-12-25 · 关联：dogfood 报告 D:\Hermes\dogfood-output\report.md 尾巴项①②

## 改动清单
1. **DateDetail「时间」视图总时长计入进行中**（原：只算已完成，与 v44 头部口径不一致）
   - `components/DateDetail.tsx`：totalSeconds 与 TimeRecorder 头部同式——已完成 `floor((end-start)/1000)`；进行中 `startTimestamp` 存在时 `floor((Date.now()-startTimestamp)/1000)`，否则 0。
   - 展示单位由 HH:MM（分截断）改为 HH:MM:SS，与头部 formatDuration 一致。
   - 有进行中记录时卡片标题追加「（含 N 条进行中）」；记录行「计时中」徽章带实时秒数。
   - 新增 1s tick（仅当存在进行中记录），总时长与徽章实时走秒。
2. **本地日期替代 UTC 日期**（原：`toISOString().split('T')[0]` 在东八区 00:00–08:00 归前一天）
   - 新增 `utils/localDate.ts` → `localDateStr()`。
   - `App.tsx`：selectedDate 初值。
   - `CalendarView.tsx`：今日高亮 `today`、「回到今天」按钮两处。

## 数据兼容
纯展示/初值层改动，不改存储结构与同步链路；不碰 achievement_logs 与 time_records 写路径。

## 验证记录
- `npx tsc --noEmit`：门户 + achieve 均通过；achieve `npm test` 7/7 全绿。
- 浏览器 E2E（8776 沙箱 origin，本地模式，夹具=已完成 10min+4min、进行中 95s）：
  - 头部 `共 3 条记录 · 总时长: 00:15:44（含 1 条进行中）` ≡ DateDetail 总时长卡 `00:15:44（含 1 条进行中）`。
  - 2.5s 后两处同 tick 至 00:15:53 / 徽章 00:01:53（实时走秒一致）。
  - 夹具已清理，未触云端。
- ②逻辑单测（模拟 UTC+8 凌晨 01:30）：旧口径→前一天 ✗；新口径→当日 ✓。

## 已知限制
- 跨天进行中记录仍只在记录发起日计入（沿用 v44 filteredRecords 口径，账本 aggregateTimeRange 的跨午夜拆分不受影响）。
- DataSync 备份文件名仍用 UTC 日期（纯文件名，无害，未改）。
