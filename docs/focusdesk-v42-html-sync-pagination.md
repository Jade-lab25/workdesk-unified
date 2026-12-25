# FocusDesk v42 · SD — 内嵌同步也全量分页

日期：2026-12-25 ｜ 延续 `docs/sync-pagination-fix.md`（门户 src/sync 层）

## 为什么还要这一轮
`src/sync/database.ts` 只覆盖门户壳的下载路径。**FocusDesk 与 SummaryDesk 是 HTML 内嵌 JS，各有自己的云端同步模块**，同样受线上 `db-max-rows=1000` 截断：

- `focusdesk/index.html`：归档区（fd_tasks）、目标（fd_goals）、习惯（fd_habits/fd_habit_logs）、fd_tombstones —— `fetchAll()` 2 处 + `pushAll()` 对账 2 处；
- `summarydesk/index.html`：灵感库（summary_ideas）、工作总结（summary_logs）、总结文档（summary_docs）、sd_tombstones —— `fetchAll()` 2 处 + `pushAll()` 墓碑 1 处。

数据超 1000 条后：归档区老任务、灵感库老点子会"看起来被删了"（其实是没拉回来）；pushAll 的云端 id 对账也会因截断误判。**用户点名要求，2026-12-25 修复。**

## 改法
两个 HTML 各加同语义 ES5 `fetchAllPages(build)`（1000 页循环、不足一页即停、出错整体失败返回 `{data:null,error}`、20 万行保险丝），把上述 7 处整表读全部包上。返回形状与原 supabase builder 一致（`{data,error}`），调用方零改动。

## 验证
- `npm run test:pagination`：断言套件对 **TS 版 + FD HTML 抠出版 + SD HTML 抠出版** 三个实现同跑（2500 行 3 页无重漏 / 空表 1 页 / 整页边界多探 1 次 / 中途出错整体失败）；
- 根 build + assemble 正常；QA 会话四页签轮点零 JS 报错；
- **真实登录会话回归**：FD 侧边栏 v42「已同步」、本地 46 条完好；SD 灵感库/总结 183 行完好；resource 流水显示 fd_*/summary_* 各表请求正常发出、无异常连续翻页。

## 版本
FocusDesk 侧边栏 v41 → **v42**。
