# FocusDesk v36 改动记录：长期打卡升级（短期挑战 + 结束归档 + 成果记录）

- 版本：v35 → v36（侧边栏底部可见版本号）
- 范围：仅改动 `focusdesk/index.html` 单文件；不涉及 achieve、summarydesk、导航页、部署配置；无新增依赖
- 数据层：完全复用现有 `State.records` / `saveLocal` / `addRecord` / `updateRecord` / `WB_Cloud` 同步链路，**未新增 Supabase 表或字段**，习惯与日志仍存于隐藏系统记录 `__focusdesk_habits__` 的 note 围栏

---

## 一、要解决的问题

1. 旧版「删除」会把打卡项目连同全部历史记录一起物理删除，无法只结束项目而保留记录。
2. 只有无截止日期的长期打卡，缺少有明确周期和目标的短期挑战，难以坚持。
3. 打卡只有日期，无法记录每次的数量（页数/分钟）和感悟。

## 二、本轮改动清单

### 1. 两类打卡并存：长期打卡（habit）与短期挑战（challenge）

- 习惯定义新增 `kind: 'habit' | 'challenge'`。旧数据无该字段，`normHabit` 一律归一为 `habit`、`status:'active'`，零迁移。
- 挑战专属字段：`startDate` / `endDate`（周期）、`cadence`（daily 每天 / weekly 每周 N 次 + `perWeek`）、`dayTarget`（累计天数目标）、`amountTarget` + `amountUnit`（可选的累计数量目标与单位）、`noteRequired`（感悟是否必填）。
- 编辑器顶部新增「类型」选择；新建可选长期打卡或短期挑战，编辑时锁定类型，避免互转污染统计口径。

### 2. 双目标与三态结算

- 挑战可同时挂「天数目标」和「数量目标」。
- 判定口径：两个目标都达标 = `success`（挑战成功）；只达一个 = `partial`（部分完成）；都没达 = `failed`（未达标）。只设一个目标时按该目标判定。
- 天数按**累计天数**计数，中断不清零；连续天数（`getHabitStreak`）和历史最长连续（`getHabitBestStreak`）仅作展示，不参与成败判定。

### 3. 到期自动结算（声明式对账，幂等多端一致）

- 新增 `reconcileChallenges()`，在 `renderAll()` 中与 `reconcileRecurring()` 并列调用。
- 渲染时发现 `endDate < 今天` 且仍为 active 的挑战，自动置为 `closed`、写 `closedAt` 和结算 `result`。纯静态页无后端时钟，靠打开/渲染触发，重复执行幂等。
- 到期未达标也保留完成率，归档可回看，可一键续期。

### 4. 「结束」与「删除」分离（核心诉求）

- 今日区卡片原来的「删除」改为「结束」：只把 `status` 置为 `closed`，**不删除任何日志**。
- 「彻底删除」保留在已结束视图和编辑器内，红色危险操作，二次确认文案明确显示将删除的记录条数，并提示改用「结束」。
- 已结束的长期打卡可「重新开启」（同 id 延续，旧日志保留）；已结束挑战可「一键续期」。

### 5. 一键续期 = 新开一轮

- `renewChallenge()` 基于旧挑战的目标与周期长度，生成**新 id、新周期**的 active 挑战；旧挑战完整保留在归档，每一轮可独立回看。不延长旧记录，避免截止日失去约束力。

### 6. 打卡录入弹窗（数量 + 感悟）

- 新增 `#checkinMask` 弹窗与 `markHabitDone / confirmCheckIn / closeCheckIn`。
- 挑战设了数量目标时，每次打卡「本次数量」必填；`noteRequired` 开启时感悟必填，未填拦截并 toast。
- 长期打卡无数量目标时弹窗可直接确认，行为与旧版一键打卡一致。
- 日志新增可选字段 `amount`、`note`，由 `normHabitLog` 归一；旧日志无字段时补 `amount:null / note:''`。

### 7. 今日区卡片升级

- 只展示 `status !== 'closed'` 的项目；已结束的进入侧边栏新视图。
- 挑战卡片带橙色「挑战」标签、截止倒计时（剩余 N 天 / 今天截止 / 已到期）、连续天数、天数与数量双进度条。
- 长期打卡卡片保持原样式与累计统计。

### 8. 侧边栏新增「已结束挑战」视图

- 桌面侧边栏与移动 tabbar 各新增一个入口（`data-view="challenges"`），带徽标显示已结束数量。
- 视图按结束时间倒序列出已结束的挑战和长期打卡：结算徽章（成功/部分完成/未达标）、周期、天数与数量完成度、最长连续、双进度条、打卡时间线（倒序，含每次数量与感悟）。
- 每张卡片提供：挑战「一键续期」/ 长期打卡「重新开启」、查看编辑、彻底删除。

### 9. 顺带修复的存量隐患：`loadHabits()` 不解析 note 围栏

- 旧实现 `loadHabits` 直接读 `rec.habits / rec.habitLogs` 字段；但云端拉取或备份恢复后的记录可能只有 note 围栏、字段尚未解析，导致打卡数据「看不见」。
- 改为字段缺失时回退 `parseHabits(rec.note) / parseHabitLogs(rec.note)`，并统一过 `normHabit / normHabitLog` 后回写，保证后续保存拿到完整对象。

### 10. 版本号

- 侧边栏底部 `v35` → `v36`。

---

## 三、数据结构（在现有数组上扩展，旧字段全保留）

`habits` 每条新增字段：

```js
{
  kind: 'habit' | 'challenge',
  status: 'active' | 'closed',
  closedAt: null | 'YYYY-MM-DD',
  result: null | 'success' | 'partial' | 'failed',
  startDate, endDate,        // 挑战周期
  cadence: 'daily' | 'weekly',
  perWeek: null | number,    // weekly 节奏的每周次数
  dayTarget: null | number,  // 累计天数目标
  amountTarget: null | number,
  amountUnit: string,        // 页 / 分钟 / 次
  noteRequired: boolean
}
```

`habitLogs` 每条新增两个可选字段：

```js
{ amount: null | number, note: string }
```

兼容策略：`normHabit` / `normHabitLog` 对所有新字段给默认值；旧客户端不识别新字段时，因数据仍在同一条隐藏记录、同一围栏内，旧版只会忽略未知字段，不影响打开。

## 四、验证记录

### 已实际执行

1. **内联脚本语法检查**：提取 2 个无 src 的内联 `<script>` 块（主应用 193,168 字符 / WB_Cloud 25,441 字符），`node --check` 均通过。
2. `git diff --check`：`DIFF-CHECK CLEAN`，无尾随空白/冲突标记。
3. **隔离浏览器冒烟（file 页面 + 独立 localStorage，测后已清空）**，共 31 项断言全部 PASS，覆盖：
   - 旧 v35 数据迁移：老 habit 归一为 active/habit、老日志补 amount/note 默认值、今日区正常渲染、无已结束徽标。
   - 编辑器新建挑战：双目标、单位、感悟必填字段正确落库。
   - 打卡弹窗：数量必填拦截、感悟必填拦截、填写后成功写入 amount/note、当日重复打卡拦截。
   - 双目标判定：14 天 ×20 页=280 页判 partial，补到 300 页判 success，无日志判 failed。
   - 到期对账：过期挑战自动 closed + 写 result/closedAt，重复执行幂等。
   - 结束：状态置 closed 且日志条数不变；今日区只显示 active 项目。
   - 续期：生成新 id 的 active 挑战、目标继承、旧挑战仍归档。
   - 已结束视图：续期按钮、打卡时间线（含感悟）渲染正常；徽标数量正确。
   - 持久化往返：保存后从 localStorage 系统记录重新 parse，挑战数、日志数、status/result/目标、amount/note 全部保留。
   - 真实 `switchView('challenges')` 路径：导航高亮、页面标题、内容正确。
4. 截图核对已结束视图：结算徽章、双进度条、时间线、按钮无样式错乱或文字溢出。

### 未做的验证（如实说明）

- 未做真实 Supabase 推送 / 双端合并实测。新字段随现有 note 围栏 JSON 走 `WB_Cloud` 的 LWW 合并，同步兼容性是基于现有字段映射的静态推断，未联网验证。
- 未跑门户级 `npm` 构建（本应用为无构建单文件静态页，不适用）。

## 五、已知限制 / 残留风险

1. 所有习惯与日志仍挤在一条隐藏记录的 note JSON 中。挑战和日志大量增长后该记录会变大，影响同步载荷但不影响功能；当前规模无虞，未来上百挑战/上千日志时再考虑拆独立表。
2. 多端同时编辑同一条习惯定义时，按整条记录 LWW 合并，后保存者整体覆盖，不做字段级合并（与 v35 元数据记录行为一致）。
3. 挑战进行中允许直接编辑目标，不做修改审计留痕。
4. 隐藏记录仍会出现在 `fd_tasks` 表与备份文件中（界面不可见），外部读表统计需继续沿用 `title LIKE '__%'` 过滤约定。

---

## 六、Claude Code 独立审查与修复（第二轮）

完成首轮自测后，用 Claude Code（plan 模式、仅 Read/Grep、禁止写）对 v36 改动做只读审查。报告确认 6 个问题，**已逐条回代码核实并全部修复**，修复后重新 `node --check`、`git diff --check` 与浏览器回归（9 项断言全过）。

### 关键认知修正

审查推翻了首轮文档的一个错误假设：习惯数据**不是只走 `__focusdesk_habits__` 的 note 围栏同步**，云同步实际走独立表 `fd_habits` / `fd_habit_logs` 的行映射（`habitToRow`/`habitFromRow`、`pushAll`/`fetchAll`）。原映射只覆盖 weekday/count 长期打卡字段，会裁掉全部 v36 新字段。

### 已修复清单

| # | 严重度 | 问题 | 修复 |
|---|---|---|---|
| 1 | 严重 | 挑战字段不上云，首次同步后本机挑战被静默降级为无周期死项目、已结束项目复活 | 新建 `fd-habit-challenge-v36.sql` 给两表加列；补全 `habitToRow`/`habitFromRow` 双向映射；`mergeHabitSysRec` 平局时保留字段更全（含挑战字段）的一方 |
| 2 | 高 | 日志 amount/note 不上云、被回拉抹掉 | 日志 push/fetch 双向映射补 amount/note；合并平局保留含 amount/note 的版本 |
| 3 | 高 | result 一次冻结，迟到日志不重判，徽章与进度矛盾 | `reconcileChallenges` 对 closed 挑战每次按当前日志实时重判 result（closedAt 仍固化） |
| 4 | 中 | 月统计分子含 closed、分母排除 closed，完成率可超 100% | 分子分母同口径，都排除已结束项目 |
| 5 | 中 | 已结束项目仍能经日历入口写入新日志 | `markHabitDone` 开头拦截 closed，并校验挑战在周期内 |
| 6 | 低 | `challengeBarHTML` 的 unit/label 未转义（备份导入可触发 XSS） | 统一 `escapeHtml` |

附带数据卫生：SQL 中补建 `(user_id, habit_id, log_date)` 唯一索引（代码注释一直声称存在但实际未建）。

### 需要人工执行的数据库变更（重要）

代码已按新列读写，但 **Supabase 表必须先加列，否则云端 upsert 会因未知列报错**。在 Supabase SQL Editor 执行仓库根目录的：

```
fd-habit-challenge-v36.sql
```

该脚本幂等（全部 `IF NOT EXISTS` / `DROP ... IF EXISTS`），含：`fd_habits` 加 12 个挑战列、放宽 mode CHECK 增加 `challenge`、加 kind/status CHECK；`fd_habit_logs` 加 amount/note；补唯一索引。

**部署顺序**：先执行 SQL 加列 → 再发布 v36 前端。若先发布前端而表未加列，挑战的云端写入会失败（本地 localStorage 仍正常，不丢数据，界面会提示同步异常）。

### 仍未做的验证

- 真实 Supabase 双端同步（加列后需两台浏览器登录同账号实测，验证步骤见下）。建议执行 SQL 后按此回归：A 端建双目标挑战→打卡含数量+感悟→等一个同步周期→B 端核对字段/进度/感悟完整，A 端轮询后确认未被降级。
