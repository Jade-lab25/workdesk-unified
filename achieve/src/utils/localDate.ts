/** 本地时区的 YYYY-MM-DD（替代 toISOString 的 UTC 日期，避免凌晨 00:00–08:00 归错日） */
export function localDateStr(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
