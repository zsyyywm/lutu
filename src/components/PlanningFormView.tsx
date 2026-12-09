import { getLocalIsoDate } from '../utils/localDate.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Clock,
  Link2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  PlanningTarget,
  Task,
  Trip,
  TripstarAutoRequest,
  TripstarNoteRequest,
} from '../sdk/index.js';
import type { DataMode } from '../config/env.js';
import { addDays, formatRelativeTime, getStageMeta } from '../utils/format.js';
import { AppleDatePicker } from './AppleDatePicker.js';
import {KEEP_DAILY_PREFERENCES,KEEP_DAILY_LABEL,preferenceValueForForm,submittedAdjustmentPreference} from '../utils/tripPreferences.js';

interface PlanningFormViewProps {
  dataMode: DataMode;
  adjustTargetTrip: Trip | null;
  recentTasks: Task[];
  prefillInput?: { mode: 'AUTO' | 'NOTES'; data: unknown } | null;
  onClearAdjustTarget: () => void;
  onSubmitAuto: (input: TripstarAutoRequest, target?: PlanningTarget) => Promise<void>;
  onSubmitNote: (input: TripstarNoteRequest, target?: PlanningTarget) => Promise<void>;
  onOpenTask: (taskId: string) => void;
}

const TRANSPORT_OPTIONS = ['公共交通', '自驾', '打车与网约车', '步行与地铁优先'];
const ACCOMMODATION_OPTIONS = ['舒适型酒店', '精品设计民宿', '高星度假酒店', '经济实用型'];
const PREFERENCE_OPTIONS = [
  '自然风光',
  '历史人文',
  '地道美食',
  '慢节奏休闲',
  '摄影打卡',
  '咖啡与老街',
  '亲子友好',
];

export function PlanningFormView({
  dataMode,
  adjustTargetTrip,
  recentTasks,
  prefillInput,
  onClearAdjustTarget,
  onSubmitAuto,
  onSubmitNote,
  onOpenTask,
}: PlanningFormViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 统一规划表单状态：默认保持空白，不预填写死城市或预选偏好
  const [cities, setCities] = useState<Array<{ id: string; city: string; days: number }>>([
    { id: 'c1', city: '', days: 2 },
  ]);
  const [startDate, setStartDate] = useState('');
  const [transportation, setTransportation] = useState('');
  const [accommodation, setAccommodation] = useState('');
  const [transportChanged,setTransportChanged]=useState(false);
  const [accommodationChanged,setAccommodationChanged]=useState(false);
  const [preferences, setPreferences] = useState<string[]>([]);
  const [customPreferences, setCustomPreferences] = useState<string[]>([]);
  const [showCustomPrefInput, setShowCustomPrefInput] = useState(false);
  const [customPrefInput, setCustomPrefInput] = useState('');
  const [freeText, setFreeText] = useState('');
  const [budget, setBudget] = useState('');

  // 可选参考攻略（小红书分享链接 / 攻略正文 / 本地文本导入）
  const [shareText, setShareText] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [guideExpanded, setGuideExpanded] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [taskFilter, setTaskFilter] = useState<'all' | 'SUCCEEDED' | 'FAILED'>('all');
  const visibleTasks = taskFilter === 'all'
    ? recentTasks.slice(0, 6)
    : recentTasks.filter(task => task.status === taskFilter);

  useEffect(() => {
    if (!adjustTargetTrip) return;
    const plan = adjustTargetTrip.plan;
    const grouped: Array<{ id: string; city: string; days: number }> = [];
    plan.days.forEach((day, idx) => {
      const c = day.city || plan.city;
      const prev = grouped[grouped.length - 1];
      if (prev && prev.city === c) prev.days += 1;
      else grouped.push({ id: `adj-${idx}`, city: c, days: 1 });
    });
    if (grouped.length > 0) setCities(grouped);
    setStartDate(plan.startDate);
    setBudget(plan.budgetSpecified === false ? '' : String(plan.budget));
    setTransportation(preferenceValueForForm(plan,'transportation'));
    setAccommodation(preferenceValueForForm(plan,'accommodation'));
    setTransportChanged(false);setAccommodationChanged(false);
  }, [adjustTargetTrip]);

  useEffect(() => {
    if (!prefillInput) return;
    const raw = prefillInput.data as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') return;
    const rawCities = raw.cities as Array<{city?:string;days?:number}> | undefined;
    if(Array.isArray(rawCities)&&rawCities.length){
      setCities(rawCities.map((city,index)=>({id:`pre-${index}`,city:String(city.city??''),days:Math.max(1,Number(city.days)||1)})));
    }else if(typeof raw.city==='string'&&raw.city.trim()){
      setCities([{id:'pre-0',city:raw.city,days:Math.max(1,Number(raw.travel_days)||1)}]);
    }
    if (typeof raw.start_date === 'string') setStartDate(raw.start_date);
    setBudget(typeof raw.budget === 'number' ? String(raw.budget) : '');
    if (prefillInput.mode === 'AUTO') {
      if (typeof raw.transportation === 'string') setTransportation(raw.transportation);
      if (typeof raw.accommodation === 'string') setAccommodation(raw.accommodation);
      if (Array.isArray(raw.preferences)) {
        const incoming = raw.preferences.map(String).filter(Boolean);
        setPreferences(incoming);
        const extras = incoming.filter((p) => !PREFERENCE_OPTIONS.includes(p));
        if (extras.length > 0) {
          setCustomPreferences((prev) => Array.from(new Set([...prev, ...extras])));
        }
      }
      if (typeof raw.free_text_input === 'string') setFreeText(raw.free_text_input);
      setBudget(typeof raw.budget === 'number' ? String(raw.budget) : '');
    } else {
      if (typeof raw.share_text === 'string') setShareText(raw.share_text);
      if (typeof raw.note_content === 'string') setNoteContent(raw.note_content);
      if (typeof raw.start_date === 'string') setStartDate(raw.start_date);
      if (typeof raw.requirement === 'string') setFreeText(raw.requirement);
      setBudget(typeof raw.budget === 'number' ? String(raw.budget) : '');
      setGuideExpanded(true);
    }
  }, [prefillInput]);

  const validCities = useMemo(
    () =>
      cities
        .map((c) => ({ city: c.city.trim(), days: Math.max(1, Math.min(31, Number(c.days) || 1)) }))
        .filter((c) => c.city.length > 0),
    [cities],
  );

  const hasGuide = Boolean(shareText.trim() || noteContent.trim());

  const totalDays = useMemo(
    () => validCities.reduce((sum, item) => sum + item.days, 0),
    [validCities],
  );
  const computedEndDate = useMemo(
    () => (startDate ? addDays(startDate, Math.max(0, Math.max(1, totalDays) - 1)) : ''),
    [startDate, totalDays],
  );

  const togglePreference = (pref: string) => {
    setPreferences((prev) =>
      prev.includes(pref) ? prev.filter((p) => p !== pref) : [...prev, pref],
    );
  };

  const handleAddCustomPreference = () => {
    const tokens = customPrefInput
      .split(/[,，、\s]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && t.length <= 20);
    if (tokens.length === 0) return;
    const newCustoms = tokens.filter((t) => !PREFERENCE_OPTIONS.includes(t));
    if (newCustoms.length > 0) {
      setCustomPreferences((prev) => Array.from(new Set([...prev, ...newCustoms])));
    }
    setPreferences((prev) => Array.from(new Set([...prev, ...tokens])));
    setCustomPrefInput('');
  };

  const handleRemoveCustomPreference = (pref: string) => {
    setCustomPreferences((prev) => prev.filter((p) => p !== pref));
    setPreferences((prev) => prev.filter((p) => p !== pref));
  };

  const addCityRow = () => {
    setCities((prev) => [...prev, { id: `c-${Date.now()}`, city: '', days: 1 }]);
  };

  const moveCityRow = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= cities.length) return;
    setCities((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleImportTextFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      if (!text.trim()) {
        setError('所选攻略文件为空，请检查文件内容');
        return;
      }
      setError(null);
      setNoteContent((prev) => (prev.trim() ? `${prev.trim()}\n\n${text.trim()}` : text.trim()));
      setGuideExpanded(true);
    } catch {
      setError('无法读取该攻略文件，请尝试 .txt 或 .md 文本文件');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const target: PlanningTarget | undefined = adjustTargetTrip
      ? { tripId: adjustTargetTrip.id, expectedVersion: adjustTargetTrip.version }
      : undefined;

    if (validCities.length === 0 && !hasGuide) {
      setError('请填写至少一个目的地城市，或导入参考攻略链接 / 正文');
      return;
    }

    const budgetVal = budget.trim() === '' ? null : Number(budget);
    if (budgetVal !== null && (!Number.isFinite(budgetVal) || budgetVal < 0)) {
      setError('预算金额须为非负数字，或留空表示未设上限');
      return;
    }

    if (hasGuide) {
      // 用户导入了攻略（可同时搭配自定目的地、天数、出行方式与偏好）
      const reqParts: string[] = [];
      if (validCities.length > 0) {
        reqParts.push(
          `目的地安排：${validCities.map((c) => `${c.city} ${c.days}天`).join(' → ')}`,
        );
      }
      const requestedTransport=submittedAdjustmentPreference(transportation,Boolean(adjustTargetTrip),transportChanged);
      const requestedAccommodation=submittedAdjustmentPreference(accommodation,Boolean(adjustTargetTrip),accommodationChanged);
      if (requestedTransport) {
        reqParts.push(`市内交通：${requestedTransport}`);
      }
      if (requestedAccommodation) {
        reqParts.push(`住宿偏好：${requestedAccommodation}`);
      }
      if (preferences.length > 0) {
        reqParts.push(`旅行兴趣：${preferences.join('、')}`);
      }
      if (freeText.trim()) {
        reqParts.push(`补充要求：${freeText.trim()}`);
      }

      const payload: TripstarNoteRequest = {
        share_text: shareText.trim() || null,
        note_content: noteContent.trim() || null,
        requirement: reqParts.join('；') || null,
        start_date: startDate || null,
        budget: budgetVal,
      };

      setSubmitting(true);
      try {
        await onSubmitNote(payload, target);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : '提交规划任务失败');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // 纯自主规划
    if (totalDays < 1 || totalDays > 31) {
      setError('行程总天数须在 1 至 31 天之间');
      return;
    }

    const resolvedStartDate = startDate || getLocalIsoDate();
    const resolvedEndDate = addDays(resolvedStartDate, Math.max(0, totalDays - 1));

    const payload: TripstarAutoRequest = {
      cities: validCities,
      start_date: resolvedStartDate,
      end_date: resolvedEndDate,
      travel_days: totalDays,
      transportation: submittedAdjustmentPreference(transportation,Boolean(adjustTargetTrip),transportChanged),
      accommodation: submittedAdjustmentPreference(accommodation,Boolean(adjustTargetTrip),accommodationChanged),
      preferences,
      free_text_input: freeText.trim() || null,
      language: 'zh',
      budget: budgetVal,
    };

    setSubmitting(true);
    try {
      await onSubmitAuto(payload, target);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '提交规划任务失败');
    } finally {
      setSubmitting(false);
    }
  };

  const clearGuide = () => {
    setShareText('');
    setNoteContent('');
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F5F5F7]">
      <div className="max-w-[1440px] mx-auto px-6 sm:px-10 lg:px-14 pt-28 pb-24 space-y-8">
        {/* 页头：统一规划工作台，无需人为割裂模式 */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="flex flex-wrap items-end justify-between gap-4"
        >
          <div>
            <h1 className="text-4xl font-semibold tracking-tight text-[#1D1D1F]">
              {adjustTargetTrip ? '定制行程调整需求' : '策划你的下一段旅程'}
            </h1>
          </div>
        </motion.div>

        {adjustTargetTrip && (
          <div className="bg-white border border-[#0071E3]/30 rounded-[24px] px-6 py-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="text-sm text-[#1D1D1F]">
              <span className="font-semibold text-[#0071E3]">正在调整：</span>
              <span className="font-semibold">{adjustTargetTrip.plan.title}</span>
              <span className="text-xs text-[#6E6E73] ml-2 tabular-nums">
                基于 v{adjustTargetTrip.version}
              </span>
            </div>
            <button
              type="button"
              onClick={onClearAdjustTarget}
              className="text-xs text-[#6E6E73] hover:text-[#1D1D1F] flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              转为新建行程
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* 左栏：目的地路线链 + 可选参考攻略导入 */}
            <div className="lg:col-span-7 space-y-6">
              {/* 卡片 1：目的地与日期 */}
              <div className="bg-white border border-black/[0.07] rounded-[28px] p-7 space-y-6 shadow-xs">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-semibold text-[#1D1D1F]">目的地路线链</h2>
                      {hasGuide && (
                        <span className="text-[11px] font-medium text-[#6E6E73] bg-[#F5F5F7] px-2.5 py-0.5 rounded-full">
                          已导入攻略 · 此处选填
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={addCityRow}
                    className="px-3.5 py-1.5 rounded-full bg-[#F5F5F7] dark:bg-[#222836] hover:bg-black/8 dark:hover:bg-[#2B3242] dark:border dark:border-white/10 text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    加一座城
                  </button>
                </div>

                <div className="space-y-2.5">
                  {cities.map((row, idx) => (
                    <div
                      key={row.id}
                      className="flex items-center gap-2.5 bg-[#F5F5F7]/80 dark:bg-[#1E2432] rounded-2xl p-2.5 border border-black/[0.05] dark:border-white/[0.08]"
                    >
                      <span className="w-7 h-7 rounded-full bg-white dark:bg-[#2B3242] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] flex items-center justify-center tabular-nums shrink-0 shadow-2xs">
                        {idx + 1}
                      </span>
                      <input
                        type="text"
                        value={row.city}
                        onChange={(e) =>
                          setCities((prev) =>
                            prev.map((c) => (c.id === row.id ? { ...c, city: e.target.value } : c)),
                          )
                        }
                        placeholder={
                          hasGuide
                            ? '目的地城市（选填）'
                            : '目的地城市'
                        }
                        className="flex-1 h-10 bg-white dark:bg-[#11151E] border border-black/8 dark:border-white/12 rounded-xl px-3.5 py-2 text-sm text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] dark:placeholder:text-[#71717A] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF] transition-colors"
                      />
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={row.days}
                          onChange={(e) =>
                            setCities((prev) =>
                              prev.map((c) =>
                                c.id === row.id
                                  ? { ...c, days: Math.max(1, Math.min(31, Number(e.target.value) || 1)) }
                                  : c,
                              ),
                            )
                          }
                          className="w-16 h-10 bg-white dark:bg-[#11151E] border border-black/8 dark:border-white/12 rounded-xl px-2.5 py-2 text-sm text-center text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF] transition-colors"
                        />
                        <span className="text-xs text-[#6E6E73] dark:text-[#A1A1AA]">天</span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveCityRow(idx, -1)}
                          className="p-1.5 rounded-xl hover:bg-black/6 disabled:opacity-25 text-[#6E6E73] cursor-pointer"
                          aria-label="上移城市"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === cities.length - 1}
                          onClick={() => moveCityRow(idx, 1)}
                          className="p-1.5 rounded-xl hover:bg-black/6 disabled:opacity-25 text-[#6E6E73] cursor-pointer"
                          aria-label="下移城市"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (cities.length > 1) {
                              setCities((prev) => prev.filter((c) => c.id !== row.id));
                            } else {
                              setCities([{ id: row.id, city: '', days: 2 }]);
                            }
                          }}
                          className="p-1.5 rounded-xl hover:bg-red-50 text-[#86868B] hover:text-red-600 cursor-pointer"
                          aria-label={cities.length > 1 ? '删除城市' : '清空城市'}
                          title={cities.length > 1 ? '删除城市' : '清空城市'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {validCities.length > 0 && (
                  <div className="flex items-center justify-between text-[11px] text-[#6E6E73] px-1 tabular-nums">
                    <span>
                      已填 {validCities.length} 座城市 · 共 {totalDays} 天
                    </span>
                    {startDate && computedEndDate && (
                      <span>
                        {startDate} 至 {computedEndDate}
                      </span>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-black/6">
                  <div className="block text-xs font-medium text-[#6E6E73]">
                    <span>出发日期（选填）</span>
                    <AppleDatePicker
                      value={startDate}
                      onChange={setStartDate}
                      rangeStart={startDate || undefined}
                      rangeEnd={computedEndDate || undefined}
                      placeholder="选择出发日期"
                      ariaLabel="出发日期"
                    />
                  </div>
                  <label className="block text-xs font-medium text-[#6E6E73]">
                    总预算上限（人民币，选填）
                    <input
                      type="number"
                      min={0}
                      step={100}
                      value={budget}
                      onChange={(e) => setBudget(e.target.value)}
                      placeholder="不限"
                      className="mt-1.5 w-full h-11 rounded-2xl border border-black/12 dark:border-white/12 bg-white dark:bg-[#11151E] px-4 py-2.5 text-sm text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] dark:placeholder:text-[#71717A] tabular-nums focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF] transition-colors"
                    />
                  </label>
                </div>
              </div>

              {/* 卡片 2：导入参考攻略（选填，随时与自定规划融合） */}
              <div
                className={`bg-white border rounded-[28px] p-7 space-y-4 shadow-xs transition-colors ${
                  hasGuide ? 'border-[#0071E3]/35' : 'border-black/[0.07]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
                        hasGuide
                          ? 'bg-[#0071E3] text-white'
                          : 'bg-[#F5F5F7] dark:bg-[#222836] text-[#1D1D1F] dark:text-[#F5F5F7]'
                      }`}
                    >
                      <BookOpen className="w-4 h-4" />
                    </div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-semibold text-[#1D1D1F]">导入参考攻略</h2>
                      <span className="text-xs font-medium text-[#6E6E73]">选填</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".txt,.md,text/plain,text/markdown"
                      className="hidden"
                      onChange={(e) => {
                        void handleImportTextFile(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-full bg-[#F5F5F7] dark:bg-[#222836] hover:bg-black/8 dark:hover:bg-[#2B3242] dark:border dark:border-white/10 text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      导入文本
                    </button>
                    {hasGuide && (
                      <button
                        type="button"
                        onClick={clearGuide}
                        className="px-2.5 py-1.5 rounded-full text-xs text-[#6E6E73] hover:text-red-600 hover:bg-red-50 cursor-pointer transition-colors"
                      >
                        清空
                      </button>
                    )}
                  </div>
                </div>

                {/* 分享链接单行输入（始终可见，一贴即用） */}
                <div className="relative">
                  <Link2 className="w-4 h-4 text-[#86868B] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={shareText}
                    onChange={(e) => setShareText(e.target.value)}
                    placeholder="小红书链接或分享文案"
                    className="w-full h-11 rounded-2xl border border-black/12 dark:border-white/12 bg-[#F5F5F7]/50 dark:bg-[#11151E] focus:bg-white dark:focus:bg-[#151A25] pl-10 pr-4 py-2.5 text-sm text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] dark:placeholder:text-[#71717A] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF] transition-colors"
                  />
                </div>

                {/* 攻略正文：可展开或已有内容时自动展示 */}
                {guideExpanded || noteContent.trim() ? (
                  <label className="block text-xs font-medium text-[#6E6E73]">
                    攻略正文 / 心愿清单
                    <textarea
                      rows={5}
                      value={noteContent}
                      onChange={(e) => setNoteContent(e.target.value)}
                      placeholder="攻略正文或心愿清单"
                      className="mt-1.5 w-full rounded-2xl border border-black/12 dark:border-white/12 bg-white dark:bg-[#11151E] px-4 py-3 text-sm text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] dark:placeholder:text-[#71717A] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF] leading-relaxed"
                    />
                  </label>
                ) : (
                  <button
                    type="button"
                    onClick={() => setGuideExpanded(true)}
                    className="w-full rounded-2xl border border-dashed border-black/15 dark:border-white/15 hover:border-[#0071E3]/45 dark:hover:border-[#0A84FF]/60 hover:bg-[#F5F5F7]/60 dark:hover:bg-white/[0.04] px-4 py-3 text-xs text-[#6E6E73] dark:text-[#A1A1AA] hover:text-[#1D1D1F] dark:hover:text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    添加攻略正文 / 心愿清单
                  </button>
                )}
              </div>
            </div>

            {/* 右栏：出行方式、风格与补充说明（统一作用于自主规划与融合攻略） */}
            <div className="lg:col-span-5 bg-white border border-black/[0.07] rounded-[28px] p-7 space-y-6 shadow-xs">
              <h2 className="text-lg font-semibold text-[#1D1D1F]">出行方式与风格</h2>
              {adjustTargetTrip?.plan.summary&&<details className="text-xs text-[#6E6E73]"><summary className="cursor-pointer">原行程摘要</summary><p className="mt-2 whitespace-pre-wrap">{adjustTargetTrip.plan.summary}</p></details>}

              <div className="space-y-2.5">
                <div className="text-xs font-medium text-[#6E6E73]">市内交通偏好</div>
                {adjustTargetTrip&&<button type="button" onClick={()=>{setTransportation(preferenceValueForForm(adjustTargetTrip.plan,'transportation'));setTransportChanged(false);}} className="text-xs text-[#0071E3]">{!transportChanged?'✓ ':''}{KEEP_DAILY_LABEL}{transportation!==KEEP_DAILY_PREFERENCES&&!transportChanged?`（${transportation}）`:''}</button>}
                <div className="grid grid-cols-2 gap-2.5">
                  {TRANSPORT_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {setTransportation(previous=>!adjustTargetTrip&&previous===opt?'':opt);setTransportChanged(true);}}
                      className={`px-3.5 py-2.5 rounded-2xl text-xs font-medium border transition-all cursor-pointer ${
                        transportation === opt
                          ? 'border-[#0071E3] dark:border-[#0A84FF] bg-[#0071E3]/[0.08] dark:bg-[#0A84FF]/15 text-[#0071E3] dark:text-[#60A5FA]'
                          : 'border-black/8 dark:border-white/[0.09] bg-[#F5F5F7]/70 dark:bg-[#1E2432] text-[#1D1D1F] dark:text-[#E4E4E7] hover:bg-[#F5F5F7] dark:hover:bg-[#262E40] dark:hover:border-white/16'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-medium text-[#6E6E73]">住宿偏好</div>
                {adjustTargetTrip&&<button type="button" onClick={()=>{setAccommodation(preferenceValueForForm(adjustTargetTrip.plan,'accommodation'));setAccommodationChanged(false);}} className="text-xs text-[#0071E3]">{!accommodationChanged?'✓ ':''}{KEEP_DAILY_LABEL}{accommodation!==KEEP_DAILY_PREFERENCES&&!accommodationChanged?`（${accommodation}）`:''}</button>}
                <div className="grid grid-cols-2 gap-2.5">
                  {ACCOMMODATION_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {setAccommodation(previous=>!adjustTargetTrip&&previous===opt?'':opt);setAccommodationChanged(true);}}
                      className={`px-3.5 py-2.5 rounded-2xl text-xs font-medium border transition-all cursor-pointer ${
                        accommodation === opt
                          ? 'border-[#0071E3] dark:border-[#0A84FF] bg-[#0071E3]/[0.08] dark:bg-[#0A84FF]/15 text-[#0071E3] dark:text-[#60A5FA]'
                          : 'border-black/8 dark:border-white/[0.09] bg-[#F5F5F7]/70 dark:bg-[#1E2432] text-[#1D1D1F] dark:text-[#E4E4E7] hover:bg-[#F5F5F7] dark:hover:bg-[#262E40] dark:hover:border-white/16'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-medium text-[#6E6E73]">旅行兴趣（多选）</div>
                  {preferences.length > 0 && (
                    <span className="text-[11px] text-[#86868B] tabular-nums">
                      已选 {preferences.length} 项
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {PREFERENCE_OPTIONS.map((pref) => {
                    const active = preferences.includes(pref);
                    return (
                      <button
                        key={pref}
                        type="button"
                        onClick={() => togglePreference(pref)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                          active
                            ? 'border-[#1D1D1F] dark:border-[#0A84FF] bg-[#1D1D1F] dark:bg-[#0A84FF] text-white'
                            : 'border-black/10 dark:border-white/10 bg-white dark:bg-[#1E2432] text-[#6E6E73] dark:text-[#A1A1AA] hover:text-[#1D1D1F] dark:hover:text-white dark:hover:border-white/20'
                        }`}
                      >
                        {pref}
                      </button>
                    );
                  })}

                  {customPreferences.map((pref) => {
                    const active = preferences.includes(pref);
                    return (
                      <span
                        key={pref}
                        className={`inline-flex items-center gap-1 pl-3.5 pr-2 py-1.5 rounded-full text-xs font-medium border transition-all ${
                          active
                            ? 'border-[#0071E3] bg-[#0071E3] text-white'
                            : 'border-black/10 bg-white text-[#6E6E73]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => togglePreference(pref)}
                          className="cursor-pointer"
                        >
                          {pref}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomPreference(pref)}
                          className={`p-0.5 rounded-full transition-colors cursor-pointer ${
                            active
                              ? 'hover:bg-white/20 text-white/85 hover:text-white'
                              : 'hover:bg-black/8 text-[#86868B] hover:text-[#1D1D1F]'
                          }`}
                          aria-label={`移除自定义兴趣 ${pref}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  })}

                  {!showCustomPrefInput && (
                    <button
                      type="button"
                      onClick={() => setShowCustomPrefInput(true)}
                      className="px-3 py-1.5 rounded-full text-xs font-medium border border-dashed border-black/20 dark:border-white/18 hover:border-[#0071E3] dark:hover:border-[#0A84FF] text-[#6E6E73] dark:text-[#A1A1AA] hover:text-[#0071E3] dark:hover:text-[#60A5FA] bg-white dark:bg-[#1E2432] inline-flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      自定义
                    </button>
                  )}
                </div>

                {showCustomPrefInput && (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={customPrefInput}
                      onChange={(e) => setCustomPrefInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomPreference();
                        } else if (e.key === 'Escape') {
                          setShowCustomPrefInput(false);
                          setCustomPrefInput('');
                        }
                      }}
                      placeholder="兴趣标签"
                      autoFocus
                      className="flex-1 h-9 rounded-full border border-black/12 dark:border-white/12 bg-[#F5F5F7]/60 dark:bg-[#11151E] focus:bg-white dark:focus:bg-[#151A25] px-3.5 py-1.5 text-xs text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] dark:placeholder:text-[#71717A] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF]"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomPreference}
                      disabled={!customPrefInput.trim()}
                      className="px-3.5 h-9 rounded-full bg-[#1D1D1F] dark:bg-[#0A84FF] hover:bg-[#0071E3] dark:hover:bg-[#3B9BFF] disabled:opacity-40 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      添加
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowCustomPrefInput(false);
                        setCustomPrefInput('');
                      }}
                      className="p-1.5 rounded-full text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/5 cursor-pointer"
                      aria-label="收起自定义兴趣输入"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-black/6">
                <label className="block text-xs font-medium text-[#6E6E73]">
                  {adjustTargetTrip ? '调整说明' : '补充要求（选填）'}
                  <textarea
                    rows={4}
                    value={freeText}
                    onChange={(e) => setFreeText(e.target.value)}
                    placeholder={
                      adjustTargetTrip
                        ? '调整要求'
                        : '出发时间、旅行节奏等'
                    }
                    className="mt-1.5 w-full rounded-2xl border border-black/12 dark:border-white/12 bg-white dark:bg-[#11151E] px-4 py-3 text-sm text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] dark:placeholder:text-[#71717A] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF] resize-none leading-relaxed transition-colors"
                  />
                </label>
              </div>
            </div>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-2xl px-5 py-3.5 text-xs text-red-700">
              {error}
            </div>
          )}

          {/* 底部悬浮感提交条 */}
          <div className="bg-white border border-black/[0.08] rounded-full px-6 py-3.5 flex flex-wrap items-center justify-end gap-4 shadow-sm">
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 rounded-full bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-50 text-white text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              {submitting ? '正在提交…' : adjustTargetTrip ? '发起 AI 调整' : '开始多 Agent 规划'}
            </button>
          </div>
        </form>

        {/* 最近规划任务记录 */}
        {recentTasks.length > 0 && (
          <div className="bg-white border border-black/[0.07] rounded-[28px] p-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-[#1D1D1F]">规划任务</h2>
              <select aria-label="筛选规划任务" value={taskFilter}
                onChange={event => setTaskFilter(event.target.value as typeof taskFilter)}
                className="rounded-xl border border-black/10 dark:border-white/12 bg-[#F5F5F7] dark:bg-[#10141C] px-3 py-2 text-xs text-[#1D1D1F] dark:text-[#F5F5F7] cursor-pointer">
                <option value="all">最近任务</option>
                <option value="SUCCEEDED">执行成功</option>
                <option value="FAILED">执行失败</option>
              </select>
            </div>
            <div className="divide-y divide-black/[0.06]">
              {visibleTasks.length === 0 && <p className="py-5 text-sm text-[#6E6E73] dark:text-[#A1A1AA]">暂无对应任务</p>}
              {visibleTasks.map((t) => {
                const stageMeta = getStageMeta(t.stage);
                const statusMap: Record<Task['status'], { text: string; cls: string }> = {
                  QUEUED: { text: '排队中', cls: 'text-[#6E6E73]' },
                  RUNNING: { text: '协作中', cls: 'text-[#0071E3]' },
                  SUCCEEDED: { text: '已完成', cls: 'text-emerald-700' },
                  FAILED: { text: '执行失败', cls: 'text-red-600' },
                  CANCELLED: { text: '已取消', cls: 'text-[#86868B]' },
                  INTERRUPTED: { text: '服务中断', cls: 'text-amber-700' },
                };
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onOpenTask(t.id)}
                    className="w-full py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[#F5F5F7] -mx-3 px-3 rounded-2xl transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#1D1D1F] truncate">
                        {t.result?.title ||
                          (t.request
                            ? `${t.request.cities?.map((c) => c.city).join(' → ') || t.request.city}（${t.request.mode === 'NOTES' ? '含攻略协同' : '自主规划'}）`
                            : t.target
                              ? '基于已有行程的 AI 调整任务'
                              : '攻略解析任务（参数识别中）')}
                      </div>
                      <div className="text-xs text-[#6E6E73] mt-0.5 flex items-center gap-2 tabular-nums">
                        <span>{stageMeta.label}</span>
                        <span>·</span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatRelativeTime(t.updatedAt)}
                        </span>
                      </div>
                    </div>
                    <span className={`text-xs font-semibold shrink-0 ${statusMap[t.status].cls}`}>
                      {statusMap[t.status].text}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
