import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Info,
  List,
  Map as MapIcon,
  MapPinned,
  Settings,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  Plan,
  PlanningTarget,
  Suggestion,
  Task,
  Trip,
  TripSummary,
  TripstarAutoRequest,
  TripstarNoteRequest,
} from './sdk/index.js';
import {
  getActiveDataMode,
  getApiBaseUrl,
  setActiveDataMode,
  type DataMode,
} from './config/env.js';
import {
  applyTheme,
  getStoredThemeMode,
  setStoredThemeMode,
  subscribeSystemThemeChange,
  type ThemeMode,
} from './utils/theme.js';
import { getTravelService, resetDemoWorkspace } from './services/travelService.js';
import { saveTaskPreview } from './services/saveTaskPreview.js';
import { clearTripMemoryCache, hydrateTripMemories, hydrateTripMemory } from './services/tripMemoryStore.js';
import {
  clearAllCustomTripCovers,
  clearCustomTripCover,
  rememberTripCover,
} from './utils/format.js';
import { clearAllCheckIns, clearTripCheckIns } from './utils/checkins.js';
import { PlanningFormView } from './components/PlanningFormView.js';
import { SettingsView } from './components/SettingsView.js';
import { SuggestionReviewView } from './components/SuggestionReviewView.js';
import { TaskProgressView } from './components/TaskProgressView.js';
import { TripDetailView } from './components/TripDetailView.js';
import { TripsListView } from './components/TripsListView.js';
import { TripHistoryView } from './components/TripHistoryView.js';

type ActiveView =
  | { name: 'trips' }
  | { name: 'trip-history' }
  | { name: 'trip-detail'; tripId: string; returnTo?: 'trips' | 'trip-history' }
  | { name: 'unsaved-preview'; taskId: string; plan: Plan }
  | { name: 'plan' }
  | { name: 'task-progress'; taskId: string }
  | { name: 'suggestion-review'; tripId: string; suggestionId: string }
  | { name: 'settings' };

interface ToastState {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

export default function App() {
  const [dataMode, setDataMode] = useState<DataMode>(() => getActiveDataMode());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredThemeMode());
  const apiBase = getApiBaseUrl();
  const memorySource = JSON.stringify([dataMode, apiBase]);
  const api = useMemo(() => getTravelService(dataMode), [dataMode, apiBase]);

  useEffect(() => {
    applyTheme(themeMode);
    setStoredThemeMode(themeMode);

    if (themeMode === 'system') {
      return subscribeSystemThemeChange(() => applyTheme('system'));
    }
  }, [themeMode]);

  const handleChangeThemeMode = (nextTheme: ThemeMode) => {
    setThemeMode(nextTheme);
    applyTheme(nextTheme);
    setStoredThemeMode(nextTheme);
    notify(
      nextTheme === 'light'
        ? '已切换至浅色外观'
        : nextTheme === 'dark'
          ? '已切换至深色外观'
          : '已设为跟随主机系统主题',
      'info',
    );
  };

  const [view, rawSetView] = useState<ActiveView>({ name: 'trips' });
  const detailDirty=useRef(false);
  const detailSaving=useRef(false);
  const detailRequest=useRef(0);
  const currentView=useRef<ActiveView>(view);
  currentView.current=view;
  const handleDetailDirty=useCallback((dirty:boolean)=>{detailDirty.current=dirty;},[]);
  const handleDetailSaving=useCallback((saving:boolean)=>{detailSaving.current=saving;},[]);
  const setView=useCallback((next:ActiveView)=>{
    if(detailSaving.current)return false;
    if(detailDirty.current&&!window.confirm('有尚未保存的行程修改，离开将放弃这些修改。是否继续？'))return false;
    detailDirty.current=false;
    detailRequest.current++;
    rawSetView(next);
    return true;
  },[]);
  const historyScrollTop = useRef(0);
  const [historyQuery, setHistoryQuery] = useState('');
  const [historySelectedTrip, setHistorySelectedTrip] = useState<string | null>(null);
  useEffect(() => {
    historyScrollTop.current = 0;
    setHistoryQuery('');
    setHistorySelectedTrip(null);
  }, [memorySource]);

  // 行程列表与当前打开的正式行程
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [tripsLoading, setTripsLoading] = useState(true);
  const [tripsError, setTripsError] = useState<string | null>(null);
  const [tripsSource, setTripsSource] = useState<string | null>(null);

  const [activeTrip, setActiveTrip] = useState<Trip | null>(null);
  const [activeTripLoading, setActiveTripLoading] = useState(false);
  const [activeTripError, setActiveTripError] = useState<string | null>(null);
  const [pendingSuggestions, setPendingSuggestions] = useState<Suggestion[]>([]);

  // 规划与调整上下文
  const [recentTasks, setRecentTasks] = useState<Task[]>([]);
  const [adjustTargetTrip, setAdjustTargetTrip] = useState<Trip | null>(null);
  const [prefillInput, setPrefillInput] = useState<{ mode: 'AUTO' | 'NOTES'; data: unknown } | null>(null);

  const [toast, setToast] = useState<ToastState | null>(null);

  const notify = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = Date.now();
    setToast({ id, message, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3600);
  }, []);

  const loadTrips = useCallback(async () => {
    const isCurrent = () => getActiveDataMode() === dataMode && getApiBaseUrl() === apiBase;
    setTripsLoading(true);
    setTripsError(null);
    try {
      const list = await api.listTrips(30);
      if (!isCurrent()) return;
      await hydrateTripMemories(list.map((trip) => trip.id));
      if (!isCurrent()) return;
      setTripsSource(memorySource);
      setTrips(list);
    } catch (err: unknown) {
      if (!isCurrent()) return;
      setTripsError(err instanceof Error ? err.message : '加载行程列表失败');
      setTrips([]);
    } finally {
      if (isCurrent()) setTripsLoading(false);
    }
  }, [api, dataMode, apiBase, memorySource]);

  const loadTasks = useCallback(async () => {
    const isCurrent=()=>getActiveDataMode()===dataMode&&getApiBaseUrl()===apiBase;
    try {
      const list = await api.listTasks();
      if(isCurrent())setRecentTasks(list);
    } catch {
      // Keep the last snapshot on a transient query failure; a failed refresh is not an empty history.
    }
  }, [api,dataMode,apiBase]);
  const hasRunningTasks=recentTasks.some(task=>task.status==='QUEUED'||task.status==='RUNNING');
  useEffect(()=>{
    if(!hasRunningTasks)return;
    let cancelled=false;
    let timer:ReturnType<typeof setTimeout>;
    const poll=async()=>{await loadTasks();if(!cancelled)timer=setTimeout(poll,3000);};
    timer=setTimeout(poll,1500);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[hasRunningTasks,loadTasks]);

  useEffect(() => {
    void loadTrips();
    void loadTasks();
  }, [loadTrips, loadTasks]);

  const openTripDetail = useCallback(
    async (tripId: string, returnTo: 'trips' | 'trip-history' = 'trips') => {
      const isCurrent = () => getActiveDataMode() === dataMode && getApiBaseUrl() === apiBase;
      if(!setView({ name: 'trip-detail', tripId, returnTo }))return;
      const request=detailRequest.current;
      const isLatest=()=>isCurrent()&&detailRequest.current===request;
      setActiveTripLoading(true);
      setActiveTripError(null);
      try {
        const [tripData, sugList] = await Promise.all([
          api.getTrip(tripId),
          api.listSuggestions(tripId).catch(() => [] as Suggestion[]),
          hydrateTripMemory(tripId),
        ]);
        if (!isLatest()) return;
        rememberTripCover(tripData);
        setActiveTrip(tripData);
        setPendingSuggestions(sugList.filter((s) => s.status === 'PENDING'));
      } catch (err: unknown) {
        if (!isLatest()) return;
        setActiveTrip(null);
        setActiveTripError(err instanceof Error ? err.message : '加载行程详情失败');
      } finally {
        if (isLatest()) setActiveTripLoading(false);
      }
    },
    [api, dataMode, apiBase,setView],
  );

  const handleChangeDataMode = (nextMode: DataMode) => {
    clearTripMemoryCache();
    setActiveDataMode(nextMode);
    setDataMode(nextMode);
    setActiveTrip(null);
    setAdjustTargetTrip(null);
    setPendingSuggestions([]);
    setTrips([]);
    setRecentTasks([]);
    setView({ name: 'trips' });
    notify(
      nextMode === 'demo'
        ? '已切换至示例数据'
        : '已切换至后端数据',
      'info',
    );
  };

  const handleResetDemo = () => {
    resetDemoWorkspace();
    clearAllCustomTripCovers();
    clearAllCheckIns();
    setActiveTrip(null);
    setAdjustTargetTrip(null);
    setPendingSuggestions([]);
    setView({ name: 'trips' });
    void loadTrips();
    void loadTasks();
    notify('已清空全部本地行程、打卡与记忆数据', 'success');
  };

  const handleCreateManualTrip = async (plan: Plan) => {
    const created = await api.createTrip(plan);
    await hydrateTripMemory(created.id);
    rememberTripCover(created);
    notify(`已创建新行程「${created.plan.title}」`, 'success');
    await loadTrips();
    setActiveTrip(created);
    setPendingSuggestions([]);
    setView({ name: 'trip-detail', tripId: created.id });
  };

  const handleSaveUnsavedPlan = async (taskId: string, plan: Plan) => {
    const created = await saveTaskPreview(api, taskId, plan);
    await hydrateTripMemory(created.id);
    rememberTripCover(created);
    notify(`AI 方案已正式保存为「${created.plan.title}」（v${created.version}）`, 'success');
    await loadTrips();
    setActiveTrip(created);
    setPendingSuggestions([]);
    detailDirty.current=false;
    rawSetView({ name: 'trip-detail', tripId: created.id });
  };

  const handleDeleteActiveTrip = async (trip: Trip) => {
    try {
      await api.deleteTrip(trip.id, trip.version);
      setTrips((current) => current.filter((item) => item.id !== trip.id));
      clearCustomTripCover(trip.id);
      clearTripCheckIns(trip.id);
      notify(`已删除行程「${trip.plan.title}」`, 'info');
      setActiveTrip(null);
      setView(view.name === 'trip-detail' && view.returnTo === 'trip-history' ? { name: 'trip-history' } : { name: 'trips' });
      await loadTrips();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : '删除行程失败', 'error');
    }
  };

  const handleSubmitAuto = async (input: TripstarAutoRequest, target?: PlanningTarget) => {
    const task = await api.submitAutoTrip(input, target);
    setPrefillInput(null);
    void loadTasks();
    setView({ name: 'task-progress', taskId: task.id });
  };

  const handleSubmitNote = async (input: TripstarNoteRequest, target?: PlanningTarget) => {
    const task = await api.submitNoteTrip(input, target);
    setPrefillInput(null);
    void loadTasks();
    setView({ name: 'task-progress', taskId: task.id });
  };

  const isImmersiveMapView = view.name === 'trip-detail' || view.name === 'unsaved-preview';

  const primarySection: 'trips' | 'history' | 'plan' | 'settings' =
    view.name === 'trip-history' ? 'history' : view.name === 'settings'
      ? 'settings'
      : view.name === 'plan' || view.name === 'task-progress' || view.name === 'unsaved-preview'
        ? 'plan'
        : 'trips';

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#F5F5F7] dark:bg-[#0D0F14] text-[#1D1D1F] dark:text-[#F5F5F7] relative">
      {/* 电脑端宽幅 macOS 毛玻璃顶栏（左上角品牌图标、居中放大导航、右侧主入口；全屏地图工作台时隐藏） */}
      {!isImmersiveMapView && (
        <header className="hidden md:block fixed top-0 inset-x-0 z-40 h-[72px] glass-bar border-b border-black/[0.07] dark:border-white/[0.09] select-none">
          <div className="w-full max-w-[1680px] mx-auto h-full px-6 sm:px-10 lg:px-14 flex items-center justify-between gap-6">
            {/* 左上角：旅图 App 图标与品牌名 */}
            <button
              type="button"
              onClick={() => {
                setView({ name: 'trips' });
                void loadTrips();
              }}
              className="flex items-center gap-3 py-1.5 pr-2 rounded-2xl hover:opacity-90 transition-opacity cursor-pointer shrink-0 group"
            >
              <div className="w-10 h-10 rounded-[12px] bg-[#1D1D1F] dark:bg-[#272D3C] text-white flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(29,29,31,0.18)] dark:border dark:border-white/12 group-hover:bg-[#0071E3] transition-colors">
                <Compass className="w-5 h-5" />
              </div>
              <div className="flex items-baseline gap-2 text-left">
                <span className="text-[20px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-nowrap">
                  旅图
                </span>
              </div>
            </button>

            {/* 中央：更大更清晰的三大核心导航 */}
            <nav
              className="flex items-center gap-1 bg-black/[0.045] dark:bg-white/[0.07] p-1.5 rounded-full"
              aria-label="主导航"
            >
              <FloatingNavTab
                icon={<MapIcon className="w-4 h-4" />}
                label="行程画廊"
                active={primarySection === 'trips'}
                onClick={() => {
                  setView({ name: 'trips' });
                  void loadTrips();
                }}
              />
              <FloatingNavTab
                icon={<List className="w-4 h-4" />}
                label="历史行程"
                active={primarySection === 'history'}
                onClick={() => setView({ name: 'trip-history' })}
              />
              <FloatingNavTab
                icon={<Sparkles className="w-4 h-4" />}
                label="AI 规划"
                active={primarySection === 'plan'}
                onClick={() => {
                  setAdjustTargetTrip(null);
                  setView({ name: 'plan' });
                  void loadTasks();
                }}
              />
              <FloatingNavTab
                icon={<Settings className="w-4 h-4" />}
                label="设置"
                active={primarySection === 'settings'}
                onClick={() => setView({ name: 'settings' })}
              />
            </nav>

            {/* 右侧：主操作按钮 */}
            <div className="flex items-center shrink-0">
              {trips.length > 0 ? (
                <button
                  type="button"
                  onClick={() => void openTripDetail(activeTrip?.id ?? trips[0].id, view.name === 'trip-history' ? 'trip-history' : 'trips')}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0071E3] hover:bg-[#0077ED] text-white text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer shadow-sm transition-colors"
                >
                  <MapPinned className="w-4 h-4" />
                  <span>{activeTrip ? '返回当前地图' : '打开最新行程'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setAdjustTargetTrip(null);
                    setView({ name: 'plan' });
                  }}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0071E3] hover:bg-[#0077ED] text-white text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer shadow-sm transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>新建 AI 规划</span>
                </button>
              )}
            </div>
          </div>
        </header>
      )}

      {/* 主内容视口（无侧边栏遮挡，全宽释放） */}
      <main className="flex-1 min-w-0 min-h-0 overflow-hidden relative">
        {view.name === 'trips' && (
          <TripsListView
            trips={tripsSource === memorySource ? trips : []}
            recentTasks={recentTasks}
            loading={tripsLoading || (tripsSource !== memorySource && !tripsError)}
            error={tripsError}
            dataMode={dataMode}
            onRefresh={() => {
              void loadTrips();
              void loadTasks();
            }}
            onOpenTrip={(id) => void openTripDetail(id)}
            onOpenTask={(taskId) => setView({ name: 'task-progress', taskId })}
            onGoPlan={(prefill) => {
              setAdjustTargetTrip(null);
              setPrefillInput(prefill??null);
              setView({ name: 'plan' });
            }}
            onSubmitAuto={(input) => handleSubmitAuto(input)}
            onSubmitNote={(input) => handleSubmitNote(input)}
            onCreateManualTrip={handleCreateManualTrip}
            onMemoryUpdated={()=>void loadTrips()}
            onNotify={notify}
            onResetDemo={dataMode === 'demo' ? handleResetDemo : undefined}
          />
        )}

        {view.name === 'trip-history' && (
          <TripHistoryView
            trips={tripsSource === memorySource ? trips : []}
            loading={tripsLoading || (tripsSource !== memorySource && !tripsError)}
            error={tripsError}
            query={historyQuery}
            scrollTop={historyScrollTop.current}
            selectedTripId={historySelectedTrip}
            onMemoryUpdated={()=>void loadTrips()}
            onNotify={notify}
            onQueryChange={(query) => { historyScrollTop.current = 0; setHistoryQuery(query); }}
            onScrollPositionChange={(top) => { historyScrollTop.current = top; }}
            onOpenTrip={(id) => { setHistorySelectedTrip(id); void openTripDetail(id, 'trip-history'); }}
            onRefresh={() => void loadTrips()}
            onBack={() => setView({ name: 'trips' })}
          />
        )}

        {view.name === 'trip-detail' && (
          activeTripLoading ? (
            <div className="h-full w-full flex flex-col items-center justify-center gap-3 bg-[#E9EDF2] text-sm text-[#6E6E73]">
              <div className="w-8 h-8 rounded-full border-2 border-[#0071E3]/25 border-t-[#0071E3] animate-spin" />
              <span>加载中…</span>
            </div>
          ) : activeTripError ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center">
              <p className="text-sm text-red-600">{activeTripError}</p>
              <button
                type="button"
                onClick={() => setView(view.returnTo === 'trip-history' ? { name: 'trip-history' } : { name: 'trips' })}
                className="mt-4 px-5 py-2 rounded-full bg-[#1D1D1F] text-white text-xs font-medium cursor-pointer"
              >
                {view.returnTo === 'trip-history' ? '返回历史行程' : '返回行程画廊'}
              </button>
            </div>
          ) : (
            <TripDetailView
              trip={activeTrip}
              onDirtyChange={handleDetailDirty}
              onSavingChange={handleDetailSaving}
              api={api}
              dataMode={dataMode}
              pendingSuggestions={pendingSuggestions}
              backLabel={view.returnTo === 'trip-history' ? '返回历史行程' : '返回行程画廊'}
              onBack={() => {
                setView(view.returnTo === 'trip-history' ? { name: 'trip-history' } : { name: 'trips' });
              }}
              onTripUpdated={(updated) => {
                rememberTripCover(updated);
                if(currentView.current.name==='trip-detail'&&currentView.current.tripId===updated.id)setActiveTrip(updated);
                void loadTrips();
              }}
              onStartAiAdjust={(target) => {
                setAdjustTargetTrip(target);
                setView({ name: 'plan' });
              }}
              onOpenSuggestion={(tripId, suggestionId) =>
                setView({ name: 'suggestion-review', tripId, suggestionId })
              }
              onDeleteTrip={handleDeleteActiveTrip}
              onNotify={notify}
            />
          )
        )}

        {view.name === 'unsaved-preview' && (
          <TripDetailView
            unsavedPlan={view.plan}
            onDirtyChange={handleDetailDirty}
            onSavingChange={handleDetailSaving}
            api={api}
            dataMode={dataMode}
            onBack={() => setView({ name: 'task-progress', taskId: view.taskId })}
            onTripUpdated={() => undefined}
            onSaveUnsavedPlan={(plan) => handleSaveUnsavedPlan(view.taskId, plan)}
            onStartAiAdjust={() => undefined}
            onOpenSuggestion={() => undefined}
            onNotify={notify}
          />
        )}

        {view.name === 'plan' && (
          <PlanningFormView
            dataMode={dataMode}
            adjustTargetTrip={adjustTargetTrip}
            recentTasks={recentTasks}
            prefillInput={prefillInput}
            onClearAdjustTarget={() => setAdjustTargetTrip(null)}
            onSubmitAuto={handleSubmitAuto}
            onSubmitNote={handleSubmitNote}
            onOpenTask={(taskId) => setView({ name: 'task-progress', taskId })}
          />
        )}

        {view.name === 'task-progress' && (
          <TaskProgressView
            taskId={view.taskId}
            api={api}
            onBackToPlanning={() => {
              setView({ name: 'plan' });
              void loadTasks();
            }}
            onPreviewGeneratedPlan={(taskId, plan) => setView({ name: 'unsaved-preview', taskId, plan })}
            onOpenSavedTrip={(tripId) => void openTripDetail(tripId)}
            onTaskSettled={loadTasks}
            onOpenSuggestion={(tripId, suggestionId) =>
              setView({ name: 'suggestion-review', tripId, suggestionId })
            }
            onResubmitWithInput={(mode, rawInput) => {
              setPrefillInput({ mode, data: rawInput });
              setView({ name: 'plan' });
            }}
            onNotify={notify}
          />
        )}

        {view.name === 'suggestion-review' && (
          <SuggestionReviewView
            tripId={view.tripId}
            suggestionId={view.suggestionId}
            api={api}
            onBackToTrip={(tripId) => void openTripDetail(tripId)}
            onApplied={(updatedTrip) => {
              setPendingSuggestions([]);
              setAdjustTargetTrip(null);
              void loadTrips();
              void openTripDetail(updatedTrip.id);
            }}
            onCancelled={(tripId) => void openTripDetail(tripId)}
            onNotify={notify}
          />
        )}

        {view.name === 'settings' && (
          <SettingsView
            dataMode={dataMode}
            themeMode={themeMode}
            api={api}
            onChangeDataMode={handleChangeDataMode}
            onChangeThemeMode={handleChangeThemeMode}
            onResetDemo={handleResetDemo}
            onNotify={notify}
          />
        )}

        {/* 悬浮毛玻璃轻提示 Toast */}
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[1200] max-w-md spatial-glass rounded-full px-5 py-2.5 flex items-center gap-2.5 text-xs font-medium text-[#1D1D1F]"
            >
              {toast.tone === 'success' && (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              {toast.tone === 'error' && <XCircle className="w-4 h-4 text-red-600 shrink-0" />}
              {toast.tone === 'info' && <Info className="w-4 h-4 text-[#0071E3] shrink-0" />}
              <span className="leading-snug">{toast.message}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* 手机端底部标签栏（电脑端完全隐藏；全屏地图详情页时亦自动让位给工作台底栏） */}
      {!isImmersiveMapView && (
        <nav
          className="flex md:hidden items-center justify-around glass-bar border-t border-black/8 py-2 px-4 shrink-0"
          style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
          aria-label="移动端导航"
        >
          <MobileTab
            icon={<MapIcon className="w-5 h-5" />}
            label="行程"
            active={primarySection === 'trips'}
            onClick={() => {
              setView({ name: 'trips' });
              void loadTrips();
            }}
          />
          <MobileTab
            icon={<List className="w-5 h-5" />}
            label="历史"
            active={primarySection === 'history'}
            onClick={() => setView({ name: 'trip-history' })}
          />
          <MobileTab
            icon={<Sparkles className="w-5 h-5" />}
            label="规划"
            active={primarySection === 'plan'}
            onClick={() => {
              setAdjustTargetTrip(null);
              setView({ name: 'plan' });
              void loadTasks();
            }}
          />
          <MobileTab
            icon={<Settings className="w-5 h-5" />}
            label="设置"
            active={primarySection === 'settings'}
            onClick={() => setView({ name: 'settings' })}
          />
        </nav>
      )}
    </div>
  );
}

function FloatingNavTab({
  icon,
  label,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex items-center gap-2 px-5 py-2 rounded-full text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
        active
          ? 'text-[#1D1D1F] dark:text-white font-semibold'
          : 'text-[#6E6E73] dark:text-[#A1A1AA] hover:text-[#1D1D1F] dark:hover:text-white font-medium'
      }`}
    >
      {active && (
        <motion.span
          layoutId="top-nav-active-pill"
          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          className="absolute inset-0 rounded-full bg-white dark:bg-[#2B3242] shadow-[0_2px_6px_rgba(0,0,0,0.08)] dark:shadow-[0_2px_10px_rgba(0,0,0,0.35)]"
        />
      )}
      <span className="relative z-10 flex items-center gap-2">
        {icon}
        <span>{label}</span>
      </span>
    </button>
  );
}

function MobileTab({
  icon,
  label,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-center justify-center gap-0.5 min-w-[64px] min-h-[44px] rounded-xl text-[11px] font-medium cursor-pointer ${
        active ? 'text-[#0071E3]' : 'text-[#6E6E73]'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
