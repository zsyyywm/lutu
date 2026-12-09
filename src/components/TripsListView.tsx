import { getLocalIsoDate } from '../utils/localDate.js';
import { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  ArrowUpRight,
  Compass,
  FileText,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  createEmptyPlan,
  type Plan,
  type Task,
  type TripSummary,
  type TripstarAutoRequest,
  type TripstarNoteRequest,
} from '../sdk/index.js';
import type { DataMode } from '../config/env.js';
import {
  addDays,
  EXTRA_SCENERY_IMAGES,
  formatRelativeTime,
} from '../utils/format.js';
import { SceneryImage } from './SceneryImage.js';
import { TravelFootprintMap } from './TravelFootprintMap.js';
import { AppleDatePicker } from './AppleDatePicker.js';
import {buildPlanningPrefill, type PlanningPrefill} from '../utils/planningPrefill.js';

interface TripsListViewProps {
  trips: TripSummary[];
  recentTasks: Task[];
  loading: boolean;
  error: string | null;
  dataMode: DataMode;
  onRefresh: () => void;
  onOpenTrip: (tripId: string) => void;
  onOpenTask: (taskId: string) => void;
  onGoPlan: (prefill?:PlanningPrefill) => void;
  onSubmitAuto: (input: TripstarAutoRequest) => Promise<void>;
  onSubmitNote: (input: TripstarNoteRequest) => Promise<void>;
  onCreateManualTrip: (plan: Plan) => Promise<void>;
  onResetDemo?: () => void;
  onMemoryUpdated?:()=>void;
  onNotify?:(message:string,tone?:'info'|'success'|'error')=>void;
}

type LaunchMode = 'ai' | 'manual';

const TASK_STATUS_LABEL: Record<string, { text: string; dot: string }> = {
  QUEUED: { text: '排队中', dot: 'bg-amber-500' },
  RUNNING: { text: '多 Agent 协作中', dot: 'bg-[#0071E3]' },
  SUCCEEDED: { text: '已生成方案', dot: 'bg-emerald-500' },
  FAILED: { text: '执行失败', dot: 'bg-red-500' },
  INTERRUPTED: { text: '任务中断', dot: 'bg-amber-600' },
};

export function TripsListView({
  trips,
  recentTasks,
  loading,
  error,
  dataMode,
  onRefresh,
  onOpenTrip,
  onOpenTask,
  onGoPlan,
  onSubmitAuto,
  onSubmitNote,
  onCreateManualTrip,
  onResetDemo,
  onMemoryUpdated,
  onNotify,
}: TripsListViewProps) {
  const today = getLocalIsoDate();

  // 顶部「智能出发台」状态（新用户进入时完全空白，无硬编码预填城市或日期）
  const [launchMode, setLaunchMode] = useState<LaunchMode>('ai');
  const [cityInput, setCityInput] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [budgetInput, setBudgetInput] = useState('');
  const [preferenceNote, setPreferenceNote] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [showGuideAttach, setShowGuideAttach] = useState(false);
  const [launchSubmitting, setLaunchSubmitting] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);

  const [showManualModal, setShowManualModal] = useState(false);

  const visibleTasks = recentTasks.slice(0, 3);

  const planningPrefill=()=>buildPlanningPrefill({cityInput,startDate,endDate,defaultStartDate:today,budgetInput,preferenceNote,noteInput});
  const handleGoPlan=()=>{
    try{setLaunchError(null);onGoPlan(planningPrefill());}
    catch(error){setLaunchError(error instanceof Error?error.message:'无法打开规划设置');}
  };

  const handleLaunchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLaunchError(null);

    const effectiveStart = startDate || today;
    const effectiveEnd = endDate || addDays(effectiveStart, 2);

    if (effectiveEnd < effectiveStart) {
      setLaunchError('结束日期不能早于出发日期');
      return;
    }

    const parsedBudget = budgetInput.trim() === '' ? null : Number(budgetInput);
    if (parsedBudget !== null && (!Number.isFinite(parsedBudget) || parsedBudget < 0)) {
      setLaunchError('预算上限请填写非负数字，或留空表示未设上限');
      return;
    }

    if (launchMode === 'ai') {
      const cities = cityInput
        .split(/[,，、\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const rawGuide = noteInput.trim();

      if (cities.length === 0 && !rawGuide) {
        setLaunchError('请输入目的地城市，或附带小红书链接 / 参考攻略');
        return;
      }

      setLaunchSubmitting(true);
      try {
        const prefill=planningPrefill();
        if(prefill.mode==='NOTES'){
          const {share_text,note_content,requirement,start_date,budget}=prefill.data as TripstarNoteRequest;
          await onSubmitNote({share_text,note_content,requirement,start_date,budget});
        }
        else await onSubmitAuto(prefill.data as TripstarAutoRequest);
      } catch (err: unknown) {
        setLaunchError(err instanceof Error ? err.message : '发起 AI 规划失败');
      } finally {
        setLaunchSubmitting(false);
      }
      return;
    }

    // 空白地图自排模式：直接创建空白行程并进入该城市实景地图
    const primaryCity = cityInput
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)[0];
    if (!primaryCity) {
      setLaunchError('请输入要打开实景地图的目的地城市，例如：杭州、成都');
      return;
    }

    setLaunchSubmitting(true);
    try {
      const emptyPlan = createEmptyPlan({
        city: primaryCity,
        title: `${primaryCity}自由行`,
        startDate: effectiveStart,
        endDate: effectiveEnd,
        budget: parsedBudget,
        budgetSpecified: parsedBudget !== null,
      });
      await onCreateManualTrip(emptyPlan);
    } catch (err: unknown) {
      setLaunchError(err instanceof Error ? err.message : '创建空白地图行程失败');
    } finally {
      setLaunchSubmitting(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F5F5F7]">
      {/* 一、全屏宽幅沉浸式「智能出发台」Hero（左右全出血消除空旷感，独立于后端库内数据） */}
      <motion.section
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-full overflow-hidden pt-8 md:pt-[72px] min-h-[500px] lg:min-h-[550px] flex flex-col justify-end"
      >
        {/* 全出血高清风景底图 */}
        <SceneryImage
          src={EXTRA_SCENERY_IMAGES.daliErhai}
          alt="旅图出发台风景背景"
          label="探索目的地"
          className="absolute inset-0 w-full h-full object-cover scale-[1.01]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/48 via-black/42 to-black/74" />

        <div className="relative z-10 w-full max-w-[1680px] mx-auto px-6 sm:px-10 lg:px-14 py-12 lg:py-16 flex flex-col justify-between gap-10">
          {/* 顶部编辑级大标题 */}
          <div className="max-w-3xl">
            <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-semibold tracking-tight text-white leading-[1.1] text-balance">
              下一站去哪？
            </h1>
          </div>

          {/* 中央核心：宽幅 macOS 毛玻璃交互式出发控制台 */}
          <div className="space-y-4">
            <div className="bg-white/[0.96] dark:bg-[#171B24]/[0.94] backdrop-blur-2xl rounded-[28px] p-4 sm:p-5 lg:p-6 shadow-[0_24px_64px_rgba(0,0,0,0.28)] border border-white/80 dark:border-white/12">
              {/* 顶部模式切换 + 完整规划页入口 */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-black/[0.07] dark:border-white/[0.08]">
                <div className="inline-flex items-center bg-[#F5F5F7] dark:bg-[#0D0F14] p-1 rounded-full border border-transparent dark:border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => {
                      setLaunchMode('ai');
                      setLaunchError(null);
                    }}
                    className={`px-4 py-2 rounded-full text-xs sm:text-sm font-medium flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
                      launchMode === 'ai'
                        ? 'bg-white dark:bg-[#2B3242] text-[#1D1D1F] dark:text-white shadow-xs font-semibold'
                        : 'text-[#6E6E73] dark:text-[#A1A1AA] hover:text-[#1D1D1F] dark:hover:text-white'
                    }`}
                  >
                    <Sparkles className="w-4 h-4 text-[#0071E3]" />
                    AI 智能规划
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLaunchMode('manual');
                      setLaunchError(null);
                    }}
                    className={`px-4 py-2 rounded-full text-xs sm:text-sm font-medium flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
                      launchMode === 'manual'
                        ? 'bg-white dark:bg-[#2B3242] text-[#1D1D1F] dark:text-white shadow-xs font-semibold'
                        : 'text-[#6E6E73] dark:text-[#A1A1AA] hover:text-[#1D1D1F] dark:hover:text-white'
                    }`}
                  >
                    <MapPin className="w-4 h-4" />
                    手动规划
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  {launchMode === 'ai' && (
                    <button
                      type="button"
                      onClick={() => setShowGuideAttach((v) => !v)}
                      className={`text-xs sm:text-sm font-medium flex items-center gap-1.5 px-3 py-1.5 rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                        showGuideAttach || noteInput.trim()
                          ? 'bg-[#0071E3]/10 dark:bg-[#0A84FF]/20 text-[#0071E3] dark:text-[#60A5FA]'
                          : 'bg-[#F5F5F7] dark:bg-[#222836] text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/8 dark:hover:bg-[#2B3242]'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{noteInput.trim() ? '已附带参考攻略' : '+ 导入攻略 / 小红书'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleGoPlan}
                    className="text-xs sm:text-sm font-medium text-[#6E6E73] hover:text-[#0071E3] flex items-center gap-1.5 px-2.5 py-1 rounded-full transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <SlidersHorizontal className="w-4 h-4" />
                    <span>规划设置</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* 交互式输入表单（充裕行高与内边距，彻底避免字体底部裁切） */}
              <form onSubmit={handleLaunchSubmit} className="space-y-3">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
                  <div className="lg:col-span-4 rounded-2xl bg-[#F5F5F7] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#0071E3]/25 px-4 py-3 flex flex-col justify-center transition-all">
                    <label className="block text-xs font-medium text-[#6E6E73] mb-1">
                      {launchMode === 'ai'
                        ? noteInput.trim()
                          ? '目的地城市（选填）'
                          : '目的地城市'
                        : '主目的地城市'}
                    </label>
                    <input
                      type="text"
                      value={cityInput}
                      onChange={(e) => setCityInput(e.target.value)}
                      className="w-full h-7 bg-transparent text-[15px] leading-normal font-medium text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none"
                    />
                  </div>

                  <div className="lg:col-span-4 grid grid-cols-2 gap-3">
                    <div className="rounded-2xl bg-[#F5F5F7] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#0071E3]/25 px-4 py-3 flex flex-col justify-center transition-all">
                      <span className="block text-xs font-medium text-[#6E6E73] mb-1">
                        出发日期
                      </span>
                      <AppleDatePicker
                        value={startDate}
                        onChange={(next) => {
                          setStartDate(next);
                          if (next && endDate && endDate < next) {
                            setEndDate('');
                          }
                        }}
                        rangeStart={startDate}
                        rangeEnd={endDate}
                        variant="inline"
                        compact
                        placeholder="选择日期"
                        ariaLabel="出发日期"
                      />
                    </div>
                    <div className="rounded-2xl bg-[#F5F5F7] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#0071E3]/25 px-4 py-3 flex flex-col justify-center transition-all">
                      <span className="block text-xs font-medium text-[#6E6E73] mb-1">
                        结束日期
                      </span>
                      <AppleDatePicker
                        value={endDate}
                        onChange={setEndDate}
                        minDate={startDate || undefined}
                        rangeStart={startDate}
                        rangeEnd={endDate}
                        variant="inline"
                        compact
                        align="right"
                        placeholder="选择日期"
                        ariaLabel="结束日期"
                      />
                    </div>
                  </div>

                  <div className="lg:col-span-2 rounded-2xl bg-[#F5F5F7] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#0071E3]/25 px-4 py-3 flex flex-col justify-center transition-all">
                    <label className="block text-xs font-medium text-[#6E6E73] mb-1">
                      预算上限 (¥)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={100}
                      value={budgetInput}
                      onChange={(e) => setBudgetInput(e.target.value)}
                      placeholder="留空不限"
                      className="w-full h-7 bg-transparent text-[15px] leading-normal text-[#1D1D1F] placeholder:text-[#86868B] tabular-nums focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={launchSubmitting}
                    className="lg:col-span-2 min-h-[64px] rounded-2xl bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-60 text-white text-[15px] font-semibold px-6 py-3.5 flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer shadow-sm"
                  >
                    {launchSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : launchMode === 'ai' ? (
                      <Sparkles className="w-4 h-4" />
                    ) : (
                      <MapPin className="w-4 h-4" />
                    )}
                    <span>
                      {launchSubmitting
                        ? '启动中…'
                        : launchMode === 'ai'
                          ? noteInput.trim()
                            ? '融合攻略规划'
                            : 'AI 生成行程'
                          : '进入实景地图'}
                    </span>
                  </button>
                </div>

                {/* 可选内联参考攻略附带槽 */}
                {launchMode === 'ai' && (showGuideAttach || noteInput.trim()) && (
                  <div className="rounded-2xl bg-[#F5F5F7] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#0071E3]/25 px-4 py-3 flex items-center gap-3 transition-all">
                    <FileText className="w-4 h-4 text-[#0071E3] shrink-0" />
                    <input
                      type="text"
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="小红书链接或攻略文本（选填）"
                      className="flex-1 h-7 bg-transparent text-sm leading-normal text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setNoteInput('');
                        setShowGuideAttach(false);
                      }}
                      className="p-1 rounded-full text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/5 cursor-pointer shrink-0"
                      aria-label="收起攻略输入"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {launchError && (
                  <p className="text-xs text-red-600 px-1 pt-0.5">{launchError}</p>
                )}
              </form>
            </div>
          </div>
        </div>
      </motion.section>

      {/* 下方宽幅主体内容区（与顶栏和 Hero 对齐 max-w-[1680px]，彻底告别窄列空旷感） */}
      <div className="w-full max-w-[1680px] mx-auto px-6 sm:px-10 lg:px-14 py-12 pb-20 space-y-12">

        {/* 二、进行中 / 最近 AI 规划任务条（仅当后端存在任务记录时展示） */}
        {visibleTasks.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#1D1D1F]">最近多 Agent 规划任务</h2>
              <button
                type="button"
                onClick={()=>onGoPlan()}
                className="text-xs text-[#0071E3] hover:underline cursor-pointer"
              >
                查看规划工作台
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {visibleTasks.map((task) => {
                const statusMeta = TASK_STATUS_LABEL[task.status] ?? {
                  text: task.status,
                  dot: 'bg-[#86868B]',
                };
                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onOpenTask(task.id)}
                    className="text-left bg-white border border-black/[0.07] hover:border-[#0071E3]/40 rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3 transition-all shadow-xs cursor-pointer group"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-medium text-[#1D1D1F]">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${statusMeta.dot}`} />
                        <span className="truncate">
                          {task.request?.city ? `${task.request.city} · ` : ''}
                          {task.request?.mode === 'NOTES' ? '小红书攻略规划' : 'AI 智能规划'} ·{' '}
                          {statusMeta.text}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#6E6E73] mt-1 truncate tabular-nums">
                        {task.stage || '等待调度'} · {formatRelativeTime(task.updatedAt)}
                      </div>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-[#86868B] group-hover:text-[#0071E3] shrink-0 transition-colors" />
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 三、旅行足迹与历史列表入口 */}
        <section className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#1D1D1F]">
                我的行程
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onRefresh}
                className="px-3.5 py-2 rounded-full bg-white border border-black/10 hover:bg-black/[0.02] text-xs font-medium text-[#6E6E73] hover:text-[#1D1D1F] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                刷新
              </button>
              <button
                type="button"
                onClick={() => setShowManualModal(true)}
                className="px-4 py-2 rounded-full bg-white border border-black/10 hover:border-black/20 text-xs font-medium text-[#1D1D1F] flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                手动新建空白行程
              </button>
            </div>
          </div>

          {/* 接口报错横幅 */}
          {error && (
            <div className="bg-white border border-red-200 rounded-[24px] p-6 flex flex-wrap items-center justify-between gap-4">
              <div className="text-sm text-red-700">{error}</div>
              <button
                type="button"
                onClick={onRefresh}
                className="px-4 py-2 rounded-full bg-red-50 text-red-700 text-xs font-medium hover:bg-red-100 shrink-0 cursor-pointer"
              >
                重试加载
              </button>
            </div>
          )}

          {/* 足迹加载态骨架 */}
          {loading && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-pulse">
              <div className="h-[180px] rounded-[28px] bg-black/[0.06]" />
              <div className="h-[180px] rounded-[28px] bg-black/[0.06]" />
              <div className="h-[180px] rounded-[28px] bg-black/[0.06]" />
            </div>
          )}

          {/* 计划城市与明确标记已打卡的城市分别展示。 */}
          {!loading && !error && (
            <TravelFootprintMap
              trips={trips}
              onOpenTrip={onOpenTrip}
              onMemoryUpdated={onMemoryUpdated}
              onNotify={onNotify}
            />
          )}

          {/* 真实空库状态（干净克制，新用户从零开始体验） */}
          {!loading && !error && trips.length === 0 && (
            <div className="bg-white border border-black/[0.07] rounded-[28px] px-8 py-10 flex flex-col sm:flex-row items-center justify-between gap-6 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_12px_32px_rgba(0,0,0,0.04)]">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-[#F5F5F7] flex items-center justify-center text-[#6E6E73] shrink-0">
                  <Compass className="w-6 h-6 stroke-[1.5]" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-[#1D1D1F]">暂无行程</h3>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowManualModal(true)}
                  className="px-5 py-2.5 rounded-full bg-[#1D1D1F] hover:bg-black/85 text-white text-xs font-medium whitespace-nowrap cursor-pointer transition-colors"
                >
                  新建空白行程
                </button>
                <button
                  type="button"
                  onClick={()=>onGoPlan()}
                  className="px-4 py-2.5 rounded-full border border-black/10 hover:bg-[#F5F5F7] text-xs font-medium text-[#0071E3] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  去 AI 规划
                </button>
              </div>
            </div>
          )}

        </section>
      </div>

      {/* 手动新建行程弹窗 */}
      {showManualModal && (
        <ManualCreateTripModal
          onClose={() => setShowManualModal(false)}
          onCreate={async (plan) => {
            await onCreateManualTrip(plan);
            setShowManualModal(false);
          }}
        />
      )}

    </div>
  );
}

function ManualCreateTripModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (plan: Plan) => Promise<void>;
}) {
  const today = getLocalIsoDate();
  const [city, setCity] = useState('');
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [budgetStr, setBudgetStr] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const cleanCity = city.trim();
      if (!cleanCity) {
        setError('请输入主目的地城市');
        return;
      }
      const effectiveStart = startDate || today;
      const effectiveEnd = endDate || addDays(effectiveStart, 2);
      if (effectiveEnd < effectiveStart) {
        setError('结束日期不能早于出发日期');
        return;
      }
      const budget = budgetStr.trim() === '' ? null : Number(budgetStr);
      if (budget !== null && (!Number.isFinite(budget) || budget < 0)) {
        setError('预算上限须为非负数字，或留空表示未设上限');
        return;
      }
      const emptyPlan = createEmptyPlan({
        city: cleanCity,
        title: title.trim() || `${cleanCity}自由行`,
        startDate: effectiveStart,
        endDate: effectiveEnd,
        budget,
        budgetSpecified: budget !== null,
      });
      setSubmitting(true);
      await onCreate(emptyPlan);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '创建行程失败');
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white border border-black/10 rounded-[28px] w-full max-w-md shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-black/8 flex items-center justify-between">
          <h3 className="text-base font-semibold text-[#1D1D1F]">手动新建空白行程</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <label className="block text-xs font-medium text-[#6E6E73]">
            主目的地城市 *
            <input
              type="text"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1.5 w-full h-11 rounded-2xl border border-black/12 px-4 text-sm leading-normal text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none focus:border-[#0071E3]"
            />
          </label>

          <label className="block text-xs font-medium text-[#6E6E73]">
            行程名称（选填）
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="行程名称"
              className="mt-1.5 w-full h-11 rounded-2xl border border-black/12 px-4 text-sm leading-normal text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none focus:border-[#0071E3]"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <div className="block text-xs font-medium text-[#6E6E73]">
              <span>出发日期（选填）</span>
              <AppleDatePicker
                value={startDate}
                onChange={(next) => {
                  setStartDate(next);
                  if (next && endDate && endDate < next) {
                    setEndDate('');
                  }
                }}
                rangeStart={startDate}
                rangeEnd={endDate}
                compact
                placeholder="选择日期"
                ariaLabel="出发日期"
              />
            </div>
            <div className="block text-xs font-medium text-[#6E6E73]">
              <span>结束日期（选填）</span>
              <AppleDatePicker
                value={endDate}
                onChange={setEndDate}
                minDate={startDate || undefined}
                rangeStart={startDate}
                rangeEnd={endDate}
                compact
                align="right"
                placeholder="选择日期"
                ariaLabel="结束日期"
              />
            </div>
          </div>

          <label className="block text-xs font-medium text-[#6E6E73]">
            预算上限（人民币，选填）
            <input
              type="number"
              min={0}
              step={100}
              value={budgetStr}
              onChange={(e) => setBudgetStr(e.target.value)}
              placeholder="不限"
              className="mt-1.5 w-full h-11 rounded-2xl border border-black/12 px-4 text-sm leading-normal text-[#1D1D1F] placeholder:text-[#86868B] tabular-nums focus:outline-none focus:border-[#0071E3]"
            />
          </label>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-full text-sm text-[#6E6E73] hover:bg-black/5 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 rounded-full bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
            >
              {submitting ? '创建中…' : '创建并进入地图'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
