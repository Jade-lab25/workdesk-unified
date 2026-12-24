/**
 * 门户"总览"统计聚合：读取 FocusDesk / SummaryDesk 的本地缓存，
 * 与门户自管的成就系统缓存合并计数。
 *
 * 为什么需要：门户原来只读 work-status-app-data（成就系统缓存），
 * 目标/总结两组恒为 0（dogfood ISSUE-01）。三个模块各用各的
 * localStorage 键，门户必须把三份缓存都读进来才能给出真实总数。
 *
 * 只用于展示计数，不回写、不参与同步引擎，不影响任何模块的数据。
 */

export interface ModuleCacheData {
  fdGoals: any[];
  fdTasks: any[];
  fdHabits: any[];
  fdHabitLogs: any[];
  summaryDocs: any[];
  summaryIdeas: any[];
  summaryLogs: any[];
}

const EMPTY: ModuleCacheData = {
  fdGoals: [],
  fdTasks: [],
  fdHabits: [],
  fdHabitLogs: [],
  summaryDocs: [],
  summaryIdeas: [],
  summaryLogs: [],
};

const HABIT_SENTINEL = '__focusdesk_habits__';

function safeParse(raw: string | null): any {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 模块缓存里的记录由各自模块负责同步；门户展示时不应把它们算成"待同步"。
 *  统一补上 synced 标记（is_dirty=false），dirty 统计只反映门户自管数据。 */
function normalizeModuleItem(item: any): any {
  const updatedAt = item.updatedAt || item.updated_at || item.createdAt || item.created_at || null;
  return { ...item, is_dirty: false, isDirty: false, synced_at: updatedAt, syncedAt: updatedAt };
}

/**
 * 解析 FocusDesk 缓存。
 * wb_focusdesk_v1 是数组：type='任务'/'目标'/'灵感' 的普通记录 +
 * 一条 title='__focusdesk_habits__' 的哨兵容器（habits/habitLogs 挂在它上面）。
 * wb_focusdesk_deleted 是 {记录id: 删除时间} 的扁平墓碑映射。
 */
export function parseFocusDeskCache(raw: string | null, deletedRaw: string | null): Pick<
  ModuleCacheData,
  'fdGoals' | 'fdTasks' | 'fdHabits' | 'fdHabitLogs'
> {
  const arr = safeParse(raw);
  const delMap = safeParse(deletedRaw) || {};
  const alive = (r: any) => r && r.id && !delMap[r.id];

  if (!Array.isArray(arr)) {
    return { fdGoals: [], fdTasks: [], fdHabits: [], fdHabitLogs: [] };
  }

  const sentinel = arr.find((r) => r && r.title === HABIT_SENTINEL);
  const fdTasks = arr.filter((r) => alive(r) && r.title !== HABIT_SENTINEL && r.type === '任务').map(normalizeModuleItem);
  const fdGoals = arr.filter((r) => alive(r) && r.title !== HABIT_SENTINEL && r.type === '目标').map(normalizeModuleItem);
  const fdHabits = ((sentinel && sentinel.habits) || []).filter(alive).map(normalizeModuleItem);
  const fdHabitLogs = ((sentinel && sentinel.habitLogs) || []).filter(alive).map(normalizeModuleItem);
  return { fdGoals, fdTasks, fdHabits, fdHabitLogs };
}

/**
 * 解析 SummaryDesk 缓存。
 * sdw:v1:rows 是 {rid: 行} 的对象；行类型 log→summary_logs、
 * report→summary_docs、idea/material→summary_ideas；deleted 为软删标记。
 */
export function parseSummaryDeskCache(raw: string | null): Pick<
  ModuleCacheData,
  'summaryDocs' | 'summaryIdeas' | 'summaryLogs'
> {
  const rows = safeParse(raw);
  const out = { summaryDocs: [] as any[], summaryIdeas: [] as any[], summaryLogs: [] as any[] };
  if (!rows || typeof rows !== 'object') return out;

  for (const key of Object.keys(rows)) {
    const r = rows[key];
    if (!r || r.deleted) continue;
    const item = normalizeModuleItem({ ...r, id: r.rid || r.id || key });
    if (r.type === 'log') out.summaryLogs.push(item);
    else if (r.type === 'report') out.summaryDocs.push(item);
    else if (r.type === 'idea' || r.type === 'material') out.summaryIdeas.push(item);
  }
  return out;
}

/** 从 localStorage 读取两个模块的缓存（浏览器环境） */
export function readModuleCaches(storage: Storage = localStorage): ModuleCacheData {
  let fd: ReturnType<typeof parseFocusDeskCache>;
  let sd: ReturnType<typeof parseSummaryDeskCache>;
  try {
    fd = parseFocusDeskCache(storage.getItem('wb_focusdesk_v1'), storage.getItem('wb_focusdesk_deleted'));
  } catch {
    fd = { fdGoals: [], fdTasks: [], fdHabits: [], fdHabitLogs: [] };
  }
  try {
    sd = parseSummaryDeskCache(storage.getItem('sdw:v1:rows'));
  } catch {
    sd = { summaryDocs: [], summaryIdeas: [], summaryLogs: [] };
  }
  return { ...EMPTY, ...fd, ...sd };
}

function itemTime(item: any): number {
  const t = item.updatedAt || item.updated_at || item.createdAt || item.created_at || 0;
  const ms = new Date(t).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * 按 id 合并门户缓存与模块缓存（仅展示用）。
 * 同 id 取更新时间较新者；时间相同取门户版本（带同步状态字段）。
 */
export function mergeById<T extends { id: string }>(portalItems: T[], moduleItems: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of moduleItems) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const item of portalItems) {
    if (!item || !item.id) continue;
    const existing = map.get(item.id);
    if (!existing || itemTime(item) >= itemTime(existing)) map.set(item.id, item);
  }
  return Array.from(map.values());
}
