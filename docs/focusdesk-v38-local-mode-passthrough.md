# FocusDesk v38 — 本地模式穿透 + 今日待办口径统一

日期：2026-12-24（统一工作台副本 `feature/unified-workbench`）
来源：dogfood QA 第 2 轮报告（`D:\Hermes\workdesk-dogfood-r2\report.md`）Issue #01 / #03

## 改动清单

1. **本地模式穿透外壳（Issue #01，High）**：`init()` 里 getSession 未登录/异常两个分支，若
   `window.top!==window.self && localStorage['workdesk-local-mode']==='1'`
   （外壳点过「本地模式」，同源 localStorage 跨 iframe 可读，无需新桥接键），则调用新增
   `enterLocalSilent()` 静默进入本地模式（与 authLocal 按钮同款副作用：localMode=true、
   hideAuth、放行 authedCallbacks），不再弹全屏登录模态。
   SummaryDesk 同步实施（其 enterLocalSilent 额外调 setUserUi）。
2. **今日待办口径统一（Issue #03，Medium）**：新增单一来源 `todayPendingCount()`
   ＝ v27 的 updateBadges 谓词（主任务：未完成+(overdue/today/doing)；目标子任务叶子：全部未完成）。
   `computeTodayStats().todo` 与 `updateBadges` 均改为调用它，修「顶栏 1+9=10 vs 卡片 16」少报。
   done 侧逻辑不变。
3. 侧边栏版本号 v37 → v38。

## 数据兼容

零迁移。只改 UI 分支判断与计数谓词，不动记录结构、同步映射、墓碑层。

## 验证记录

- `node scripts/extract-inline-scripts.js` 两应用内联脚本语法 OK
- `npx tsc --noEmit` + `npm run assemble` OK
- 浏览器断言（390×844 与 1280×800 双视口，本地 dist http 服务）：
  - 外壳选本地模式 → 目标/总结页签 authMask display:none、无遮挡可交互（修复前 display:flex）
  - 未选本地模式直接嵌 iframe（清 localStorage 标记）→ 登录弹窗照常出现（拦截不回退）
  - 独立打开 focusdesk/summarydesk（top===self）→ 登录弹窗照常出现，行为不变
  - todayPendingCount 对账：seed 夹具（今日到期1+进行中1+远期0+完成今日1+无期子叶2）断言 todo=4 与 badge 一致
- 回归：成就系统桥接不受影响；墓碑 E2E 链路未触碰

## 已知限制

- 穿透判定发生在子应用 init 时：外壳「本地模式→退出→再选本地」期间已挂载的 iframe 不重弹（authEpoch 重挂机制处理登录变化，本地模式切换如发生在使用中，需刷新页签）。
- 用户在子应用自己的登录窗点「本地模式」不会反向写外壳标记（各应用状态独立），仅影响总览文案，无功能问题。
