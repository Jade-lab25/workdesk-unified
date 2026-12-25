// SummaryDesk 时间账本单测：从 summarydesk/index.html 抠出函数体直跑（无测试框架，assert 即可）
import fs from 'node:fs';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const html = fs.readFileSync(path.join(__dirname, '..', 'summarydesk', 'index.html'), 'utf8');
const m = html.match(/function externalLedgerText\(start, end\) \{[\s\S]*?\n  \}/);
if (!m) { console.error('函数没抠到'); process.exit(1); }
const store = {};
const now = Date.now();
function rec(s, e, content) { return { content, startTimestamp: s, endTime: e ? new Date(e).toISOString() : null }; }
store['work-status-app-data'] = JSON.stringify({ timeRecords: [
  rec(now - 40 * 60000, now - 25 * 60000, '在途库存要计算'),               // 15分钟
  rec(now - 20 * 60000, now - 10 * 60000, '在途库存要计算'),               // 10分钟 同任务2段
  rec(now - 5 * 60000, null, '3欧税金计算'),                               // 进行中 ~5分钟
  rec(now - 3 * 24 * 3600 * 1000, now - 3 * 24 * 3600 * 1000 + 3600 * 1000, '历史任务'), // 3天前，应排除
  { content: '坏数据', startTimestamp: 'garbage' },                        // 应跳过
]});
globalThis.localStorage = { getItem: k => (k in store ? store[k] : null) };
const fn = eval('(' + m[0] + ')');
const today = (() => { const d = new Date(); const p = n => (n < 10 ? '0' + n : '' + n); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })();
const out = fn(today, today);
console.log(out || '(空)');
assert(out.includes('合计 30分钟 · 3 段'), '合计应为30分钟3段');
assert(out.includes('在途库存要计算：25分钟（2段，中断1次）'), '同任务聚合');
assert(/3欧税金计算：[45]分钟（1段，进行中）/.test(out), '进行中段');
assert(!out.includes('历史任务'), '跨日应排除');
assert(!out.includes('坏数据'), '坏数据应跳过');
store['work-status-app-data'] = JSON.stringify({ timeRecords: [] });
assert(fn('2020-01-01', '2020-01-02') === '', '无数据应返回空串');
console.log('summarydesk-ledger-test: all assertions passed');
