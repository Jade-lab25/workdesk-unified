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

// ── 三期：今天的时间自动账本（只读聚合，不回写、不碰成就值）────────────

export interface LedgerRow {
  key: string;
  label: string;
  ms: number;
  segments: number; // 当日启停段数；打断次数 = segments - 1
  open: boolean;    // 该组有进行中的计时
}

/**
 * 按任务聚合今日计时。归日规则与 FocusDesk 徽章一致：
 * - 今天开始的段：计满实际时长（进行中按 now 计）；
 * - 昨天以前开始的段：已结束的归入开始那天，今日不算；进行中的仍算（此刻真实在花时间）；
 * - 分组键：FocusDesk 外部计时按 sourceId，其余按 content（同内容多段=打断），都缺归「其他」。
 * 时间字段容错：startTimestamp(数字) 优先，退回 startTime 解析；坏数据跳过。
 */
export function aggregateTodayTime(records: any[], now: number = Date.now()): {
  rows: LedgerRow[]; totalMs: number; segments: number; openCount: number;
} {
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  const dayStart = d.getTime();
  const groups = new Map<string, LedgerRow>();
  for (const r of records || []) {
    if (!r) continue;
    let start = Number(r.startTimestamp);
    if (!Number.isFinite(start) || start <= 0) {
      start = r.startTime ? new Date(r.startTime).getTime() : NaN;
    }
    if (!Number.isFinite(start) || start <= 0) continue;
    const end = r.endTime ? new Date(r.endTime).getTime() : NaN;
    const isOpen = !Number.isFinite(end);
    if (start < dayStart && !isOpen) continue; // 往日已结束的段不属于今天
    const dur = Math.max(0, (isOpen ? now : Math.min(end, now)) - start);
    const key = r.sourceId ? `fd:${r.sourceId}` : (r.content ? `c:${r.content}` : 'other');
    const g = groups.get(key) || {
      key,
      label: (r.content ? String(r.content) : '其他'),
      ms: 0, segments: 0, open: false,
    };
    g.ms += dur; g.segments += 1; if (isOpen) g.open = true;
    groups.set(key, g);
  }
  const rows = Array.from(groups.values()).sort((a, b) => b.ms - a.ms);
  return {
    rows,
    totalMs: rows.reduce((s, g) => s + g.ms, 0),
    segments: rows.reduce((s, g) => s + g.segments, 0),
    openCount: rows.reduce((s, g) => s + (g.open ? 1 : 0), 0),
  };
}

// ── 三期第二步：日/周/月 三档账本（按天趋势 + 专注占比，同样只读聚合）────

export type LedgerRangeKey = 'today' | 'week' | 'month';

export interface LedgerDayBar {
  iso: string;       // 本地日 YYYY-MM-DD（轴标记/tooltip 用）
  dayNum: number;    // 月内第几天
  weekday: number;   // 0=周日 … 6=周六
  ms: number;        // 落在这一天的时长（跨日段按天切开）
  segments: number;  // 起始时刻被归到这一天的段数
  isToday: boolean;
  isFuture: boolean; // 尚未到来的天：不画柱、不进覆盖率分母
}

export interface LedgerRangeStats {
  key: LedgerRangeKey;
  rows: LedgerRow[];
  totalMs: number;
  segments: number;
  openCount: number;
  days: LedgerDayBar[];      // 区间内的自然日全序列（含空天占位）
  elapsedDays: number;       // 已过天数（含今天）
  activeDays: number;        // 有计时记录的天数
  avgActiveDayMs: number;    // totalMs / activeDays
  focusRatio: number;        // 专注占比：有记录日均 ÷ 8 小时（上限 1）
  coverage: number;          // 覆盖率：有记录天数 ÷ 已过天数
  maxDayMs: number;          // 趋势柱归一化基准
}

/** 8 小时标准工作日，专注占比的分母（写进 docs/ledger-ranges.md 的口径） */
export const FOCUS_BASELINE_MS = 8 * 3600_000;

function localDayStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** 区间边界（本地日、左闭右开）。周从周一开始，月按自然月。 */
export function ledgerRangeBounds(key: LedgerRangeKey, now: number = Date.now()): { start: number; end: number } {
  const d = new Date(localDayStart(now));
  const e = new Date(d);
  if (key === 'week') {
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // 周一为一周首日（周日 0 → 退 6 天）
    e.setTime(d.getTime());
    e.setDate(e.getDate() + 7);
  } else if (key === 'month') {
    d.setDate(1);
    e.setTime(d.getTime());
    e.setMonth(e.getMonth() + 1);                     // 自然月末（2月/31天月都对）
  } else {
    e.setDate(e.getDate() + 1);
  }
  return { start: d.getTime(), end: e.getTime() };
}

function pad2(n: number): string { return n < 10 ? `0${n}` : String(n); }
function dayIso(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 逐日边界：用 Date.setDate 推进（不用 86400000 硬加），跨 DST 地区也不会错位；
 *  返回 days+1 个边界，最后一个恒为最后一天零点 +1 天。 */
function dayEdges(start: number, end: number): number[] {
  const out: number[] = [];
  const cursor = new Date(start);
  for (let guard = 0; guard < 400 && cursor.getTime() < end; guard++) {
    out.push(cursor.getTime());
    cursor.setDate(cursor.getDate() + 1);
  }
  out.push(cursor.getTime());
  return out;
}

function buildDays(edges: number[], now: number): LedgerDayBar[] {
  const todayStart = localDayStart(now);
  const out: LedgerDayBar[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const dayStart = edges[i];
    const d = new Date(dayStart);
    out.push({
      iso: dayIso(dayStart),
      dayNum: d.getDate(),
      weekday: d.getDay(),
      ms: 0,
      segments: 0,
      isToday: dayStart === todayStart,
      isFuture: dayStart > todayStart,
    });
  }
  return out;
}

/** 单条记录 → 段（时间容错与 aggregateTodayTime 完全一致） */
function parseSegment(r: any): { start: number; end: number; open: boolean; key: string; label: string } | null {
  if (!r) return null;
  let start = Number(r.startTimestamp);
  if (!Number.isFinite(start) || start <= 0) {
    start = r.startTime ? new Date(r.startTime).getTime() : NaN;
  }
  if (!Number.isFinite(start) || start <= 0) return null;
  const end = r.endTime ? new Date(r.endTime).getTime() : NaN;
  const open = !Number.isFinite(end);
  const key = r.sourceId ? `fd:${r.sourceId}` : (r.content ? `c:${r.content}` : 'other');
  return { start, end, open, key, label: r.content ? String(r.content) : '其他' };
}

/**
 * 按区间（今天/本周/本月）聚合计时。
 * - today：直接委托 aggregateTodayTime，保证与三期第一步上线的数字逐字节一致。
 * - week/month：段按【开始时刻所在的本地日】归账，跨日的段再按天切开，
 *   因此 sum(days.ms) === totalMs，趋势柱与排行永不打架。
 * - 区间前开始、至今没关的计时段整段丢弃（与今天档「往日未关仍算今天」有意不同）：
 *   区间视图回答的是「这几天各花了多少」，一个忘关的计时不该把整周整月染成非零。
 * - 未来时间（时钟漂移）钳到 now，不产生负时长；开始时刻在区间外的段一律不进账。
 */
export function aggregateTimeRange(
  records: any[],
  rangeKey: LedgerRangeKey = 'today',
  now: number = Date.now(),
): LedgerRangeStats {
  const { start: boundsStart, end: boundsEnd } = ledgerRangeBounds(rangeKey, now);
  const edges = dayEdges(boundsStart, boundsEnd);
  const days = buildDays(edges, now);

  const finish = (
    rows: LedgerRow[], totalMs: number, segments: number, openCount: number,
  ): LedgerRangeStats => {
    const elapsedDays = days.filter((d) => !d.isFuture).length || 1;
    const activeDays = days.filter((d) => !d.isFuture && (d.ms > 0 || d.segments > 0)).length;
    const avgActiveDayMs = activeDays ? Math.round(totalMs / activeDays) : 0;
    return {
      key: rangeKey, rows, totalMs, segments, openCount, days,
      elapsedDays, activeDays, avgActiveDayMs,
      focusRatio: Math.min(1, avgActiveDayMs / FOCUS_BASELINE_MS),
      coverage: Math.min(1, activeDays / elapsedDays),
      maxDayMs: days.reduce((m, d) => Math.max(m, d.ms), 0),
    };
  };

  if (rangeKey === 'today') {
    const t = aggregateTodayTime(records, now);
    if (days.length) { days[0].ms = t.totalMs; days[0].segments = t.segments; }
    return finish(t.rows, t.totalMs, t.segments, t.openCount);
  }

  const groups = new Map<string, LedgerRow>();
  let totalMs = 0, segments = 0;
  for (const r of records || []) {
    const seg = parseSegment(r);
    if (!seg) continue;
    // 归日规则：段按【开始时刻所在的本地日】归账，开始于区间之前的段
    //（上周/上月忘关的计时）整段丢弃——否则一个忘关的计时会把整周整月污染成非零。
    if (seg.start < boundsStart || seg.start >= boundsEnd) continue;
    const from = seg.start;
    const rawEnd = seg.open ? now : seg.end;
    const to = Math.min(Math.max(rawEnd, seg.start), boundsEnd, now);
    if (to < from) continue;               // 完全落在区间之外
    const dur = Math.max(0, to - from);
    segments += 1;
    let anchor = edges.findIndex((ds, i) => i < days.length && from >= ds && from < edges[i + 1]);
    if (anchor < 0) anchor = 0;
    days[anchor].segments += 1;
    for (let i = 0; i < days.length; i++) {
      const ov = Math.min(to, edges[i + 1]) - Math.max(from, edges[i]);
      if (ov > 0) days[i].ms += ov;
    }
    totalMs += dur;
    const g = groups.get(seg.key) || { key: seg.key, label: seg.label, ms: 0, segments: 0, open: false };
    if (seg.label && seg.label !== '其他' && g.label === '其他') g.label = seg.label;
    g.ms += dur; g.segments += 1;
    if (seg.open && to > from) g.open = true;
    groups.set(seg.key, g);
  }
  const rows = Array.from(groups.values()).sort((a, b) => b.ms - a.ms);
  return finish(rows, totalMs, segments, rows.reduce((s, g) => s + (g.open ? 1 : 0), 0));
}

/** 从成就系统本机缓存读计时记录数组（坏 JSON / 缺字段一律降级空数组） */
export function readTimeRecords(storage: Storage = localStorage): any[] {
  let raw: string | null = null;
  try { raw = storage.getItem('work-status-app-data'); } catch { return []; }
  const d = safeParse(raw);
  return d && Array.isArray(d.timeRecords) ? d.timeRecords : [];
}
