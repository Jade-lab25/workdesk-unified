import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Trophy, Target, FileText, Upload, Download, LogOut,
  Wifi, WifiOff, RefreshCw, Mail, Lock, UserPlus, LogIn, HardDrive, LayoutGrid,
} from 'lucide-react';
import { auth } from './sync/database';
import { useSync } from './sync/useSync';
import { isItemDirty } from './sync/utils/syncState';
import { readModuleCaches, mergeById, aggregateTimeRange, readTimeRecords, type LedgerRangeKey } from './sync/utils/moduleCaches';
import type { User } from '@supabase/supabase-js';

// ── 统一工作台外壳 ────────────────────────────────────────────
// 三个子应用以 iframe 页签保活挂载：切换 = 显示/隐藏，不销毁，
// 计时器、滚动位置、未保存输入都保留。总览页聚合三份本地缓存。
type TabKey = 'overview' | 'achieve' | 'focusdesk' | 'summarydesk';

const MODULE_TABS = [
  { key: 'achieve' as TabKey, name: '成就', full: '成就系统', desc: '打卡 · 时间记录 · 成就商店', href: '/achieve/', icon: Trophy, color: '#3B6EF6' },
  { key: 'focusdesk' as TabKey, name: '目标', full: '目标系统', desc: '目标拆解 · 任务 · 习惯打卡', href: '/focusdesk/', icon: Target, color: '#0FA47F' },
  { key: 'summarydesk' as TabKey, name: '总结', full: '总结系统', desc: '灵感 · 工作日志 · 周报生成', href: '/summarydesk/', icon: FileText, color: '#B4631F' },
];

const TAB_STORAGE_KEY = 'workdesk-active-tab';

// ICP 备案号：备案通过后填入（形如「沪ICP备XXXXXXXX号」），为空时 footer 不渲染。
const ICP_NUMBER = '';

type LocalMode = 'cloud' | 'local';

function loadInitialTab(): TabKey {
  try {
    const t = sessionStorage.getItem(TAB_STORAGE_KEY);
    if (t === 'achieve' || t === 'focusdesk' || t === 'summarydesk') return t;
  } catch { /* ignore */ }
  return 'overview';
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  // 本地模式持久化：刷新后不退回登录卡（与成就系统 sessionStorage 直通配合）
  const [mode, setModeState] = useState<LocalMode>(() => {
    try { return localStorage.getItem('workdesk-local-mode') === '1' ? 'local' : 'cloud'; } catch { return 'cloud'; }
  });
  const setMode = (m: LocalMode) => {
    try {
      if (m === 'local') localStorage.setItem('workdesk-local-mode', '1');
      else localStorage.removeItem('workdesk-local-mode');
    } catch { /* ignore */ }
    setModeState(m);
  };
  const [checking, setChecking] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>(loadInitialTab);
  const [visited, setVisited] = useState<Set<TabKey>>(() => new Set<TabKey>(['overview', loadInitialTab()]));
  // 登录态变化时重挂已加载的 iframe，让子应用重新读取会话。
  // 只在用户 ID 真正变化时重挂：四个 Supabase 客户端共享同一存储键，
  // 令牌刷新/跨文档同步会反复发 SIGNED_IN，无条件重挂会形成
  // 「重挂 → 新客户端初始化 → 触发事件 → 再重挂」的风暴循环（登录后闪屏）。
  const [authEpoch, setAuthEpoch] = useState(0);
  const lastUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    auth.getCurrentUser().then((u) => {
      lastUserIdRef.current = u?.id ?? null;
      setUser(u);
      setChecking(false);
    });
    const sub = auth.onAuthStateChange((event, session) => {
      const uid = session?.user?.id ?? null;
      if (event === 'SIGNED_OUT') {
        if (lastUserIdRef.current !== null) {
          lastUserIdRef.current = null;
          setUser(null);
          setAuthEpoch((n) => n + 1);
        }
        return;
      }
      // SIGNED_IN / TOKEN_REFRESHED / INITIAL_SESSION / USER_UPDATED 统一处理
      if (uid && uid !== lastUserIdRef.current) {
        lastUserIdRef.current = uid;
        setMode('cloud');
        setUser(session?.user ?? null);
        setAuthEpoch((n) => n + 1);
      } else if (uid) {
        // 同一用户的重复事件：不重挂、不触发多余渲染
        setUser((prev) => (prev?.id === uid ? prev : (session?.user ?? null)));
      }
    });
    return () => sub.data.subscription.unsubscribe();
  }, []);

  const switchTab = (key: TabKey) => {
    setActiveTab(key);
    setVisited((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    try { sessionStorage.setItem(TAB_STORAGE_KEY, key); } catch { /* ignore */ }
  };

  // 同步协议：登录用户 ID；未登录（含本地模式）传 null，仅读写 localStorage
  const [dataVersion, setDataVersion] = useState(0);
  const { syncState, loadLocalData, performSync, fetchFromCloud } = useSync(user?.id ?? null, {
    onDataFetched: () => setDataVersion((v) => v + 1),
  });

  // 子应用（iframe）写 localStorage 时，同源其他文档会收到 storage 事件 → 刷新总览
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'wb_focusdesk_v1' || e.key === 'sdw:v1:rows' || e.key === 'work-status-app-data') {
        setDataVersion((v) => v + 1);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // 三组数据概览：成就 / 目标 / 总结。
  // 目标/总结合并门户缓存与模块自身缓存（按 id 去重取新），
  // 修复"只读成就缓存导致目标/总结恒 0"的问题（dogfood ISSUE-01）。
  const overview = useMemo(() => {
    const data = loadLocalData();
    const caches = readModuleCaches();
    const groups = [
      {
        key: '成就数据',
        items: [
          ...data.todos, ...data.checkInProjects, ...data.checkInRecords,
          ...data.timeRecords, ...data.achievementLogs,
          ...data.inspirations, ...data.shopItems,
        ] as any[],
      },
      {
        key: '目标数据',
        items: [
          ...mergeById(data.fdGoals ?? [], caches.fdGoals),
          ...mergeById(data.fdTasks ?? [], caches.fdTasks),
          ...mergeById(data.fdHabits ?? [], caches.fdHabits),
          ...mergeById(data.fdHabitLogs ?? [], caches.fdHabitLogs),
        ] as any[],
      },
      {
        key: '总结数据',
        items: [
          ...mergeById(data.summaryDocs ?? [], caches.summaryDocs),
          ...mergeById(data.summaryIdeas ?? [], caches.summaryIdeas),
          ...mergeById(data.summaryLogs ?? [], caches.summaryLogs),
        ] as any[],
      },
    ];
    return groups.map((g) => ({
      ...g,
      count: g.items.length,
      dirty: g.items.filter((i) => isItemDirty(i)).length,
    }));
    // activeTab 进依赖：从模块页签切回总览时重读模块缓存
  }, [loadLocalData, syncState.lastSync, syncState.isSyncing, dataVersion, activeTab]);

  // 本地模式直通：同源 sessionStorage 与 iframe 共享，
  // 外壳进入本地模式后成就系统无需再点一次（achieve 初始化时读取该键）。
  // 云端登录后清除该键，成就系统走共享会话。
  useEffect(() => {
    try {
      if (mode === 'local' && !user) sessionStorage.setItem('achieve-local-mode', '1');
      else sessionStorage.removeItem('achieve-local-mode');
    } catch { /* ignore */ }
  }, [mode, user]);

  // 二期外部计时转发：FocusDesk iframe 收到 ▶ 点击后向外壳 postMessage；
  // 外壳写交接键（单一真源，防 iframe 未挂载丢消息）→ 切「成就」页签 → 信号已挂载的 iframe 立即消费。
  useEffect(() => {
    const onTimerReq = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const d = e.data as { type?: string; sourceId?: string; title?: string };
      if (!d || !d.sourceId) return;
      // 停止：不切页签——成就未挂载则静默挂载消费（数据归成就写，外壳/目标只发命令）
      if (d.type === 'wb-request-timer-stop') {
        try {
          sessionStorage.setItem('wb-timer-cmd', JSON.stringify({ action: 'stop', sourceId: d.sourceId, ts: Date.now() }));
        } catch { /* ignore */ }
        setVisited((prev) => (prev.has('achieve') ? prev : new Set(prev).add('achieve')));
        setTimeout(() => {
          const f = document.querySelector('iframe[data-tab="achieve"]') as HTMLIFrameElement | null;
          try { f?.contentWindow?.postMessage({ type: 'wb-timer-tick' }, window.location.origin); } catch { /* ignore */ }
        }, 150);
        return;
      }
      if (d.type !== 'wb-request-timer' || !d.title) return;
      try {
        sessionStorage.setItem('wb-timer-pending', JSON.stringify({ source: 'focusdesk', sourceId: d.sourceId, title: d.title, ts: Date.now() }));
      } catch { /* ignore */ }
      switchTab('achieve');
      // 稍候一拍再发信号：切页签触发的渲染落定后，已挂载 iframe 走消息路径，未挂载的由其挂载时兜底消费
      setTimeout(() => {
        const f = document.querySelector('iframe[data-tab="achieve"]') as HTMLIFrameElement | null;
        try { f?.contentWindow?.postMessage({ type: 'wb-timer-tick' }, window.location.origin); } catch { /* ignore */ }
      }, 150);
    };
    window.addEventListener('message', onTimerReq);
    return () => window.removeEventListener('message', onTimerReq);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 登录后本地为空时自动拉取一次云端（只下载不上传，不改变手动同步语义）。
  // 换设备/换浏览器打开工作台不用先手点"同步"才能看到数据。
  const autoFetchedRef = useRef<string | null>(null);
  useEffect(() => {
    const uid = user?.id;
    if (!uid || autoFetchedRef.current === uid) return;
    autoFetchedRef.current = uid;
    const local = loadLocalData();
    const isEmpty = ![
      local.todos, local.checkInRecords, local.timeRecords, local.achievementLogs,
      local.fdGoals, local.fdTasks, local.summaryDocs, local.summaryLogs,
    ].some((arr) => (arr ?? []).length > 0);
    if (isEmpty) {
      fetchFromCloud(uid).then(() => setDataVersion((v) => v + 1)).catch(() => { /* 静默失败，仍可手动同步 */ });
    }
  }, [user?.id, loadLocalData, fetchFromCloud]);

  if (checking) return <div className="page"><div className="muted">加载中…</div></div>;

  const showPortal = !!user || mode === 'local';

  if (!showPortal) {
    return (
      <div className="page">
        <header className="head">
          <div>
            <h1>个人工作台</h1>
            <p className="muted">成就 · 目标 · 总结，统一账号与数据</p>
          </div>
        </header>
        <AuthCard mode={mode} setMode={setMode} />
      </div>
    );
  }

  return (
    <div className="shell">
      <header className="shell-top">
        <div className="shell-brand">个人工作台</div>
        <nav className="shell-tabs">
          <button
            className={`tab ${activeTab === 'overview' ? 'active' : ''}`}
            onClick={() => switchTab('overview')}
          >
            <LayoutGrid size={15} /> 总览
          </button>
          {MODULE_TABS.map((t) => (
            <button
              key={t.key}
              className={`tab ${activeTab === t.key ? 'active' : ''}`}
              onClick={() => switchTab(t.key)}
            >
              <t.icon size={15} /> {t.name}
            </button>
          ))}
        </nav>
        <div className="shell-right">
          {user ? (
            <>
              <span className="acct muted small">{user.email}</span>
              <button className="btn-ghost" onClick={() => auth.signOut()}>
                <LogOut size={14} /> 退出
              </button>
            </>
          ) : (
            <button className="btn-primary" onClick={() => setMode('cloud')}>
              <LogIn size={15} /> 登录
            </button>
          )}
        </div>
      </header>

      <main className="shell-body">
        <div className="shell-overview" style={{ display: activeTab === 'overview' ? '' : 'none' }}>
          <div className="page">
            <section className="grid-3">
              {MODULE_TABS.map((a) => (
                <button
                  key={a.key}
                  className="entry entry-btn"
                  onClick={() => switchTab(a.key)}
                  style={{ '--ac': a.color } as React.CSSProperties}
                >
                  <div className="entry-ic"><a.icon size={22} /></div>
                  <div className="entry-name">{a.full}</div>
                  <div className="entry-desc">{a.desc}</div>
                  <div className="entry-go">打开 →</div>
                </button>
              ))}
            </section>

            {user ? (
              <SyncCard
                user={user}
                syncState={syncState}
                overview={overview}
                onSync={() => performSync(user.id)}
                onFetch={() => fetchFromCloud(user.id)}
              />
            ) : (
              <>
                <section className="card sync-card">
                  <div className="sync-head"><h2>本机数据概览</h2></div>
                  <div className="ov-grid">
                    {overview.map((g) => (
                      <div key={g.key} className="ov-item">
                        <div className="ov-name">{g.key}</div>
                        <div className="ov-num">{g.count}</div>
                      </div>
                    ))}
                  </div>
                  <div className="sync-hint muted small">统计含三个应用在本机的数据；登录后自动与云端合并。</div>
                </section>
                <section className="card local-banner">
                  <HardDrive size={16} />
                  <div>
                    <b>本地模式</b>：数据仅保存在本机浏览器。
                    <span className="muted small">登录后可在总览页一键云端同步，三个应用数据互通。</span>
                  </div>
                  <button className="btn-primary" onClick={() => setMode('cloud')}>
                    <LogIn size={15} /> 登录
                  </button>
                </section>
              </>
            )}

            <TimeLedger />

            {ICP_NUMBER && (
              <footer className="icp-footer">
                <a href="https://beian.miit.gov.cn" target="_blank" rel="noreferrer">{ICP_NUMBER}</a>
              </footer>
            )}
          </div>
        </div>

        {MODULE_TABS.filter((t) => visited.has(t.key)).map((t) => (
          <iframe
            key={`${t.key}-${authEpoch}`}
            src={t.href}
            title={t.full}
            data-tab={t.key}
            className="module-frame"
            style={{ display: activeTab === t.key ? '' : 'none' }}
          />
        ))}
      </main>
    </div>
  );
}

// 三期：时间自动账本（日/周/月）——只读聚合成就系统本机缓存（不回写、不进同步引擎、不碰 achievement_logs）。
// 刷新时机：子应用写缓存触发 storage 事件 + 30s 温和跳秒（进行中段不至于长时间停滞）。
const LEDGER_RANGES: { key: LedgerRangeKey; label: string; title: string; empty: string }[] = [
  { key: 'today', label: '今天', title: '今天的时间', empty: '今天还没有计时。在「目标」页签点任务卡上的 ▶ 开始记录。' },
  { key: 'week', label: '本周', title: '本周的时间', empty: '本周还没有计时。在「目标」页签点任务卡上的 ▶ 开始记录。' },
  { key: 'month', label: '本月', title: '本月的时间', empty: '本月还没有计时。在「目标」页签点任务卡上的 ▶ 开始记录。' },
];
// 记住上次选的档位：只活在这一趟会话里（sessionStorage），换浏览器不影响、也不污染长期偏好。
const LEDGER_RANGE_KEY = 'wb-ledger-range';
const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];

function readLedgerRange(): LedgerRangeKey {
  try {
    const v = sessionStorage.getItem(LEDGER_RANGE_KEY);
    return LEDGER_RANGES.some((r) => r.key === v) ? (v as LedgerRangeKey) : 'today';
  } catch { return 'today'; }
}

function TimeLedger() {
  const [tick, setTick] = useState(0);
  const [range, setRange] = useState<LedgerRangeKey>(readLedgerRange);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === 'work-status-app-data') setTick((t) => t + 1); };
    window.addEventListener('storage', onStorage);
    const iv = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => { window.removeEventListener('storage', onStorage); clearInterval(iv); };
  }, []);
  const pick = (key: LedgerRangeKey) => {
    setRange(key);
    try { sessionStorage.setItem(LEDGER_RANGE_KEY, key); } catch { /* 无痕模式写失败就算了，退回默认今天 */ }
  };
  const ledger = useMemo(() => aggregateTimeRange(readTimeRecords(), range), [tick, range]);
  const meta = LEDGER_RANGES.find((r) => r.key === range) || LEDGER_RANGES[0];
  const fmt = (ms: number) => {
    if (ms < 60_000) return ms > 0 ? `${Math.round(ms / 1000)}秒` : '0分钟';
    const m = Math.round(ms / 60_000);
    return m >= 60 ? `${Math.floor(m / 60)}小时${m % 60 ? m % 60 + '分' : ''}` : `${m}分钟`;
  };
  const fmtShort = (ms: number) => {
    if (!ms) return '0';
    const h = ms / 3600_000;
    return h >= 1 ? `${Math.round(h * 10) / 10}h` : `${Math.max(1, Math.round(ms / 60_000))}m`;
  };
  const showTrend = range !== 'today' && ledger.days.length > 1;
  const trend = (
    <div
      className="ledger-trend"
      data-testid="ledger-trend"
      role="img"
      aria-label={`${meta.label}每天计时趋势，${ledger.days.length} 天，最高 ${fmt(ledger.maxDayMs)}`}
    >
      {ledger.days.map((d) => (
        <div key={d.iso} className={`ledger-col${d.isToday ? ' is-today' : ''}${d.isFuture ? ' is-future' : ''}`}>
          <div className="ledger-col-track">
            {!d.isFuture && d.ms > 0 && (
              <div
                className="ledger-col-bar"
                style={{ height: `${Math.max(6, Math.round((d.ms / (ledger.maxDayMs || 1)) * 100))}%` }}
                title={`${d.iso} · ${fmt(d.ms)}`}
              />
            )}
          </div>
          <div className="ledger-col-label tiny">
            {range === 'week' ? WEEK_CN[d.weekday] : (d.dayNum === 1 || d.dayNum % 5 === 0 || d.isToday ? d.dayNum : '')}
          </div>
        </div>
      ))}
    </div>
  );
  const head = (
    <div className="sync-head">
      <h2>{meta.title}</h2>
      <div className="ledger-seg-ctrl" role="tablist" aria-label="时间账本范围">
        {LEDGER_RANGES.map((r) => (
          <button
            key={r.key}
            type="button"
            role="tab"
            aria-selected={r.key === range}
            className={`ledger-seg-btn${r.key === range ? ' on' : ''}`}
            onClick={() => pick(r.key)}
          >{r.label}</button>
        ))}
      </div>
    </div>
  );
  if (!ledger.rows.length) {
    return (
      <section className="card ledger-card">
        {head}
        {showTrend && trend}
        <div className="ledger-empty muted small">{meta.empty}</div>
      </section>
    );
  }
  return (
    <section className="card ledger-card">
      {head}
      <div className="ledger-sum muted small">
        {meta.label}已计 {fmt(ledger.totalMs)} · {ledger.segments} 段{ledger.openCount ? ' · 进行中' : ''}
      </div>
      {showTrend && (
        <div className="ledger-trend-wrap">
          {trend}
          <div className="ledger-focus">
            <span className="ledger-focus-num">{Math.round(ledger.focusRatio * 100)}%</span>
            <span className="ledger-focus-txt">专注占比（有记录的 {ledger.activeDays} 天，日均 {fmtShort(ledger.avgActiveDayMs)} ÷ 8h）</span>
            <span className="ledger-focus-cov muted tiny">覆盖 {ledger.activeDays}/{ledger.elapsedDays} 天</span>
          </div>
        </div>
      )}
      {ledger.rows.map((r) => (
        <div key={r.key} className="ledger-row">
          <span
            className="ledger-bar"
            style={{ width: ledger.totalMs ? `${Math.max(3, Math.round((r.ms / ledger.totalMs) * 100))}%` : '0%' }}
          />
          <span className="ledger-name">{r.label}{r.open && <span className="ledger-open">⏱</span>}</span>
          <span className="ledger-time">{fmt(r.ms)}</span>
          <span className="ledger-seg muted small">{r.segments > 1 ? `${r.segments}段·打断${r.segments - 1}` : (r.open ? '进行中' : '')}</span>
        </div>
      ))}
      <div className="sync-hint muted small">
        按任务聚合{meta.label}计时；同一任务多次启停计为打断。数据来自成就系统本机缓存，此处只读。
      </div>
    </section>
  );
}

// ── Supabase 英文报错 → 中文文案：命中字典/规则翻中文，未知错误兜底显示原文（保留可排查性）──
function authErrorZh(message: string): string {
  const exact: Record<string, string> = {
    'Invalid login credentials': '邮箱或密码不正确',
    'Invalid Email or password': '邮箱或密码不正确',
    'Email not confirmed': '邮箱尚未验证，请到邮箱确认',
    'User already registered': '该邮箱已注册',
    'Missing email or phone': '请填写邮箱',
  };
  if (exact[message]) return exact[message];
  if (message.startsWith('Unable to validate email address')) return '邮箱格式不合法';
  if (message.includes('For "security" reasons')) return '登录尝试过多，请稍后再试';
  return message;
}

// 本地非空/格式校验：空字段与非法邮箱不发请求，直接中文提示
function validateAuthForm(email: string, password: string, confirm: string, isSignUp: boolean): string | null {
  if (!email.trim()) return '请填写邮箱';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return '邮箱格式不正确';
  if (!password) return '请填写密码';
  if (isSignUp && password !== confirm) return '两次输入的密码不一致';
  return null;
}

function AuthCard({ mode, setMode }: { mode: LocalMode; setMode: (m: LocalMode) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  const [msg, setMsg] = useState<{ text: string; type: 'error' | 'success' } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const localError = validateAuthForm(email, password, confirm, isSignUp);
    if (localError) {
      setMsg({ text: localError, type: 'error' });
      return;
    }
    setBusy(true);
    try {
      if (isSignUp) {
        const { error } = await auth.signUp(email.trim(), password);
        if (error) setMsg({ text: authErrorZh(error.message), type: 'error' });
        else { setMsg({ text: '注册成功，请登录', type: 'success' }); setIsSignUp(false); setPassword(''); setConfirm(''); }
      } else {
        const { error } = await auth.signIn(email.trim(), password);
        if (error) setMsg({ text: authErrorZh(error.message), type: 'error' });
      }
    } catch {
      // fetch 抛异常（断网/DNS/超时）：统一中文提示
      setMsg({ text: '网络异常，请稍后重试', type: 'error' });
    }
    setBusy(false);
  };

  return (
    <section className="card auth-card">
      <h2>{isSignUp ? '注册账号' : '登录'}</h2>
      <p className="muted small">一个账号，三个应用通用；数据云端同步</p>
      {msg && <div className={`toast ${msg.type}`}>{msg.text}</div>}
      <form onSubmit={submit} className="col" noValidate>
        <div className="field">
          <label className="flabel">邮箱</label>
          <div className="fwrap">
            <Mail size={15} className="ficon" />
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
          </div>
        </div>
        <div className="field">
          <label className="flabel">密码</label>
          <div className="fwrap">
            <Lock size={15} className="ficon" />
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required minLength={6} />
          </div>
        </div>
        {isSignUp && (
          <div className="field">
            <label className="flabel">确认密码</label>
            <div className="fwrap">
              <Lock size={15} className="ficon" />
              <input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="再次输入密码" required />
            </div>
          </div>
        )}
        <button className="btn-primary" disabled={busy}>
          {isSignUp ? <UserPlus size={15} /> : <LogIn size={15} />}
          {isSignUp ? '注册' : '登录'}
        </button>
      </form>
      <button className="btn-ghost wide" onClick={() => setIsSignUp(!isSignUp)}>
        {isSignUp ? '已有账户？去登录' : '没有账户？注册一个'}
      </button>
      <div className="divider" />
      <button className="btn-soft wide" onClick={() => setMode('local')}>
        <HardDrive size={15} /> 本地模式（跳过登录）
      </button>
      {mode === 'local' && (
        <p className="muted tiny center">本地模式仅浏览本机数据，登录后可云端同步</p>
      )}
    </section>
  );
}

function SyncCard({ user, syncState, overview, onSync, onFetch }: {
  user: User;
  syncState: ReturnType<typeof useSync>['syncState'];
  overview: { key: string; count: number; dirty: number }[];
  onSync: () => void;
  onFetch: () => void;
}) {
  return (
    <section className="card sync-card">
      <div className="sync-head">
        <h2>数据同步</h2>
        <span className={`pill ${syncState.isOnline ? 'on' : 'off'}`}>
          {syncState.isOnline ? <Wifi size={12} /> : <WifiOff size={12} />}
          {syncState.isOnline ? '在线' : '离线'}
        </span>
      </div>

      <div className="ov-grid">
        {overview.map((g) => (
          <div key={g.key} className="ov-item">
            <div className="ov-name">{g.key}</div>
            <div className="ov-num">
              {g.count}
              {g.dirty > 0 && <span className="dirty">待同步 {g.dirty}</span>}
            </div>
          </div>
        ))}
      </div>

      <div className="sync-actions">
        <button className="btn-primary" onClick={onSync} disabled={syncState.isSyncing || !syncState.isOnline}>
          {syncState.isSyncing ? <RefreshCw size={15} className="spin" /> : <Upload size={15} />}
          上传并合并
        </button>
        <button className="btn-soft" onClick={onFetch} disabled={syncState.isSyncing || !syncState.isOnline}>
          <Download size={15} /> 从云端下载
        </button>
      </div>

      <div className="sync-hint muted small">
        上传并合并：把本地「待同步」的改动推到云端；从云端下载：拉取云端最新数据到本机（只下载不上传）。
      </div>

      <div className="sync-meta muted small">
        {syncState.lastSync ? `最后同步：${new Date(syncState.lastSync).toLocaleString('zh-CN')}` : '尚未同步'}
        <span className="acct">账号：{user.email}</span>
        {/* 手机端顶栏挪出页签行后，退出入口落在总览页（桌面端顶栏仍在） */}
        <button className="btn-ghost signout-link" onClick={() => auth.signOut()}>
          <LogOut size={13} /> 退出
        </button>
      </div>
      {syncState.syncMessage && <div className="sync-msg">{syncState.syncMessage}</div>}
    </section>
  );
}
