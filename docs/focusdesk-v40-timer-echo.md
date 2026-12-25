# FocusDesk v40 — 外部计时双向化

## 背景（用户真机反馈，2026-12-25）
v39 只做了"发起"：目标页签 ▶ 能跳转成就计时，但 ①结束只能在成就侧 ②计时情况不回显目标看板。v40 补齐双向。

## 行为
- **发起**：任务卡 ▶ → 外壳写 `wb-timer-pending` + 切成就页签（同 v39）。
- **回显**：该任务有进行中的外部计时 → 卡片显示红色「⏱ 计时中 M:SS」徽章（每秒跳秒，只改文本不重渲染）；当日已结束的计时合计显示「今日已计 X分/X秒」。
- **就地停止**：徽章旁 ■ → 外壳写 `wb-timer-cmd`{action:'stop',sourceId,ts} → 成就消费执行 `stopExternalTimer(sourceId)`。**不切页签**；成就 iframe 未挂载时外壳静默挂载（隐藏）由其挂载时兜底消费。
- **占用明示**：别的任务占着唯一计时位时点 ▶ → toast「先结束「××」的计时」，不再静默失败。
- **联动刷新**：成就写 `work-status-app-data` → 同源 storage 事件 → FD 今日视图 renderToday（仅在 today 视图，防串页渲染）。

## 数据契约
- FD 读成就 localStorage 键 `work-status-app-data`（**只读不回写**，数据主权在成就，避免双写冲突）。
- 新键：sessionStorage `wb-timer-cmd`（消费即删，TTL 30s，与 `wb-timer-pending` 同规则）。
- 消息类型：`wb-request-timer-stop`（FD→壳）、复用 `wb-timer-tick`（壳→成就唤醒）。
- 成就新 store 动作：`stopExternalTimer(sourceId)`（只结束 !endTime && sourceId 匹配的外部记录）。

## 改动清单
- `focusdesk/index.html`：`achieveTiming`/`achieveAnyOpen`/`fmtElapsed`/`fmtDurMin` 助手；卡片徽章+■渲染；■绑定；▶占用前置检查；init 挂 storage 监听+1s tick；`.tag-timing/.tag-timed` CSS；侧边栏 v40。
- `achieve/src/store/index.ts`：`stopExternalTimer` + 导出。
- `achieve/src/App.tsx`：消费 effect 扩展为双键（cmd 优先，其次 pending）。
- `src/App.tsx`（壳）：`wb-request-timer-stop` 分支（写命令键、静默挂载、发 tick，不切页签）。

## 验证记录（workdesk-qa @127.0.0.1:8766，2026-12-25）
- 场景A：▶→切成就→回目标：徽章 0:02→0:05 跳秒 ✓；■：页签未动、记录 closed 6s、徽章→「今日已计」✓、cmd 键消费 ✓
- 场景B（刷新后成就未挂载）：徽章仍在（0:06）→ ■ → 静默挂载完成停止（closed 7s，页签保持目标）✓「今日已计 7秒」
- 场景C：t1 计时中点 t2 ▶ → toast「先结束「写Q1技术规划」的计时」，记录仍 1 条 ✓；成就侧「结束记录」→ FD 徽章消失、双卡恢复 ▶、「今日已计 42秒」✓
- 手机 390×844：■ 26×32px、徽章在卡内、无双层溢出 ✓
- 回归：achieve npm test 7 套件全绿；extract-inline-scripts OK；根 build+assemble OK

## 已知限制
- 「今日已计」按记录起始日的本地日归集；跨天进行中的计时只显徽章不拆日。
- 拆解子任务叶子无计时按钮（v39 既定，叶子 id 不稳定）。
- **测试坑（本次踩实）**：懒挂载 iframe 的 index.html 会被 Chrome 启发式缓存，`Page.reload(ignoreCache)` 不覆盖 reload 之后才创建的资源——QA 换包后必须 `Network.clearBrowserCache` 再测，否则会拿旧 bundle 误判功能坏了。**生产发布同理：index.html 必须 no-cache**（宝塔 Nginx 配置记得加）。
