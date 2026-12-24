# FocusDesk v39 — 任务卡「▶ 到成就系统计时」（二期第二步）

日期：2026-12-24 ｜ 分支：feature/unified-workbench ｜ 前置：云 `time_records` 已加 `source`/`source_id` 列（用户 2026-12-24 SQL 执行并验证）

## 用户动线

「今天要处理」列表的主任务卡（仅 TYPE_TASK、仅嵌在统一工作台外壳内）多一个 ▶ 图标按钮。点击后：

1. FocusDesk 向外壳 `postMessage({type:'wb-request-timer', sourceId, title})`（同源，任务状态本身不变）；
2. 外壳写 sessionStorage 交接键 `wb-timer-pending`（带 ts）→ 切「成就」页签 → 150ms 后向成就 iframe 发 `wb-timer-tick` 唤醒信号；
3. 成就应用消费：已挂载走消息、未挂载走本组件挂载 effect 读键（TTL 30 秒防陈旧请求复活）。单一真源是键本身，双通道不会重复起计时；
4. 计时横幅显示「正在记录：<任务标题>（来自目标系统）」，照常点「结束记录」收口。

## 数据契约（不另造格式，沿用既有同步链路）

- 新记录：`content=任务标题`、`source='focusdesk'`、`source_id=任务id`、`todoId:null`（todo_id 语义仍专指成就自己的待办，不混用）；
- `startExternalTimer` 防重规则：已有未结束记录时——同任务返回现有 id（幂等）、异任务返回 null 不打断（v1 保守策略，切任务须先手动结束）；
- 进行中的记录不同步（既有规则：endTime 为空不推云），结束后标脏由既有 upsert 推 `source`/`source_id`（sanitizeForSync 无列白名单，camelToSnake 自动映射，已核）；
- **不触碰成就值结算**（时间记录本就不进 achievement_logs，红线）。

## 改动清单

- `achieve/src/types/index.ts`：TimeRecord 增可选 `source`/`sourceId`
- `achieve/src/supabase/types.ts`：云端行类型同步增列
- `achieve/src/store/index.ts`：新增 `startExternalTimer(sourceId, title)`
- `achieve/src/App.tsx`：外部计时消费 effect（消息 + 挂载读键双路径）
- `achieve/src/components/TimeRecorder.tsx`：横幅「（来自目标系统）」后缀
- `src/App.tsx`（外壳）：`wb-request-timer` 转发 effect；iframe 加 `data-tab` 属性
- `focusdesk/index.html`：任务卡 ▶ 按钮 + 事件绑定；侧边栏版本 v39

## QA 记录（2026-12-24，8766 本地模式，真实浏览器）

- ▶ 渲染条件正确（嵌入才显示、仅任务）；点击后 ≤1s 切「成就」，横幅带任务名与来源后缀 ✓
- 防重复：计时进行中点其他任务 ▶ / 同任务重复点 → 记录总数保持 1 ✓
- 结束：endTime 落上（23s）、is_dirty=true 待推 ✓
- 手机 390×844：今日条目 4 按钮无溢出、无横向滚动 ✓
- 全程 console 无报错；测试夹具已清理 ✓
- 回归：achieve npm test 7/7 通过（成就值红线未动）✓
- 待办验收项：用户真实登录用一次后，云端只读核一条带 `source='focusdesk'` 的行
