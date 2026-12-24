/**
 * 删除墓碑：纯逻辑层（成就系统版，无 Supabase 依赖，可单测）。
 * 与门户 src/sync/utils/tombstoneCore.ts 同构；成就系统独立构建，
 * 不跨目录引用门户代码，故保留一份只含成就 7 表的精简实现。
 * 修改墓碑语义时两处必须同步。
 */

export const ACHIEVE_TABLES = [
  'todos',
  'check_in_projects',
  'check_in_records',
  'time_records',
  'achievement_logs',
  'inspirations',
  'shop_items',
] as const;

export type TombstoneMap = Record<string, Set<string>>;

export interface TombstoneRow {
  id: string;
  user_id: string;
  table_name: string;
}

export function buildTombstoneRows(userId: string, tableName: string, ids: string[]): TombstoneRow[] {
  return ids.map((id) => ({ id, user_id: userId, table_name: tableName }));
}

export function filterByTombstones<T extends { id: string }>(
  items: T[],
  tableName: string,
  map: TombstoneMap
): T[] {
  const set = map[tableName];
  if (!set || set.size === 0) return items;
  return items.filter((item) => !set.has(item.id));
}

export function rowsToTombstoneMap(rows: Array<{ table_name: string; id: string }>): TombstoneMap {
  const map: TombstoneMap = {};
  for (const row of rows) {
    if (!row || !row.table_name || !row.id) continue;
    if (!map[row.table_name]) map[row.table_name] = new Set<string>();
    map[row.table_name].add(row.id);
  }
  return map;
}
