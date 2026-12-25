# FocusDesk v43 · SD — 列表翻页控件（UI 分页）

日期：2026-12-25 ｜ 用户点名：归档区 / 灵感库 / 总结列表要有「每页 N 条 + 翻页按钮」

## 与云端分页的区别
- 1cbc64e（v42）修的是**后台下载**分批拉全（不丢数据）；
- 本次是**前台展示**翻页控件（长列表不刷一屏、可跳页）。两者互补，都要。

## 实现
两个 HTML 各内嵌一份同构 `Pager`（ES5，IIFE 内定义在使用方 script 块顶部）：
- `Pager.slice(key, items)` → `{items(当前页), page, pages, per, total}`，页码越界自动回夹；
- `Pager.bar(key, pg)` → «首页 ‹上页 x/y 下页› 末页» + 每页(20/50/100) + 共N条；
- `Pager.bind(container, key, rerender)` → 点击/换页大小自绘；
- 每页数按列表 key 持久化 localStorage `pager:<key>:per`；页码会话内记忆；
- 筛选变化（归档归属 / 灵感标签方向 / 报告时间范围）`Pager.reset(key)` 回第 1 页。

接入三处：FD `renderArchive`（key=archive）、SD `renderIdeas`（ideas）、SD `renderReports`（reports）。

## 验证（QA 会话真实操作）
- 归档区 22 条：每页20 → `1/2` 显示20条 → 下页 `2/2` 显示2条 ✓
- 灵感库 85 条：每页20 → `1/5`；末页 → `5/5` 显示5条（4×20+5=85 ✓）
- 报告列表 25 条：每页20 → `1/2` 显示20条 ✓
- 回归：v41 计时按钮 17/17 仍在（切回今天视图后），四页签轮点零 JS 报错；
  内嵌 script 全块 `node --check` 通过；build+assemble 正常。

## 版本
FocusDesk v42 → **v43**。
