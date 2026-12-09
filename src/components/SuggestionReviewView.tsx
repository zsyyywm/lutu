import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  GitCompare,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ApiError,
  diffPlans,
  normalizePlan,
  type NormalizedPlan,
  type Suggestion,
  type Trip,
} from '../sdk/index.js';
import type { TravelApiClient } from '../services/travelService.js';
import { formatBudgetLimit, formatCurrency, formatStayMinutes } from '../utils/format.js';

interface SuggestionReviewViewProps {
  tripId: string;
  suggestionId: string;
  api: TravelApiClient;
  onBackToTrip: (tripId: string) => void;
  onApplied: (updatedTrip: Trip) => void;
  onCancelled: (tripId: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function SuggestionReviewView({
  tripId,
  suggestionId,
  api,
  onBackToTrip,
  onApplied,
  onCancelled,
  onNotify,
}: SuggestionReviewViewProps) {
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<'apply' | 'cancel' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [mobileSide, setMobileSide] = useState<'before' | 'proposed'>('proposed');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getSuggestion(tripId, suggestionId)
      .then((res) => {
        if (active) {
          setSuggestion(res);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : '加载调整建议失败');
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [tripId, suggestionId, api]);

  const beforePlan = useMemo<NormalizedPlan | null>(
    () => (suggestion ? normalizePlan(suggestion.before) : null),
    [suggestion],
  );
  const proposedPlan = useMemo<NormalizedPlan | null>(
    () => (suggestion ? normalizePlan(suggestion.proposed) : null),
    [suggestion],
  );

  const planDiff = useMemo(() => {
    if (!beforePlan || !proposedPlan) return null;
    try {
      return diffPlans(beforePlan, proposedPlan);
    } catch {
      return null;
    }
  }, [beforePlan, proposedPlan]);

  const visitStatusMap = useMemo(() => {
    const map = new Map<string, 'ADDED' | 'REMOVED' | 'CHANGED'>();
    planDiff?.visits.forEach((v) => map.set(v.id, v.kind));
    return map;
  }, [planDiff]);

  const handleApply = async () => {
    if (!suggestion) return;
    setSubmitting('apply');
    setActionError(null);
    try {
      const updatedTrip = await api.applySuggestion(tripId, suggestion.id);
      onNotify(`已应用 AI 调整建议，正式行程更新至 v${updatedTrip.version}`, 'success');
      onApplied(updatedTrip);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 409) {
        setActionError(`版本冲突（409）：${err.message}`);
      } else {
        setActionError(err instanceof Error ? err.message : '应用建议失败');
      }
    } finally {
      setSubmitting(null);
    }
  };

  const handleCancel = async () => {
    if (!suggestion) return;
    setSubmitting('cancel');
    setActionError(null);
    try {
      await api.cancelSuggestion(tripId, suggestion.id);
      onNotify('已取消本次调整建议，保留原正式行程不变', 'info');
      onCancelled(tripId);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '取消建议失败');
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F5F5F7]">
      <div className="max-w-[1440px] mx-auto px-6 sm:px-10 lg:px-14 pt-28 pb-16 space-y-6">
        {/* 顶栏 */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => onBackToTrip(tripId)}
              className="w-10 h-10 rounded-full bg-white border border-black/8 shadow-xs text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              aria-label="返回原行程"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-3xl font-semibold tracking-tight text-[#1D1D1F]">
                  AI 调整建议对比
                </h1>
                {suggestion && (
                  <span className="text-xs text-[#6E6E73] tabular-nums">
                    · 基于版本 v{suggestion.baseVersion} ·{' '}
                    {suggestion.status === 'PENDING'
                      ? '待确认'
                      : suggestion.status === 'APPLIED'
                        ? '已应用'
                        : '已取消'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {suggestion?.status === 'PENDING' && (
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={submitting !== null}
                onClick={handleCancel}
                className="px-5 py-2.5 rounded-full border border-black/10 bg-white hover:bg-black/[0.03] disabled:opacity-50 text-sm font-medium text-[#1D1D1F] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
                {submitting === 'cancel' ? '处理中…' : '保留原行程'}
              </button>
              <button
                type="button"
                disabled={submitting !== null}
                onClick={handleApply}
                className="px-6 py-2.5 rounded-full bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-50 text-white text-sm font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow-sm transition-colors"
              >
                <Check className="w-4 h-4" />
                {submitting === 'apply' ? '应用中…' : '应用调整'}
              </button>
            </div>
          )}
        </div>

        {loading && (
          <div className="bg-white border border-black/6 rounded-[28px] p-12 text-center text-sm text-[#6E6E73] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_12px_32px_rgba(0,0,0,0.04)]">
            正在加载调整前后对比数据…
          </div>
        )}

        {error && (
          <div className="bg-white border border-red-200 rounded-[28px] p-6 text-sm text-red-700">
            {error}
          </div>
        )}

        {actionError && (
          <div className="bg-red-50 border border-red-200 rounded-2xl px-5 py-4 text-xs text-red-800 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{actionError}</span>
          </div>
        )}

        {suggestion && beforePlan && proposedPlan && !loading && (
          <>
            {/* 变更说明摘要卡 */}
            <div className="bg-white border border-black/6 rounded-[28px] p-7 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_12px_32px_rgba(0,0,0,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-base font-semibold text-[#1D1D1F]">
                  <Sparkles className="w-4 h-4 text-[#0071E3]" />
                  <span>{suggestion.summary}</span>
                </div>
                {planDiff && (
                  <div className="text-xs text-[#6E6E73] tabular-nums flex items-center gap-2">
                    <GitCompare className="w-3.5 h-3.5" />
                    <span>
                      景点变更 {planDiff.visits.length} 处 · 预算估算{' '}
                      {formatCurrency(beforePlan.estimatedCost)} →{' '}
                      {formatCurrency(proposedPlan.estimatedCost)}
                    </span>
                  </div>
                )}
              </div>

              {suggestion.changes.length > 0 && (
                <ul className="space-y-2.5 border-t border-black/6 pt-4">
                  {suggestion.changes.map((chg, idx) => (
                    <li
                      key={idx}
                      className="text-sm text-[#1D1D1F] leading-relaxed flex items-start gap-2.5"
                    >
                      <span className="text-[#0071E3] font-semibold tabular-nums shrink-0">
                        {idx + 1}.
                      </span>
                      <span>{chg}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* 手机端分段切换（电脑端直接并排显示） */}
            <div className="flex lg:hidden items-center bg-black/[0.06] p-1 rounded-full w-fit">
              <button
                type="button"
                onClick={() => setMobileSide('before')}
                className={`px-4 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                  mobileSide === 'before' ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
                }`}
              >
                调整前（原行程）
              </button>
              <button
                type="button"
                onClick={() => setMobileSide('proposed')}
                className={`px-4 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                  mobileSide === 'proposed' ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
                }`}
              >
                调整后（建议方案）
              </button>
            </div>

            {/* 宽屏左右并排对比 */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <div className={mobileSide === 'before' ? 'block' : 'hidden lg:block'}>
                <PlanCompareColumn
                  heading={`调整前 · v${suggestion.baseVersion} 快照`}
                  tone="before"
                  plan={beforePlan}
                  visitStatusMap={visitStatusMap}
                />
              </div>
              <div className={mobileSide === 'proposed' ? 'block' : 'hidden lg:block'}>
                <PlanCompareColumn
                  heading="调整后 · AI 建议方案"
                  tone="proposed"
                  plan={proposedPlan}
                  visitStatusMap={visitStatusMap}
                />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function PlanCompareColumn({
  heading,
  tone,
  plan,
  visitStatusMap,
}: {
  heading: string;
  tone: 'before' | 'proposed';
  plan: NormalizedPlan;
  visitStatusMap: Map<string, 'ADDED' | 'REMOVED' | 'CHANGED'>;
}) {
  return (
    <div className="bg-white border border-black/8 rounded-2xl overflow-hidden">
      <div
        className={`px-5 py-4 border-b border-black/8 flex items-center justify-between ${
          tone === 'proposed' ? 'bg-[#0071E3]/[0.04]' : 'bg-[#F5F5F7]'
        }`}
      >
        <div>
          <div className="text-sm font-semibold text-[#1D1D1F]">{heading}</div>
          <div className="text-xs text-[#6E6E73] mt-0.5 tabular-nums">
            {plan.cities.join(' → ')} · {plan.startDate} 至 {plan.endDate}
          </div>
        </div>
        <div className="text-right text-xs tabular-nums">
          <div className="font-semibold text-[#1D1D1F]">
            估算 {formatCurrency(plan.estimatedCost)}
          </div>
          <div className="text-[#6E6E73]">
            上限：{formatBudgetLimit(plan.budget, plan.budgetSpecified)}
          </div>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {plan.days.map((day, idx) => (
          <div key={day.date} className="space-y-2.5">
            <div className="flex items-baseline justify-between border-b border-black/6 pb-1.5">
              <div className="text-xs font-semibold text-[#1D1D1F] tabular-nums">
                第 {idx + 1} 天 · {day.date} · {day.city ?? plan.city}
              </div>
              <div className="text-[11px] text-[#6E6E73] truncate max-w-[50%]">
                {day.title}
              </div>
            </div>

            {day.stops.length === 0 ? (
              <div className="text-xs text-[#86868B] py-2">当日无景点安排</div>
            ) : (
              <div className="space-y-2">
                {day.stops.map((stop, sIdx) => {
                  const status = visitStatusMap.get(stop.id);
                  const highlight =
                    tone === 'before' && status === 'REMOVED'
                      ? 'border-red-200 bg-red-50/60'
                      : tone === 'proposed' && status === 'ADDED'
                        ? 'border-emerald-200 bg-emerald-50/60'
                        : status === 'CHANGED'
                          ? 'border-amber-200 bg-amber-50/50'
                          : 'border-black/6 bg-[#F5F5F7]/60';
                  const badgeText =
                    tone === 'before' && status === 'REMOVED'
                      ? '将移除'
                      : tone === 'proposed' && status === 'ADDED'
                        ? '新增'
                        : status === 'CHANGED'
                          ? '时刻/顺序变更'
                          : null;

                  return (
                    <div key={stop.id} className={`rounded-xl border px-3.5 py-2.5 text-xs ${highlight}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#1D1D1F] tabular-nums">
                          {sIdx + 1}. {stop.name}
                        </span>
                        {badgeText && (
                          <span
                            className={`text-[11px] font-medium shrink-0 ${
                              badgeText === '新增'
                                ? 'text-emerald-700'
                                : badgeText === '将移除'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {badgeText}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#6E6E73] mt-0.5 tabular-nums">
                        {stop.arrivalTime ?? '未设时刻'} · 停留 {formatStayMinutes(stop.stayMinutes)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
