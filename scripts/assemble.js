// 组装构建：导航页 → dist 根，achieve → dist/achieve，单文件 HTML → 各自子路径
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, 'dist');
const run = (cmd, cwd, extraEnv) => {
  console.log(`> [assemble] ${cmd} (cwd: ${path.relative(root, cwd) || '.'})`);
  execSync(cmd, { cwd, stdio: 'inherit', shell: true, env: extraEnv ? { ...process.env, ...extraEnv } : process.env });
};

// 0. Supabase 配置：achieve/ 目录没有自己的 .env，vite 只读 cwd 下的 .env，
//    不注入会回退占位 URL（your-project.supabase.co）→ 登录后 "Failed to fetch"。
//    通过进程环境变量传给 achieve 的 vite 构建（VITE_* 前缀会被 import.meta.env 采纳）。
const sbEnv = loadEnv();
const achieveEnv = sbEnv.VITE_SUPABASE_URL && sbEnv.VITE_SUPABASE_ANON_KEY
  ? { VITE_SUPABASE_URL: sbEnv.VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY: sbEnv.VITE_SUPABASE_ANON_KEY }
  : undefined;

// 1. 构建导航页（输出到 dist/）
run('npm run build:portal', root);

// 2. 构建 Achievement（副本，base=/achieve/）
run('npm ci && npm run build', path.join(root, 'achieve'), achieveEnv);

// 3. 组装：把三个 app 放进 dist 对应子路径
fs.mkdirSync(path.join(dist, 'achieve'), { recursive: true });
fs.cpSync(path.join(root, 'achieve', 'dist'), path.join(dist, 'achieve'), { recursive: true });

// 3.1 断言：achieve 产物必须含真实 Supabase URL（防占位符静默回归）
if (sbEnv.VITE_SUPABASE_URL) {
  const assetsDir = path.join(dist, 'achieve', 'assets');
  const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
  const injected = jsFiles.some((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8').includes(sbEnv.VITE_SUPABASE_URL));
  if (!injected) {
    console.error('[assemble] ❌ achieve 产物未包含 Supabase URL，环境变量注入失败（检查 achieve 构建 env 传递）');
    process.exit(1);
  }
  console.log('[assemble] achieve 产物 Supabase URL 注入校验通过');
}

fs.mkdirSync(path.join(dist, 'focusdesk'), { recursive: true });
fs.cpSync(path.join(root, 'focusdesk', 'index.html'), path.join(dist, 'focusdesk', 'index.html'));

fs.mkdirSync(path.join(dist, 'summarydesk'), { recursive: true });
fs.cpSync(path.join(root, 'summarydesk', 'index.html'), path.join(dist, 'summarydesk', 'index.html'));

// 3.5 本地化 supabase-js UMD：两个单文件 HTML 的 /vendor 标签依赖此文件。
// 版本必须与 EXPECTED 完全一致，升级时四处同步改：本常量、根 package.json、
// 两个 HTML 的 <script src="/vendor/...">，断言失败直接中断构建。
const EXPECTED_SB_UMD_VERSION = '2.116.0';
const sbPackagePath = path.join(root, 'node_modules', '@supabase', 'supabase-js');
const sbPackage = JSON.parse(fs.readFileSync(path.join(sbPackagePath, 'package.json'), 'utf8'));
if (sbPackage.version !== EXPECTED_SB_UMD_VERSION) {
  console.error(`[assemble] ❌ supabase-js 实际版本 ${sbPackage.version} 与期望 ${EXPECTED_SB_UMD_VERSION} 不一致，请同步更新 package.json、两个 HTML 的 /vendor 标签与本断言`);
  process.exit(1);
}
const umdSource = path.join(sbPackagePath, 'dist', 'umd', 'supabase.js');
if (!fs.existsSync(umdSource)) {
  console.error(`[assemble] ❌ 未找到 UMD 产物：${umdSource}，请先 npm ci`);
  process.exit(1);
}
const vendorDir = path.join(dist, 'vendor');
fs.mkdirSync(vendorDir, { recursive: true });
const umdFileName = `supabase-${EXPECTED_SB_UMD_VERSION}.umd.js`;
fs.cpSync(umdSource, path.join(vendorDir, umdFileName));
const umdHash = crypto.createHash('sha256').update(fs.readFileSync(umdSource)).digest('hex');
console.log(`[assemble] vendor/${umdFileName} 已就位，sha256=${umdHash.slice(0, 16)}…（${(fs.statSync(umdSource).size / 1024).toFixed(1)} KB）`);

// 4. 注入 Supabase 环境变量（Vercel 构建时读环境变量；本地读取 gswdb/.env）
injectEnv(path.join(dist, 'focusdesk', 'index.html'));
injectEnv(path.join(dist, 'summarydesk', 'index.html'));

console.log('[assemble] OK → dist/{index.html,achieve/,focusdesk/,summarydesk/}');

// —— 工具函数：把 __VITE_SUPABASE_URL__ / __VITE_SUPABASE_ANON_KEY__ 占位符替换为真实值 ——
function injectEnv(htmlPath) {
  const env = loadEnv();
  const url = env.VITE_SUPABASE_URL || '';
  const key = env.VITE_SUPABASE_ANON_KEY || '';
  if (!url || !key) {
    console.warn(`[assemble] 警告：未找到 VITE_SUPABASE_URL/ANON_KEY，${path.basename(htmlPath)} 将以纯本地模式运行`);
    return;
  }
  let html = fs.readFileSync(htmlPath, 'utf8');
  const before = html;
  html = html.split('__VITE_SUPABASE_URL__').join(url);
  html = html.split('__VITE_SUPABASE_ANON_KEY__').join(key);
  if (html === before) {
    console.warn(`[assemble] 警告：${path.basename(htmlPath)} 未包含占位符，跳过注入`);
    return;
  }
  fs.writeFileSync(htmlPath, html, 'utf8');
  console.log(`[assemble] 已注入 Supabase 环境变量 → dist/${path.relative(dist, htmlPath).split(path.sep).join('/')}`);
}

function loadEnv() {
  // Vercel 构建环境：直接使用 process.env
  if (process.env.VITE_SUPABASE_URL && process.env.VITE_SUPABASE_ANON_KEY) {
    return process.env;
  }
  // 本地构建：读取 gswdb/.env（KEY=value 行，忽略注释）
  const envFile = path.join(root, '.env');
  const env = {};
  try {
    const raw = fs.readFileSync(envFile, 'utf8');
    raw.split(/\r?\n/).forEach((line) => {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    });
  } catch (e) {
    console.warn('[assemble] 未找到 .env，使用空配置');
  }
  return env;
}
