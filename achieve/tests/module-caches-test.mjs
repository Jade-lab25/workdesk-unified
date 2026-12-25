import assert from 'node:assert/strict';
import { readModuleCaches, mergeById, aggregateTodayTime, readTimeRecords } from '../../src/sync/utils/moduleCaches.ts';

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

console.log('module-caches-test: all assertions passed');
