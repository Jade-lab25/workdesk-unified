import { useState, useEffect, useCallback, useMemo } from 'react';
import { useAppState } from './store';
import { Navigation } from './components/Navigation';
import { BottomNavigation } from './components/BottomNavigation';
import { TodoList } from './components/TodoList';
import { CheckInSystem } from './components/CheckInSystem';
import { TimeRecorder } from './components/TimeRecorder';
import { AchievementSystem } from './components/AchievementSystem';
import { AchievementShop } from './components/AchievementShop';
import { InspirationBoard } from './components/InspirationBoard';
import { CalendarView } from './components/CalendarView';
import { DataSync } from './components/DataSync';
import { DateDetail } from './components/DateDetail';
import { Auth } from './components/Auth';
import { useSync } from './hooks/useSync';
import { auth as supabaseAuth } from './supabase/database';
import { normalizeAchievementLogs } from './utils/achievementLogs';
import { localDateStr } from './utils/localDate';

type TabType = 'todo' | 'checkin' | 'time' | 'achievement' | 'shop' | 'inspiration' | 'sync';
type BottomTabType = 'todos' | 'checkin' | 'inspirations' | 'timerecords' | 'settings' | 'shop';

function App() {
  const [activeTab, setActiveTab] = useState<TabType>('todo');
  const [activeBottomTab, setActiveBottomTab] = useState<BottomTabType>('todos');
  // 本地日期初值：toISOString 是 UTC，东八区凌晨 00:00–08:00 会归到前一天（QA 尾巴②）
  const [selectedDate, setSelectedDate] = useState(() => localDateStr());
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState('');
  // 本地模式：跳过登录直接用本机数据（与门户口径一致）；会话级记忆，刷新不丢
  const [localMode, setLocalMode] = useState(() => {
    try { return sessionStorage.getItem('achieve-local-mode') === '1'; } catch { return false; }
  });
  const enterLocalMode = () => {
    setLocalMode(true);
    try { sessionStorage.setItem('achieve-local-mode', '1'); } catch { /* ignore */ }
  };
  const exitLocalMode = () => {
    setLocalMode(false);
    try { sessionStorage.removeItem('achieve-local-mode'); } catch { /* ignore */ }
  };

  const {
    state,
    addTodo,
    completeTodo,
    deleteTodo,
    clearCompletedTodos,
    toggleDelayTodo,
    updateTodo,
    pinTodo,
    startTodoTiming,
    endTodoTiming,
    addCheckInProject,
    deleteCheckInProject,
    checkIn,
    deleteTimeRecord,
    updateTimeRecordNote,
    addManualTimeRecord,
    addManualTimeRecords,
    startTimer,
    endTimer,
    startExternalTimer,
    stopExternalTimer,
    addInspiration,
    deleteInspiration,
    updateInspiration,
    moveInspirationToTodo,
    pinInspiration,
    exportData,
    importData,
    getDailyStats,
    getRecordsByDate,
    getMonthlyStats,
    getYearlyStats,
    hydrateState,
    // 成就商店
    addShopItem,
    deleteShopItem,
    purchaseShopItem,
  } = useAppState();

  // ✅ useCallback 防止每次渲染创建新函数，稳定 fetchFromCloud 依赖
  const handleDataFetched = useCallback((data: any) => {
    // 历史脏数据内存纠正（旧同步层把商店购买降级成了 commodity）
    const logs = normalizeAchievementLogs(data.achievementLogs || [], data.checkInRecords || []);
    const totalEarned = logs
      .filter((log: any) => log.type === 'task' || log.type === 'todo')
      .reduce((sum: number, log: any) => sum + (log.points || 0), 0);
    const totalSpent = logs
      .filter((log: any) => log.type === 'commodity' || log.type === 'shop_purchase')
      .reduce((sum: number, log: any) => sum + Math.abs(log.points || 0), 0);
    const totalAchievements = totalEarned - totalSpent;

    hydrateState({
      todos: data.todos,
      checkInProjects: data.checkInProjects,
      checkInRecords: data.checkInRecords,
      timeRecords: data.timeRecords,
      achievementLogs: logs,
      inspirations: data.inspirations,
      shopItems: data.shopItems,
      totalAchievements,
      totalEarned,
      totalSpent,
    });
  }, [hydrateState]);

  // ✅ useMemo 防止 options 对象每渲染重建，稳定 useSync 内部所有 callback
  const syncOptions = useMemo(() => ({ onDataFetched: handleDataFetched }), [handleDataFetched]);

  const { syncState, fetchFromCloud, performSync, syncOnChange, autoSyncSettings, updateSyncSettings } = useSync(userId, syncOptions);

  useEffect(() => {
    const checkAuth = async () => {
      const user = await supabaseAuth.getCurrentUser();
      if (user) {
        setIsAuthenticated(true);
        setUserId(user.id);
        await fetchFromCloud(user.id);
      }
    };
    checkAuth();
  }, [fetchFromCloud]);

  // 二期外部计时消费：外壳收到 FocusDesk ▶/■ 后写 sessionStorage 命令键（带 ts）再发唤醒信号。
  // stop 键（wb-timer-cmd）优先处理：只结束匹配 sourceId 的外部记录；pending 键（wb-timer-pending）发起计时。
  // 已挂载 → 收 'wb-timer-tick' 即消费；未挂载 → 挂载 effect 兜底。单一真源是键本身，双路径不重复；超 30 秒陈旧请求丢弃。
  useEffect(() => {
    const fresh = (ts?: number) => !ts || Date.now() - ts <= 30000;
    const consume = () => {
      let cmdRaw: string | null = null;
      let pendRaw: string | null = null;
      try {
        cmdRaw = sessionStorage.getItem('wb-timer-cmd');
        if (cmdRaw) sessionStorage.removeItem('wb-timer-cmd');
        pendRaw = sessionStorage.getItem('wb-timer-pending');
        if (pendRaw) sessionStorage.removeItem('wb-timer-pending');
      } catch { return; }
      if (cmdRaw) {
        try {
          const cmd = JSON.parse(cmdRaw) as { action?: string; sourceId?: string; ts?: number };
          if (cmd.action === 'stop' && cmd.sourceId && fresh(cmd.ts)) stopExternalTimer(String(cmd.sourceId));
        } catch { /* 坏载荷丢弃 */ }
      }
      if (pendRaw) {
        try {
          const req = JSON.parse(pendRaw) as { sourceId?: string; title?: string; ts?: number };
          if (req?.sourceId && req?.title && fresh(req.ts)) startExternalTimer(String(req.sourceId), String(req.title));
        } catch { /* 坏载荷丢弃 */ }
      }
    };
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      if (e.data && (e.data as { type?: string }).type === 'wb-timer-tick') consume();
    };
    window.addEventListener('message', onMsg);
    consume();
    return () => window.removeEventListener('message', onMsg);
  }, [startExternalTimer, stopExternalTimer]);

  // 当 state 变化时保存到本地；已登录且开启自动同步时，
  //    由 syncOnChange 内部安排 30 秒防抖自动上传（另可随时手动点同步按钮）
  useEffect(() => {
    syncOnChange(userId, state);
  }, [userId, state, syncOnChange]);

  const handleLogin = async () => {
    const user = await supabaseAuth.getCurrentUser();
    if (user) {
      exitLocalMode();
      setIsAuthenticated(true);
      setUserId(user.id);
      await fetchFromCloud(user.id);
      setSyncMessage('登录成功，正在同步数据...');
      setTimeout(() => setSyncMessage(''), 3000);
    }
  };

  const handleLogout = () => {
    exitLocalMode();
    setIsAuthenticated(false);
    setUserId(null);
    setSyncMessage('已退出登录');
    setTimeout(() => setSyncMessage(''), 3000);
  };

  const handleBottomTabChange = (tab: BottomTabType) => {
    setActiveBottomTab(tab);
    const tabMap: Record<BottomTabType, TabType> = {
      todos: 'todo',
      checkin: 'checkin',
      inspirations: 'inspiration',
      timerecords: 'time',
      settings: 'sync',
      shop: 'shop',
    };
    setActiveTab(tabMap[tab]);
  };

  const recordsByDate = getRecordsByDate(selectedDate);
  const dailyStats = getDailyStats(selectedDate);

  const renderContent = () => {
    switch (activeTab) {
      case 'todo':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
            <div className="lg:col-span-2">
              <TodoList
                todos={state.todos}
                onAdd={addTodo}
                onComplete={completeTodo}
                onDelete={deleteTodo}
                onClearCompleted={clearCompletedTodos}
                onToggleDelay={toggleDelayTodo}
                onUpdate={updateTodo}
                onPin={pinTodo}
                onStartTiming={startTodoTiming}
                onEndTiming={endTodoTiming}
              />
            </div>
            <div className="md:col-span-2 lg:col-span-1">
              <CalendarView
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                dailyStats={getDailyStats}
                monthlyStats={getMonthlyStats}
                yearlyStats={getYearlyStats}
              />
            </div>
          </div>
        );
      case 'checkin':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
            <div className="lg:col-span-2">
              <CheckInSystem
                projects={state.checkInProjects}
                records={state.checkInRecords}
                onAddProject={addCheckInProject}
                onDeleteProject={deleteCheckInProject}
                onCheckIn={checkIn}
              />
            </div>
            <div className="md:col-span-2 lg:col-span-1">
              <CalendarView
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                dailyStats={getDailyStats}
                monthlyStats={getMonthlyStats}
                yearlyStats={getYearlyStats}
              />
            </div>
          </div>
        );
      case 'time':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
            <div className="lg:col-span-2">
              <TimeRecorder
                records={state.timeRecords}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                onStartTimer={startTimer}
                onEndTimer={endTimer}
                onDelete={deleteTimeRecord}
                onUpdateNote={updateTimeRecordNote}
                onAddManual={addManualTimeRecord}
                onAddManualBatch={addManualTimeRecords}
              />
            </div>
            <div className="md:col-span-2 lg:col-span-1">
              <CalendarView
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                dailyStats={getDailyStats}
                monthlyStats={getMonthlyStats}
                yearlyStats={getYearlyStats}
              />
            </div>
          </div>
        );
      case 'achievement':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
            <div className="lg:col-span-2">
              <AchievementSystem
                logs={state.achievementLogs}
              />
            </div>
            <div className="md:col-span-2 lg:col-span-1">
              <CalendarView
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                dailyStats={getDailyStats}
                monthlyStats={getMonthlyStats}
                yearlyStats={getYearlyStats}
              />
            </div>
          </div>
        );
      case 'inspiration':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
            <div className="lg:col-span-2">
              <InspirationBoard
                inspirations={state.inspirations}
                onAdd={addInspiration}
                onDelete={deleteInspiration}
                onUpdate={updateInspiration}
                onMoveToTodo={moveInspirationToTodo}
                onPin={pinInspiration}
              />
            </div>
            <div className="md:col-span-2 lg:col-span-1">
              <CalendarView
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                dailyStats={getDailyStats}
                monthlyStats={getMonthlyStats}
                yearlyStats={getYearlyStats}
              />
            </div>
          </div>
        );
      case 'shop':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
            <div className="lg:col-span-3">
              <AchievementShop
                items={state.shopItems}
                balance={state.totalAchievements}
                onAddItem={addShopItem}
                onPurchase={purchaseShopItem}
                onDeleteItem={deleteShopItem}
              />
            </div>
          </div>
        );
      case 'sync':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
            <div className="lg:col-span-2">
              <DataSync
                onExport={exportData}
                onImport={importData}
                onSyncToCloud={() => userId ? performSync(userId) : Promise.resolve()}
                onSyncFromCloud={() => userId ? fetchFromCloud(userId) : Promise.resolve()}
                isSyncing={syncState.isSyncing}
                lastSync={syncState.lastSync}
                isOnline={syncState.isOnline}
                autoSyncEnabled={autoSyncSettings.autoSyncEnabled}
                pullIntervalMinutes={autoSyncSettings.pullIntervalMinutes}
                onAutoSyncToggle={(enabled) => updateSyncSettings({ autoSyncEnabled: enabled })}
                onPullIntervalChange={(minutes) => updateSyncSettings({ pullIntervalMinutes: minutes })}
              />
            </div>
            <div className="md:col-span-2 lg:col-span-1">
              <CalendarView
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                dailyStats={getDailyStats}
                monthlyStats={getMonthlyStats}
                yearlyStats={getYearlyStats}
              />
            </div>
          </div>
        );
      default:
        return null;
    }
  };

  if (!isAuthenticated && !localMode) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center px-4">
        <Auth onLogin={handleLogin} onLogout={handleLogout} onLocalMode={enterLocalMode} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-100">
      {localMode && !isAuthenticated && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-800 text-sm px-4 py-2 flex items-center justify-between gap-3 flex-wrap">
          <span>本地模式：数据仅保存在本机浏览器，登录后可云端同步。</span>
          <button
            onClick={exitLocalMode}
            className="px-3 py-1 bg-blue-500 text-white rounded-lg hover:bg-blue-600 text-xs"
          >
            去登录
          </button>
        </div>
      )}
      {syncMessage && (
        <div className="fixed top-0 left-0 right-0 bg-blue-500 text-white text-center py-1.5 md:py-2 z-50 text-sm">
          {syncMessage}
        </div>
      )}
      
      {syncState.syncMessage && (
        <div className={`fixed top-10 md:top-12 left-0 right-0 text-center py-1.5 md:py-2 z-50 ${
          syncState.syncStatus === 'error' ? 'bg-red-500' : 
          syncState.syncStatus === 'synced' ? 'bg-green-500' : 'bg-blue-500'
        } text-white text-sm`}>
          {syncState.syncMessage}
        </div>
      )}

      <Navigation activeTab={activeTab} onTabChange={setActiveTab} />
      
      <main className="max-w-7xl mx-auto px-3 md:px-4 py-3 md:py-6 pb-20 md:pb-0">
        {renderContent()}
        
        {activeTab !== 'todo' && activeTab !== 'inspiration' && (
          <div className="mt-6">
            <DateDetail
              activeTab={activeTab}
              date={selectedDate}
              checkInRecords={recordsByDate.checkInRecords}
              timeRecords={recordsByDate.timeRecords}
              achievementLogs={recordsByDate.achievementLogs}
              totalAchievements={dailyStats.totalAchievements}
              checkInCount={dailyStats.checkInCount}
            />
          </div>
        )}
      </main>

      <BottomNavigation 
        activeTab={activeBottomTab} 
        onTabChange={handleBottomTabChange} 
      />
    </div>
  );
}

export default App;