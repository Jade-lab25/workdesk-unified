import assert from 'node:assert/strict';
import { readModuleCaches, mergeById, aggregateTodayTime, aggregateTimeRange, ledgerRangeBounds, FOCUS_BASELINE_MS, readTimeRecords } from '../../src/sync/utils/moduleCaches.ts';

// localStorage mock（moduleCaches 在调用时读取，可在 import 后注入）
const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};

// 1. 空存储 → 全空，不抛错
let c = readModuleCaches();
for (const key of ['fdGoals', 'fdTasks', 'fdHabits', 'fdHabitLogs', 'summaryDocs', 'summaryIdeas', 'summaryLogs']) {
  assert.deepEqual(c[key], [], `empty storage: ${key}`);
}

// 2. FocusDesk：哨兵行排除、习惯从哨兵提取、删除台账过滤
store['wb_focusdesk_v1'] = JSON.stringify([
  {
    id: 'sentinel', title: '__focusdesk_habits__', type: '任务', status: '待处理',
    habits: [{ id: 'h1', name: '早起', createdAt: '2026-12-01T00:00:00Z' }],
    habitLogs: [{ id: 'hl1', habitId: 'h1', date: '2026-12-20' }],
  },
  { id: 'g1', title: '年度目标', type: '目标', status: '进行中', createdAt: '2026-11-01T00:00:00Z' },
  { id: 't1', title: '任务A', type: '任务', status: '待处理', createdAt: '2026-12-20T00:00:00Z' },
  { id: 't2', title: '已删任务', type: '任务', status: '待处理', createdAt: '2026-12-21T00:00:00Z' },
]);
store['wb_focusdesk_deleted'] = JSON.stringify({ t2: '2026-12-22T00:00:00Z' });
c = readModuleCaches();
assert.deepEqual(c.fdGoals.map(i => i.id), ['g1']);
assert.deepEqual(c.fdTasks.map(i => i.id), ['t1'], '哨兵与已删除任务必须排除');
assert.deepEqual(c.fdHabits.map(i => i.id), ['h1']);
assert.deepEqual(c.fdHabitLogs.map(i => i.id), ['hl1']);
assert.equal(c.fdTasks[0].is_dirty, false, '模块缓存记录不得被门户同步引擎判为 dirty');
assert.ok(c.fdTasks[0].synced_at, '补齐 synced_at 以绕开 neverSynced 误判');

// 3. SummaryDesk：sdw:v1:rows 是 {rid: 行} 对象；log→日志、report→文档、idea/material→灵感
store['sdw:v1:rows'] = JSON.stringify({
  l1: { rid: 'l1', type: 'log', title: '日志', updatedAt: '2026-12-20T00:00:00Z' },
  i1: { rid: 'i1', type: 'idea', title: '灵感', updatedAt: '2026-12-20T00:00:00Z' },
  d1: { rid: 'd1', type: 'report', title: '周报', updatedAt: '2026-12-20T00:00:00Z' },
  m1: { rid: 'm1', type: 'material', title: '素材', updatedAt: '2026-12-20T00:00:00Z' },
  l2: { rid: 'l2', type: 'log', title: '已删日志', deleted: true, updatedAt: '2026-12-21T00:00:00Z' },
});
c = readModuleCaches();
assert.deepEqual(c.summaryLogs.map(i => i.id), ['l1'], '软删行必须排除');
assert.deepEqual(c.summaryIdeas.map(i => i.id).sort(), ['i1', 'm1']);
assert.deepEqual(c.summaryDocs.map(i => i.id), ['d1']);

// 4. 损坏 JSON → 降级为空，不抛错
store['wb_focusdesk_v1'] = '{broken';
store['sdw:v1:rows'] = 'not json';
c = readModuleCaches();
assert.deepEqual(c.fdTasks, []);
assert.deepEqual(c.summaryLogs, []);

// 5. mergeById：按 id 去重，updatedAt 新者胜；时间相同取门户版本
const merged = mergeById(
  [{ id: 'x', title: '旧', updatedAt: '2026-12-01T00:00:00Z' }, { id: 'y', title: '仅门户' }],
  [{ id: 'x', title: '新', updatedAt: '2026-12-20T00:00:00Z' }, { id: 'z', title: '仅模块' }],
);
assert.equal(merged.length, 3);
assert.equal(merged.find(i => i.id === 'x').title, '新');
assert.ok(merged.find(i => i.id === 'y') && merged.find(i => i.id === 'z'));
const tie = mergeById(
  [{ id: 'k', title: '门户', updatedAt: '2026-12-20T00:00:00Z' }],
  [{ id: 'k', title: '模块', updatedAt: '2026-12-20T00:00:00Z' }],
);
assert.equal(tie[0].title, '门户', '时间相同取门户版本（带同步状态字段）');

// 6. 三期今日账本：同任务两段合并计打断、跨日归日、进行中按 now、坏数据容错
const H = 3600_000;
const anchor = new Date(); anchor.setHours(12, 0, 0, 0); // 锚在正午，规避凌晨跑测的跨日边界
const nowTs = anchor.getTime();
localStorage.setItem('work-status-app-data', JSON.stringify({
  timeRecords: [
    { id: 'r1', content: '写规划', source: 'focusdesk', sourceId: 't1', startTimestamp: nowTs - 7200_000, endTime: new Date(nowTs - 5400_000).toISOString() },
    { id: 'r2', content: '写规划', source: 'focusdesk', sourceId: 't1', startTimestamp: nowTs - 1800_000, endTime: new Date(nowTs - 600_000).toISOString() },
    { id: 'r3', content: '面试', source: 'focusdesk', sourceId: 't2', startTimestamp: nowTs - 1200_000, endTime: '' },
    { id: 'r4', content: '昨日已结', startTimestamp: nowTs - 30 * H, endTime: new Date(nowTs - 29 * H).toISOString() },
    { id: 'r5', content: '时钟漂移', startTimestamp: nowTs + 30 * H, endTime: new Date(nowTs + 31 * H).toISOString() },
    null, { id: 'r6' }, { id: 'r7', startTimestamp: 'not-a-date' },
  ],
}));
const led = aggregateTodayTime(readTimeRecords(), nowTs);
assert.equal(led.rows.length, 3, '往日剔除、坏行跳过（漂移段时长钳0仍在账）');
const t1 = led.rows.find(r => r.key === 'fd:t1');
assert.equal(t1.segments, 2, '同任务两段=一次打断');
assert.equal(t1.ms, 3_000_000, '两段之和 (1800s+1200s)');
assert.ok(!t1.open);
const t2 = led.rows.find(r => r.key === 'fd:t2');
assert.ok(t2.open && t2.ms === 1200_000, '进行中按 now 计');
const drift = led.rows.find(r => r.key === 'c:时钟漂移');
assert.ok(drift && drift.ms === 0, '未来时间钳到 0 不产生负时长');
assert.equal(led.totalMs, 4_200_000);
assert.equal(led.segments, 4);
assert.equal(led.openCount, 1);
// 空/坏 JSON 降级
localStorage.setItem('work-status-app-data', '{坏掉的');
assert.deepEqual(aggregateTodayTime(readTimeRecords(), nowTs).rows, [], '坏 JSON 降级空账本');
localStorage.setItem('work-status-app-data', JSON.stringify({ todos: [] }));
assert.equal(readTimeRecords().length, 0, '缺 timeRecords 字段返回空数组');

// 7. 三期第二步：日/周/月 三档聚合（周一起始、跨月、按天切开、覆盖率与专注占比）
const M = 60_000, HR = 3600_000;
const at = (y, m, d, h, mi = 0) => new Date(y, m - 1, d, h, mi, 0, 0).getTime();
const iso = (t) => new Date(t).toISOString();

// 7a. 区间边界：2026-12-25 是周五 → 周一起 12-21、止 12-28；周日仍属本周
const fri = at(2026, 12, 25, 12);   // 锚正午，凌晨跑测不会跨日
const wb = ledgerRangeBounds('week', fri);
assert.equal(new Date(wb.start).getDay(), 1, '周首日必须是周一');
assert.ok(wb.start < wb.end && wb.end - wb.start === 7 * 24 * HR, '周区间恰好 7 个本地日');
assert.equal(new Date(wb.start).getDate(), 21);
assert.equal(new Date(wb.end).getDate(), 28);
const sunB = ledgerRangeBounds('week', at(2026, 12, 27, 12)); // 周日回退到同一个周一
assert.equal(sunB.start, wb.start, '周日归属本周（不新开一周）');
const mb = ledgerRangeBounds('month', fri);
assert.equal(new Date(mb.start).getDate(), 1, '月起算于 1 号零点');
assert.equal(new Date(mb.end).getMonth(), 0, '12 月的右开边界落到 1 月');
const janB = ledgerRangeBounds('month', at(2026, 1, 15, 12));
assert.equal(new Date(janB.start).getFullYear() + '-' + new Date(janB.end).getMonth(), '2026-1', '跨年 1 月边界');
const tb = ledgerRangeBounds('today', fri);
assert.equal(tb.end - tb.start, 24 * HR, '今天=本地日 24 小时窗口');

// 7b. 周视图：同任务跨天合并、跨日进行中段按天切开、区间外记录剔除
const wkRecords = [
  { id: 'w1', content: '写周报', startTimestamp: at(2026, 12, 21, 9), endTime: iso(at(2026, 12, 21, 11)) },   // 周一 2h
  { id: 'w2', content: '写周报', startTimestamp: at(2026, 12, 22, 9), endTime: iso(at(2026, 12, 22, 10)) },   // 周二 1h
  { id: 'w3', content: '面试', sourceId: 't3', startTimestamp: at(2026, 12, 23, 14), endTime: iso(at(2026, 12, 23, 15) + 30 * M) }, // 周三 1.5h
  { id: 'w4', content: '线上支持', sourceId: 't9', startTimestamp: at(2026, 12, 24, 23), endTime: '' },        // 周四 23 点起未关 → 切 1h + 12h
  { id: 'w5', content: '上周日的事', startTimestamp: at(2026, 12, 20, 10), endTime: iso(at(2026, 12, 20, 12)) }, // 上周日：不在本周
  { id: 'w6', content: '下周一的事', startTimestamp: at(2026, 12, 28, 10), endTime: iso(at(2026, 12, 28, 11)) }, // 未来：不进账
  { id: 'w7', content: '坏行', startTimestamp: 'not-a-date' },
  null,
];
const wk = aggregateTimeRange(wkRecords, 'week', fri);
assert.equal(wk.days.length, 7, '周视图恒 7 柱（空天占位）');
assert.equal(wk.days[0].iso, '2026-12-21');
assert.equal(wk.days[6].iso, '2026-12-27');
assert.equal(wk.totalMs, 17.5 * HR, '2h+1h+1.5h+13h（进行中算到 now）');
assert.equal(wk.segments, 4, '区间外/坏行不进段数');
assert.deepEqual(wk.rows.map(r => r.label), ['线上支持', '写周报', '面试']);
assert.deepEqual(wk.rows.map(r => r.ms), [13 * HR, 3 * HR, 1.5 * HR], '同任务跨天合并');
assert.equal(wk.rows.find(r => r.key === 'c:写周报').segments, 2);
assert.equal(wk.openCount, 1);
assert.ok(!wk.rows.some(r => r.label === '上周日的事' || r.label === '下周一的事'), '区间外记录必须剔除');
assert.equal(wk.days[0].ms, 2 * HR);
assert.equal(wk.days[1].ms, 1 * HR);
assert.equal(wk.days[3].ms, 1 * HR, '跨日进行中段：周四只拿 23→24 的 1 小时');
assert.equal(wk.days[4].ms, 12 * HR, '跨日进行中段：周五拿 0→12 的 12 小时');
assert.equal(wk.days[3].segments, 1, '段数按开始时刻归日：未关段整段记在周四');
assert.equal(wk.days[4].segments, 0, '周五只分到时长，不再重复计一段');
assert.equal(wk.days.reduce((s, d) => s + d.segments, 0), wk.segments, '柱状段的总和=区间段数');
assert.equal(wk.days.reduce((s, d) => s + d.ms, 0), wk.totalMs, '趋势柱之和必须等于总量');
assert.equal(wk.days[5].isFuture && wk.days[6].isFuture, true, '周六周日未到');
assert.equal(wk.days[4].isToday, true);
assert.equal(wk.elapsedDays, 5, '分母只算已过天数（含今天）');
assert.equal(wk.activeDays, 5);
assert.equal(wk.coverage, 1, '周一到周五每天都有记录');
assert.equal(wk.avgActiveDayMs, 3.5 * HR);
assert.equal(Math.round(wk.focusRatio * 10000) / 10000, 3.5 * HR / FOCUS_BASELINE_MS, '专注占比=日均÷8h');

// 7c. 月视图：覆盖整月天数、上旬空天占位、区间前开始的段丢弃、覆盖率 <1
const moRecords = wkRecords.concat([
  { id: 'm1', content: '月初复盘', startTimestamp: at(2026, 12, 3, 10), endTime: iso(at(2026, 12, 3, 12)) },  // 12-03 2h
  { id: 'm2', content: '跨月没关', startTimestamp: at(2026, 11, 30, 22), endTime: '' },                       // 11 月开的计时
]);
const mo = aggregateTimeRange(moRecords, 'month', fri);
assert.equal(mo.days.length, 31, '12 月 31 柱');
assert.equal(mo.days[0].iso, '2026-12-01');
assert.equal(mo.days[30].iso, '2026-12-31');
assert.ok(!mo.rows.some(r => r.label === '跨月没关'), '上月开、至今没关的计时不得污染本月');
assert.equal(mo.days[0].ms, 0);
assert.equal(mo.days[2].ms, 2 * HR);
assert.equal(mo.days[2].iso, '2026-12-03');
assert.equal(mo.days[19].ms, 2 * HR, '上周日在 12 月内 → 月视图要算');
assert.equal(mo.totalMs, 21.5 * HR, '21.5h = 上周日2h + 12-03 2h + 周一2h + 周二1h + 周三1.5h + 周四1h + 周五12h');
assert.equal(mo.rows.length, 5, '写周报/面试/线上支持/上周日/月初复盘（跨月未关那条已剔除）');
assert.equal(mo.days.reduce((s, d) => s + d.ms, 0), mo.totalMs, '月视图同样柱和=总量');
assert.equal(mo.elapsedDays, 25, '12-01…12-25');
assert.equal(mo.activeDays, 7, '有记录的 7 天：3/20/21/22/23/24/25');
assert.ok(mo.coverage < 1 && mo.coverage > 0, '覆盖率随空天稀释');
assert.equal(Math.round(mo.coverage * 100) / 100, Math.round(7 / 25 * 100) / 100);
assert.equal(mo.avgActiveDayMs, Math.round(21.5 * HR / 7));

// 7d. 空范围：无记录不抛错、全 0、占比 0
const empty = aggregateTimeRange([], 'month', fri);
assert.equal(empty.rows.length, 0);
assert.equal(empty.totalMs, 0);
assert.equal(empty.activeDays, 0);
assert.equal(empty.focusRatio, 0);
assert.equal(empty.coverage, 0);
assert.equal(empty.avgActiveDayMs, 0);
assert.equal(empty.days.length, 31, '空范围仍给满 31 柱占位');
const emptyWk = aggregateTimeRange([{ id: 'z', content: '上个月', startTimestamp: at(2026, 11, 5, 9), endTime: iso(at(2026, 11, 5, 10)) }], 'week', fri);
assert.equal(emptyWk.totalMs, 0, '只有区间外记录 → 空账本');

// 7e. today 档向后兼容：与 aggregateTodayTime 数字完全一致（含往日未关段仍算今天的旧口径）
for (const recs of [wkRecords, [], [{ id: 'o', content: '昨夜未关', startTimestamp: at(2026, 12, 25, 1), endTime: '' }]]) {
  const a = aggregateTodayTime(recs, fri), b = aggregateTimeRange(recs, 'today', fri);
  assert.equal(b.totalMs, a.totalMs);
  assert.equal(b.segments, a.segments);
  assert.deepEqual(b.rows.map(r => [r.key, r.ms, r.segments, r.open]), a.rows.map(r => [r.key, r.ms, r.segments, r.open]));
  assert.equal(b.days.length, 1, '今天档只 1 柱');
  assert.equal(b.days[0].ms, a.totalMs);
}
// 7f. 坏数据：endTime 早于 startTime → 钳 0 不产生负时长
const neg = aggregateTimeRange([{ id: 'n', content: '倒挂', startTimestamp: at(2026, 12, 22, 10), endTime: iso(at(2026, 12, 22, 9)) }], 'week', fri);
assert.equal(neg.totalMs, 0, '倒挂段时长钳 0');
assert.equal(neg.segments, 1);

console.log('module-caches-test: all assertions passed');
