import assert from 'node:assert/strict';
// 两份同构实现必须行为一致：成就域副本 vs 门户副本
import * as achieveCore from '../src/utils/tombstoneCore.ts';
import * as portalCore from '../../src/sync/utils/tombstoneCore.ts';

const ACHIEVE_TABLES = [
  'todos', 'check_in_projects', 'check_in_records',
  'time_records', 'achievement_logs', 'inspirations', 'shop_items',
];

// 1. 表 → 墓碑表映射（门户版覆盖 14 表；成就版只含 7 表清单，无 tombstoneTableFor）
for (const t of ACHIEVE_TABLES) {
  assert.equal(portalCore.tombstoneTableFor(t), 'achieve_tombstones', `portal: ${t}`);
  assert.ok(achieveCore.ACHIEVE_TABLES.includes(t), `achieve 副本必须认识 ${t}`);
}
for (const t of ['fd_goals', 'fd_tasks', 'fd_habits', 'fd_habit_logs']) {
  assert.equal(portalCore.tombstoneTableFor(t), 'fd_tombstones', `portal fd: ${t}`);
}
for (const t of ['summary_docs', 'summary_ideas', 'summary_logs']) {
  assert.equal(portalCore.tombstoneTableFor(t), 'sd_tombstones', `portal sd: ${t}`);
}
assert.equal(portalCore.tombstoneTableFor('unknown_table'), null);
assert.deepEqual([...achieveCore.ACHIEVE_TABLES], [...portalCore.ACHIEVE_TABLES], '两份实现的成就表清单必须一致');

// 2. buildTombstoneRows：逐表构造、字段齐全
const rows = portalCore.buildTombstoneRows('u1', 'todos', ['a', 'b']);
assert.deepEqual(rows, [
  { id: 'a', user_id: 'u1', table_name: 'todos' },
  { id: 'b', user_id: 'u1', table_name: 'todos' },
]);
assert.deepEqual(achieveCore.buildTombstoneRows('u1', 'todos', ['a', 'b']), rows, '两份实现输出一致');
assert.deepEqual(portalCore.buildTombstoneRows('u1', 'todos', []), []);

// 3. rowsToTombstoneMap：按表归并、去重、脏行跳过
const map = portalCore.rowsToTombstoneMap([
  { table_name: 'todos', id: 'a' },
  { table_name: 'todos', id: 'b' },
  { table_name: 'todos', id: 'a' },
  { table_name: 'fd_tasks', id: 't1' },
  { table_name: null, id: 'x' },
  { table_name: 'todos', id: null },
]);
assert.deepEqual([...map['todos']].sort(), ['a', 'b']);
assert.deepEqual([...map['fd_tasks']], ['t1']);
assert.equal(Object.keys(map).length, 2);
assert.deepEqual(achieveCore.rowsToTombstoneMap([{ table_name: 'todos', id: 'a' }]), { todos: new Set(['a']) });

// 4. filterByTombstones：删除优先于编辑（dirty 残留也过滤）
const items = [{ id: 'a' }, { id: 'b', is_dirty: true }, { id: 'c' }];
const filtered = portalCore.filterByTombstones(items, 'todos', map);
assert.deepEqual(filtered.map(i => i.id), ['c'], '进了墓碑的记录即使 dirty 也被过滤');
assert.deepEqual(portalCore.filterByTombstones(items, 'todos', {}), items, '空墓碑映射不过滤');
assert.deepEqual(portalCore.filterByTombstones(items, 'shop_items', map), items, '无关表的墓碑不影响');
assert.deepEqual(achieveCore.filterByTombstones(items, 'todos', map), filtered, '两份实现过滤结果一致');

// 5. isTombstoned（门户版独有）
assert.equal(portalCore.isTombstoned('a', 'todos', map), true);
assert.equal(portalCore.isTombstoned('c', 'todos', map), false);
assert.equal(portalCore.isTombstoned('a', 'shop_items', map), false);

console.log('tombstone-core-test: all assertions passed');
