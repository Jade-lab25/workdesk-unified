/**
 * 删除墓碑：Supabase IO 层（门户版，覆盖成就/FocusDesk/SummaryDesk 全部表）。
 * 纯逻辑在 tombstoneCore.ts。
 *
 * 容错约定：墓碑表尚未在云端创建时（用户还没执行 SQL），
 * 读取返回空映射并 console.warn，写入返回错误让调用方保留
 * deletedIds 下轮重试——同步主链路绝不因墓碑表缺失而中断。
 */
import { supabase } from '../client';
import { fetchAllPages } from '../database';
import {
  tombstoneTableFor,
  buildTombstoneRows,
  rowsToTombstoneMap,
  ACHIEVE_TABLES,
  FD_TABLES,
  SD_TABLES,
  type TombstoneMap,
  type TombstoneTable,
} from './tombstoneCore';

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '42P01' || /does not exist/i.test(error.message || '');
}

/** 删除前写墓碑。成功返回 error=null；失败时调用方必须放弃本轮物理删除。 */
export async function writeTombstones(
  userId: string,
  tableName: string,
  ids: string[]
): Promise<{ error: Error | null }> {
  const tombTable = tombstoneTableFor(tableName);
  if (!tombTable || ids.length === 0) return { error: null };
  const rows = buildTombstoneRows(userId, tableName, ids);
  const { error } = await supabase
    .from(tombTable)
    .upsert(rows, { onConflict: 'user_id,table_name,id', ignoreDuplicates: true });
  if (error) return { error: new Error(error.message) };
  return { error: null };
}

/** 拉取指定业务表集合的墓碑，归并为 table_name → id 集合。
 *  缺省拉取全部已知表（成就 7 + FocusDesk 4 + SummaryDesk 3）。 */
export async function fetchTombstones(
  userId: string,
  tableNames: string[] = [...ACHIEVE_TABLES, ...FD_TABLES, ...SD_TABLES]
): Promise<TombstoneMap> {
  const byTombTable = new Map<TombstoneTable, string[]>();
  for (const name of tableNames) {
    const t = tombstoneTableFor(name);
    if (!t) continue;
    if (!byTombTable.has(t)) byTombTable.set(t, []);
    byTombTable.get(t)!.push(name);
  }

  const map: TombstoneMap = {};
  for (const [tombTable, names] of byTombTable) {
    // 分页取全：墓碑长期累积同样会撞 db-max-rows=1000（漏拿会让已删记录复活）
    const { data, error } = await fetchAllPages((from, to) => supabase
      .from(tombTable)
      .select('table_name, id')
      .eq('user_id', userId)
      .in('table_name', names)
      .range(from, to));
    if (error) {
      if (isMissingTable(error)) {
        console.warn(`[tombstones] ${tombTable} 尚未创建（请先执行对应 SQL），本轮跳过墓碑过滤`);
        continue;
      }
      console.error(`[tombstones] 读取 ${tombTable} 失败:`, error.message);
      continue;
    }
    const partial = rowsToTombstoneMap(data || []);
    for (const key of Object.keys(partial)) {
      if (!map[key]) map[key] = new Set<string>();
      for (const id of partial[key]) map[key].add(id);
    }
  }
  return map;
}
