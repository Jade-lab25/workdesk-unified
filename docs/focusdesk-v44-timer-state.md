# FocusDesk v44 — 幽灵计数修复 + 计时运行态交互补全

## 问题与现象（QA 实测）
1. 全新 localStorage 进「今天要处理」：空态显示「还有 1 项任务在排期中」，但侧边栏徽章全 0。
2. 计时运行态交互缺口：异任务 ▶ 重复发起时提示文案不明确；运行中那条若仍显示 ▶（徽章未刷新窗口期）再点会重复发起并切页签，而非就地停止。

## 根因与修法（只改 focusdesk/index.html）
1. 幽灵计数：空态统计 `pendingTotal`/`completedToday`（约 2403–2408 行）未排除 `isRecordHidden(r)`，habit 隐藏系统记录（type=任务、status=待处理）恰好命中。两处 filter 均补 `!isRecordHidden(r)`。
2. 计时态：核查发现 v40/v41 已具备运行态标记（achieveTiming → `.tag-timing` 徽章 + ■）与 storage 事件刷新，实测可用，予以保留并复用；本次在 ▶ 点击处（约 2514–2528 行）：
   - 异任务占用 toast 改为「正在记录「X」，请先在成就·时间记录中结束当前计时」；
   - 命中运行中同一条时，复用现有 `wb-request-timer-stop` 桥就地停止（不新增协议、不切页签）。
   - 关联字段：成就 timeRecords 的 `sourceId`（FD 任务 id），开放会话判据 `!endTime`（成就侧写空串，非 null，同判据兼容）。

## 验证（workdesk-fix-a @127.0.0.1:8771 dist-fix-a，独立 localStorage，真实浏览器）
- #1：全新库空态文案为「所有任务都已处理完毕」，无「还有 1 项」；徽章全 0 一致 ✓（shot_a1_ghostfix.png）。
- #2a：点夹具任务A ▶ → 切成就页签，work-status-app-data 出现 sourceId=fixA 开放记录 ✓。
- #2b：回目标页签 → A 卡 DOM 含 .tag-timing「⏱ 计时中」+ ■、无 ▶，秒数自增 ✓（shot_b_running.png）。
- #2c：计时中点 B ▶ → toast「正在记录「夹具任务A」，请先在成就·时间记录中结束当前计时」，页签未动、仍只有 1 条开放会话 ✓（shot_c_toast.png）。
- #2d：■ 停止 → storage 事件驱动 renderToday，徽章转「今日已计 45秒」、▶ 恢复，无需重进视图 ✓；全程 window.__qa_errors 与 FD iframe 内错误均为空。
- 回归：注入 3 条今日夹具后列表显示 3 条且各卡 ▶ 在（v41 行为未破坏）✓；node --check 内联 JS 全块 PASS；版本标记 v43→v44 ✓。

## 已知边界
- FD 发令到成就落库存在 <1s 窗口期，期间重复点 ▶ 由成就侧单会话策略兜底（实测不产生重复记录）；FD 无法更早感知，属桥接协议既有时序，未扩协议。
