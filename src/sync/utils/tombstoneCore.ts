/**
 * 删除墓碑：纯逻辑层（无 Supabase 依赖，可单测）。
 *
 * 三张同构墓碑表（user_id, table_name, id, deleted_at）：
 * - achieve_tombstones：成就系统 7 张表（一期新增，见 unified-tombstones.sql）
 * - fd_tombstones：FocusDesk 4 张表（已有）
 * - sd_tombstones：SummaryDesk 3 张表（已有）
 *
 * 语义：删除优先于编辑。记录一旦进入墓碑，任何设备的本地残留
 * （包括 dirty 未上传的修改）都不再上传、合并时被过滤，防止"诈尸"。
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

export const FD_TABLES = ['fd_goals', 'fd_tasks', 'fd_habits', 'fd_habit_logs'] as const;

export const SD_TABLES = ['summary_docs', 'summary_ideas', 'summary_logs'] as const;

export type TombstoneTable = 'achieve_tombstones' | 'fd_tombstones' | 'sd_tombstones';

/** 业务表名 → 墓碑表名；未知表返回 null（不写墓碑，保持旧行为） */
export function tombstoneTableFor(tableName: string): TombstoneTable | null {
  if ((ACHIEVE_TABLES as readonly string[]).includes(tableName)) return 'achieve_tombstones';
  if ((FD_TABLES as readonly string[]).includes(tableName)) return 'fd_tombstones';
  if ((SD_TABLES as readonly string[]).includes(tableName)) return 'sd_tombstones';
  return null;
}

/** table_name → 已删除 id 集合 */
export type TombstoneMap = Record<string, Set<string>>;

export interface TombstoneRow {
  id: string;
  user_id: string;
  table_name: string;
}

export function buildTombstoneRows(userId: string, tableName: string, ids: string[]): TombstoneRow[] {
  return ids.map((id) => ({ id, user_id: userId, table_name: tableName }));
}

export function isTombstoned(id: string, tableName: string, map: TombstoneMap): boolean {
  const set = map[tableName];
  return !!set && set.has(id);
}

/** 过滤掉已进墓碑的记录（保持原数组顺序） */
export function filterByTombstones<T extends { id: string }>(
  items: T[],
  tableName: string,
  map: TombstoneMap
): T[] {
  const set = map[tableName];
  if (!set || set.size === 0) return items;
  return items.filter((item) => !set.has(item.id));
}

/** 把查询结果（{table_name, id} 行）归并为 TombstoneMap */
export function rowsToTombstoneMap(rows: Array<{ table_name: string; id: string }>): TombstoneMap {
  const map: TombstoneMap = {};
  for (const row of rows) {
    if (!row || !row.table_name || !row.id) continue;
    if (!map[row.table_name]) map[row.table_name] = new Set<string>();
    map[row.table_name].add(row.id);
  }
  return map;
}
