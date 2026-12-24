/**
 * 删除墓碑：Supabase IO 层（成就系统版）。
 * 对应云端表 achieve_tombstones（unified-tombstones.sql，需先在
 * Supabase SQL Editor 执行）。表不存在时读取降级为空映射、写入
 * 返回错误让调用方保留 deletedIds 下轮重试，不中断同步主链路。
 */
import { supabase } from '../supabase/client';
import { buildTombstoneRows, rowsToTombstoneMap, ACHIEVE_TABLES, type TombstoneMap } from './tombstoneCore';

const TOMB_TABLE = 'achieve_tombstones';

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
  if (!(ACHIEVE_TABLES as readonly string[]).includes(tableName) || ids.length === 0) {
    return { error: null };
  }
  const rows = buildTombstoneRows(userId, tableName, ids);
  const { error } = await supabase
    .from(TOMB_TABLE)
    .upsert(rows, { onConflict: 'user_id,table_name,id', ignoreDuplicates: true });
  if (error) return { error: new Error(error.message) };
  return { error: null };
}

/** 拉取成就 7 表的墓碑，归并为 table_name → id 集合 */
export async function fetchTombstones(userId: string): Promise<TombstoneMap> {
  const { data, error } = await supabase
    .from(TOMB_TABLE)
    .select('table_name, id')
    .eq('user_id', userId)
    .in('table_name', ACHIEVE_TABLES as unknown as string[]);
  if (error) {
    if (isMissingTable(error)) {
      console.warn(`[tombstones] ${TOMB_TABLE} 尚未创建（请先执行 unified-tombstones.sql），本轮跳过墓碑过滤`);
    } else {
      console.error(`[tombstones] 读取 ${TOMB_TABLE} 失败:`, error.message);
    }
    return {};
  }
  return rowsToTombstoneMap(data || []);
}
