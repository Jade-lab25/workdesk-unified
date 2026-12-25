// fetchAllPages 单测：从 src/sync/database.ts 抠出函数体（剥 TS 注解）直跑
import fs from 'node:fs';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'sync', 'database.ts'), 'utf8');
const m = src.match(/export async function fetchAllPages\([\s\S]*?\n\}\n/);
if (!m) { console.error('fetchAllPages 没抠到'); process.exit(1); }
let body = m[0]
  .replace('export ', '')
  .replace(/\(\s*build:[\s\S]*?\)\s*:\s*Promise<\{[^}]*\}>\s*\{/, '(build) {')
  .replace('const all: any[] = []', 'const all = []')
  .replace('(data as any[])', '(data)');
if (body.includes(': any') || body.includes('as any') || body.includes('PromiseLike')) {
  console.error('类型剥离不干净:\n' + body);
  process.exit(1);
}
const PAGE_SIZE = 1000;
const fetchAllPages = eval('(' + body + ')');

// 模拟服务端：每请求最多回 1000 行（PostgREST db-max-rows）
function makeServer(total, opts = {}) {
  let calls = [];
  const build = (from, to) => {
    calls.push([from, to]);
    if (opts.failAt && calls.length === opts.failAt) return Promise.resolve({ data: null, error: { message: 'boom' } });
    const size = to - from + 1;
    const rows = Array.from({ length: Math.max(0, Math.min(size, total - from)) }, (_, i) => ({ id: from + i }));
    return Promise.resolve({ data: rows, error: null });
  };
  return { build, calls };
}

async function runSuite(fetchAllPages, label) {
  const r1 = makeServer(2500);
  const a1 = await fetchAllPages(r1.build);
  assert.strictEqual(a1.data.length, 2500, label + ': 2500 行应全取到');
  assert.deepStrictEqual(r1.calls, [[0, 999], [1000, 1999], [2000, 2999]], label + ': 应请求 3 页');
  assert.strictEqual(new Set(a1.data.map(r => r.id)).size, 2500, label + ': 无重复无缺口');

  const r2 = makeServer(0);
  const a2 = await fetchAllPages(r2.build);
  assert.strictEqual(a2.data.length, 0);
  assert.strictEqual(r2.calls.length, 1, label + ': 空表只请求 1 页');

  const r3 = makeServer(1000);
  const a3 = await fetchAllPages(r3.build);
  assert.strictEqual(a3.data.length, 1000);
  assert.strictEqual(r3.calls.length, 2, label + ': 恰好整页需再探一次确认结束');

  const r4 = makeServer(2500, { failAt: 2 });
  const a4 = await fetchAllPages(r4.build);
  assert.strictEqual(a4.data, null, label + ': 中途出错必须整体报失败，不能给半截数据');
  assert.ok(a4.error);
}

await runSuite(fetchAllPages, 'ts');

// HTML 内嵌 ES5 版（focusdesk/summarydesk 各自一份，源码必须等价）
function extractHtmlEs5(file) {
  const h = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const m2 = h.match(/function fetchAllPages\(build\)\{[\s\S]*?\n  \}/);
  if (!m2) { console.error('HTML 版没抠到: ' + file); process.exit(1); }
  return eval('(' + m2[0].replace('function fetchAllPages', 'async function fetchAllPages') + ')');
}
await runSuite(extractHtmlEs5('focusdesk/index.html'), 'fd-html');
await runSuite(extractHtmlEs5('summarydesk/index.html'), 'sd-html');

console.log('fetch-all-pages-test: all assertions passed (ts + fd-html + sd-html)');
