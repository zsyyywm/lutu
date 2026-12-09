import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Circle,
  Loader2,
  RefreshCw,
  RotateCcw,
  StopCircle,
  XCircle,
} from 'lucide-react';
import type { Plan, Task, TaskEvent, TaskTripState } from '../sdk/index.js';
import type { TravelApiClient } from '../services/travelService.js';
import { getStageMeta } from '../utils/format.js';

interface TaskProgressViewProps {
  taskId: string;
  api: TravelApiClient;
  onBackToPlanning: () => void;
  onPreviewGeneratedPlan: (taskId: string, plan: Plan) => void;
  onOpenSavedTrip: (tripId: string) => void;
  onTaskSettled: () => void;
  onOpenSuggestion: (tripId: string, suggestionId: string) => void;
  onResubmitWithInput: (mode: 'AUTO' | 'NOTES', rawInput: unknown) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const AUTO_STAGES = ['SEARCH', 'DETAIL', 'GEO', 'WEATHER', 'HOSPITALITY', 'MERGE', 'PLANNING', 'REVIEW', 'ROUTES'];
const NOTE_STAGES = ['NOTE_READING', 'NOTE_UNDERSTANDING', 'GEO', 'WEATHER', 'HOSPITALITY', 'MERGE', 'PLANNING', 'REVIEW', 'ROUTES'];

export function TaskProgressView({
  taskId,
  api,
  onBackToPlanning,
  onPreviewGeneratedPlan,
  onOpenSavedTrip,
  onTaskSettled,
  onOpenSuggestion,
  onResubmitWithInput,
  onNotify,
}: TaskProgressViewProps) {
  const [task, setTask] = useState<Task | null>(null);
  const [events, setEvents] = useState<TaskEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [resubmitting, setResubmitting] = useState(false);
  const [savedState, setSavedState] = useState<TaskTripState | null>(null);
  const [savedStateError, setSavedStateError] = useState<string | null>(null);

  const seenEventIdsRef = useRef<Set<number>>(new Set());

  const fetchLatestTask = useCallback(async () => {
    try {
      const latest = await api.getTask(taskId);
      setTask(latest);
      setError(null);
      return latest;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '获取任务状态失败');
      return null;
    } finally {
      setLoading(false);
    }
  }, [api, taskId]);

  useEffect(() => {
    if (task && !['QUEUED', 'RUNNING'].includes(task.status)) onTaskSettled();
  }, [task?.id, task?.status, onTaskSettled]);

  useEffect(() => {
    let active = true;
    setSavedState(null);
    setSavedStateError(null);
    if (task?.status === 'SUCCEEDED' && !task.suggestionId && !task.target) {
      void api.getSavedTaskTrip(task.id).then((state) => {
        if (active) setSavedState(state);
      }).catch((err: unknown) => {
        if (active) setSavedStateError(err instanceof Error ? err.message : '读取正式行程保存状态失败');
      });
    }
    return () => { active = false; };
  }, [task, api]);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;
    seenEventIdsRef.current.clear();
    setTask(null);
    setEvents([]);
    setLoading(true);
    setError(null);
    setDisconnected(false);

    void fetchLatestTask().then((initial) => {
      if (!active || !initial) return;
      unsubscribe = api.subscribeTask(
          taskId,
          (ev) => {
            if (!active) return;
            setDisconnected(false);
            if (seenEventIdsRef.current.has(ev.id)) return;
            seenEventIdsRef.current.add(ev.id);
            setEvents((prev) => [...prev, ev]);
            setTask((prev) =>
              prev && ['QUEUED', 'RUNNING'].includes(prev.status)
                ? {
                    ...prev,
                    stage: ev.stage || prev.stage,
                    status: prev.status === 'QUEUED' && ev.stage !== 'QUEUED' ? 'RUNNING' : prev.status,
                    updatedAt: ev.createdAt,
                  }
                : prev,
            );
            if (ev.type === 'request_resolved' || ev.type === 'result' || ev.type === 'error') {
              void fetchLatestTask();
            }
          },
          () => {
            if (!active) return;
            void fetchLatestTask();
          },
          () => {
            if (!active) return;
            setDisconnected(true);
          },
          0,
        );
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [taskId, api, fetchLatestTask]);

  const detectedMode: 'AUTO' | 'NOTES' = useMemo(() => {
    if (task?.request?.mode) return task.request.mode;
    if (events.some((e) => e.stage === 'NOTE_READING' || e.stage === 'NOTE_UNDERSTANDING')) {
      return 'NOTES';
    }
    return task?.request === null ? 'NOTES' : 'AUTO';
  }, [task, events]);

  const stagePipeline = useMemo(() => {
    const base = detectedMode === 'NOTES' ? [...NOTE_STAGES] : [...AUTO_STAGES];
    if (task?.target || task?.suggestionId || events.some((e) => e.stage === 'SUGGESTION')) {
      base.push('SUGGESTION');
    }
    if (events.some((e) => e.stage === 'PLANNING_REPAIR')) {
      const idx = base.indexOf('REVIEW');
      if (idx >= 0) base.splice(idx + 1, 0, 'PLANNING_REPAIR', 'REVIEW_RETRY');
    }
    return base;
  }, [detectedMode, task, events]);

  const seenStages = useMemo(() => new Set(events.map((e) => e.stage.toUpperCase())), [events]);
  const currentStageIndex = useMemo(() => {
    if (!task) return -1;
    return stagePipeline.indexOf(task.stage.toUpperCase());
  }, [task, stagePipeline]);

  const handleCancel = async () => {
    if (!task) return;
    setCancelling(true);
    try {
      const updated = await api.cancelTask(task.id);
      setTask(updated);
      onNotify('任务已取消', 'info');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : '取消任务失败', 'error');
    } finally {
      setCancelling(false);
    }
  };

  const handleResubmit = async () => {
    if (!task) return;
    setResubmitting(true);
    try {
      const rawInput = await api.getTaskInput(task.id);
      onResubmitWithInput(detectedMode, rawInput);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : '读取原始输入失败，请手动重新填写', 'error');
      onBackToPlanning();
    } finally {
      setResubmitting(false);
    }
  };

  const isRunning = task?.status === 'QUEUED' || task?.status === 'RUNNING';
  const currentMeta = getStageMeta(task?.stage ?? 'QUEUED');

  return (
    <div className="h-full overflow-y-auto bg-[#F5F5F7]">
      <div className="max-w-[1440px] mx-auto px-6 sm:px-10 lg:px-14 pt-28 pb-16 space-y-8">
        {/* 顶栏 */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={onBackToPlanning}
              className="w-9 h-9 rounded-full bg-white border border-black/10 hover:bg-black/5 flex items-center justify-center text-[#1D1D1F] cursor-pointer"
              aria-label="返回规划"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-3xl font-semibold tracking-tight text-[#1D1D1F]">
                多 Agent 协作实况
              </h1>
              <p className="text-xs text-[#6E6E73] mt-1 tabular-nums">
                {detectedMode === 'NOTES' ? '按攻略规划模式' : '自主多城规划模式'}
                {task?.target ? ` · 调整目标版本 v${task.target.expectedVersion}` : ''}
                {task?.request
                  ? ` · ${task.request.cities?.map((c) => c.city).join(' → ') || task.request.city}（${task.request.startDate} 至 ${task.request.endDate}）`
                  : detectedMode === 'NOTES' && isRunning
                    ? ' · 正在由图文理解阶段识别目的地与天数'
                    : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {isRunning && (
              <button
                type="button"
                disabled={cancelling}
                onClick={handleCancel}
                className="px-4 py-2 rounded-full border border-black/12 bg-white hover:bg-red-50 hover:text-red-600 hover:border-red-200 text-xs font-medium text-[#1D1D1F] flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <StopCircle className="w-4 h-4" />
                {cancelling ? '取消中…' : '取消任务'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void fetchLatestTask()}
              className="px-4 py-2 rounded-full border border-black/12 bg-white hover:bg-black/[0.03] text-xs font-medium text-[#1D1D1F] flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              刷新状态
            </button>
          </div>
        </div>

        {loading && (
          <div className="bg-white border border-black/8 rounded-[28px] p-12 text-center text-sm text-[#6E6E73]">
            正在连接多 Agent 状态流…
          </div>
        )}

        {error && (
          <div className="bg-white border border-red-200 rounded-[28px] p-6 text-sm text-red-700">
            {error}
          </div>
        )}

        {disconnected && isRunning && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-3 text-xs text-amber-800">
            事件流暂时断开，浏览器正在自动重连并续读。
          </div>
        )}

        {task && !loading && (
          <>
            {/* 主状态舞台卡 */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-white border border-black/[0.08] rounded-[28px] p-7 flex flex-wrap items-center justify-between gap-6 shadow-xs"
            >
              <div className="flex items-start gap-4 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-[#F5F5F7] flex items-center justify-center shrink-0">
                  {isRunning && <Loader2 className="w-6 h-6 text-[#0071E3] animate-spin" />}
                  {task.status === 'SUCCEEDED' && <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />}
                  {task.status === 'FAILED' && <XCircle className="w-6 h-6 text-red-600 dark:text-red-400" />}
                  {(task.status === 'CANCELLED' || task.status === 'INTERRUPTED') && (
                    <AlertTriangle className="w-6 h-6 text-amber-600 dark:text-amber-400" />
                  )}
                </div>

                <div className="min-w-0">
                  <div className="text-xl font-semibold text-[#1D1D1F]">
                    {task.status === 'QUEUED' && '任务已排队，等待调度执行'}
                    {task.status === 'RUNNING' && `${currentMeta.label} · ${currentMeta.agent}`}
                    {task.status === 'SUCCEEDED' &&
                      (task.suggestionId
                        ? '调整建议待确认'
                        : savedState?.deleted
                          ? '该任务保存的正式行程已删除'
                          : savedState?.tripId
                            ? '该任务已保存为正式行程'
                        : '行程已生成 · 未保存')}
                    {task.status === 'FAILED' && '规划任务未能完成'}
                    {task.status === 'CANCELLED' && '规划任务已取消'}
                    {task.status === 'INTERRUPTED' && '服务重启导致任务中断'}
                  </div>
                  {(savedStateError || task.status === 'FAILED' || task.status === 'INTERRUPTED') && (
                    <p className="text-sm text-[#6E6E73] mt-1.5 leading-relaxed">
                      {savedStateError
                        ? `无法确认保存状态：${savedStateError}。请刷新状态后重试。`
                        : task.errorMessage || '请检查后端服务状态或调整输入后重新提交。'}
                    </p>
                  )}
                  {task.errorCode && (
                    <div className="text-xs text-red-600 dark:text-red-400 mt-1.5 tabular-nums">
                      错误码：{task.errorCode}
                    </div>
                  )}
                </div>
              </div>

              {task.result?.warnings?.length ? <div role="status" className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900 max-h-56 overflow-y-auto">
                <strong>草案提醒与待确认项</strong>
                <ul className="list-disc pl-5 mt-2 space-y-1">{task.result.warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul>
              </div> : null}
              <div className="flex items-center gap-3 shrink-0">
                {task.status === 'SUCCEEDED' && task.suggestionId && task.target && (
                  <button
                    type="button"
                    onClick={() => onOpenSuggestion(task.target!.tripId, task.suggestionId!)}
                    className="px-6 py-3 rounded-full bg-[#0071E3] hover:bg-[#0077ED] text-white text-sm font-medium flex items-center gap-2 shadow-sm cursor-pointer"
                  >
                    查看并对比调整建议
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}

                {task.status === 'SUCCEEDED' && !task.suggestionId && !task.target && task.result && (
                  <button
                    type="button"
                    disabled={!savedState || savedState.deleted}
                    onClick={() => savedState?.tripId
                      ? onOpenSavedTrip(savedState.tripId)
                      : onPreviewGeneratedPlan(task.id, task.result!)}
                    className="px-6 py-3 rounded-full bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-50 text-white text-sm font-medium flex items-center gap-2 shadow-sm cursor-pointer"
                  >
                    {savedState?.deleted ? '关联行程已删除' : savedState?.tripId ? '打开已保存行程' : savedStateError ? '保存状态读取失败' : !savedState ? '正在确认保存状态…' : '进入地图审阅并保存'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}

                {(task.status === 'FAILED' ||
                  task.status === 'INTERRUPTED' ||
                  task.status === 'CANCELLED') && (
                  <button
                    type="button"
                    disabled={resubmitting}
                    onClick={handleResubmit}
                    className="px-5 py-2.5 rounded-full bg-[#1D1D1F] hover:bg-black disabled:opacity-50 text-white text-sm font-medium flex items-center gap-2 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    {resubmitting ? '恢复原输入…' : '带原输入重新提交'}
                  </button>
                )}
              </div>
            </motion.div>

            {/* 下方双栏：多 Agent 分工与实时动态 */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 bg-white border border-black/[0.07] rounded-[28px] p-7 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-[#1D1D1F]">多 Agent 协作链路</h2>
                </div>

                <div className="space-y-2">
                  {stagePipeline.map((stageCode, idx) => {
                    const meta = getStageMeta(stageCode);
                    const isCurrent = isRunning && task.stage.toUpperCase() === stageCode;
                    const isPast =
                      task.status === 'SUCCEEDED' ||
                      (currentStageIndex > idx && seenStages.has(stageCode));
                    const isSkipped =
                      (task.status === 'SUCCEEDED' || currentStageIndex > idx) &&
                      !seenStages.has(stageCode) &&
                      events.length > 0;
                    const isFailedHere =
                      (task.status === 'FAILED' || task.status === 'INTERRUPTED') &&
                      task.stage.toUpperCase() === stageCode;

                    return (
                      <div
                        key={stageCode}
                        className={`rounded-2xl px-4 py-3 border flex items-start gap-3 transition-all ${
                          isCurrent
                            ? 'border-[#0071E3] bg-[#0071E3]/[0.05] dark:border-[#60A5FA] dark:bg-blue-400/10'
                            : isFailedHere
                              ? 'border-red-200 bg-red-50/60 dark:border-red-400/30 dark:bg-red-500/10'
                              : 'border-black/[0.05] bg-[#F5F5F7]/70'
                        }`}
                      >
                        <div className="mt-0.5 shrink-0">
                          {isCurrent ? (
                            <Loader2 className="w-4 h-4 text-[#0071E3] animate-spin" />
                          ) : isFailedHere ? (
                            <XCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                          ) : isPast && !isSkipped ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Circle className="w-4 h-4 text-black/40 dark:text-[#A1A1AA]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#1D1D1F]">{meta.label}</span>
                            <span className="text-[11px] text-[#6E6E73]">
                              {isCurrent
                                ? '进行中'
                                : isFailedHere
                                  ? '异常终止'
                                  : isSkipped
                                    ? '已跳过'
                                    : isPast
                                      ? '已完成'
                                      : meta.agent}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-6 bg-white border border-black/[0.07] rounded-[28px] p-7 flex flex-col">
                <div className="mb-4">
                  <h2 className="text-base font-semibold text-[#1D1D1F]">实时协作事件</h2>
                </div>

                {events.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-12 text-xs text-[#86868B]">
                    {isRunning ? '正在等待首个阶段事件…' : '暂无额外阶段事件记录'}
                  </div>
                ) : (
                  <div className="space-y-2.5 overflow-y-auto max-h-[540px] pr-1">
                    {events.map((ev) => {
                      const stageMeta = getStageMeta(ev.stage);
                      const dataObj =
                        ev.data && typeof ev.data === 'object'
                          ? (ev.data as Record<string, unknown>)
                          : null;
                      const isToolRejected = ev.type === 'tool' && dataObj?.action === 'rejected';
                      const isErrorEvent = ev.type === 'error';
                      const timeStr = ev.createdAt.slice(11, 19);

                      return (
                        <div
                          key={ev.id}
                          className={`rounded-2xl px-4 py-3 border text-xs ${
                            isErrorEvent
                              ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-400/30 dark:bg-red-500/10 dark:text-red-300'
                              : isToolRejected
                                ? 'border-amber-200 bg-amber-50/75 text-amber-900 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-200'
                                : 'border-black/[0.05] bg-[#F5F5F7]/80 text-[#333336] dark:text-[#E4E4E7]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] text-[#6E6E73] tabular-nums">
                            <span className="font-semibold text-[#1D1D1F]">
                              {stageMeta.label}
                              {isToolRejected ? ' · 参数自纠中' : ''}
                            </span>
                            <span>{timeStr}</span>
                          </div>
                          <p className="mt-1 leading-relaxed">{ev.message}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
