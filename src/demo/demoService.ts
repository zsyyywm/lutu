import { getLocalIsoDate } from '../utils/localDate.js';
import {
  ApiError,
  normalizePlan,
  validateSchedule,
  type Capability,
  type ModelProbeRequest,
  type Note,
  type NoteHit,
  type Place,
  type Plan,
  type PlanningRequest,
  type PlanningTarget,
  type ProbeResult,
  type ResourceProbeRequest,
  type Route,
  type Suggestion,
  type Task,
  type TaskEvent,
  type TaskTripState,
  type TransportMode,
  type Trip,
  type TripGraph,
  type TripSummary,
  type TripstarAutoRequest,
  type TripstarNoteRequest,
  type Weather,
} from '../sdk/index.js';
import { addDays } from '../utils/format.js';
import {
  buildGeneratedDemoPlan,
  DEMO_POI_CATALOG,
} from './demoData.js';
import { CHINA_CITY_COORDS, resolveCityCoord } from '../utils/chinaCities.js';
import { fetchRealRoute, searchRealPlaces } from '../utils/openGeoService.js';

export interface DemoFaultConfig {
  triggerConflictOnNextSave: boolean;
  routeUnavailableMode: boolean;
  nextTaskOutcome: 'NORMAL' | 'FAILED' | 'INTERRUPTED' | 'QUEUE_FULL';
}

const clone = <T,>(val: T): T => JSON.parse(JSON.stringify(val)) as T;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface DemoTaskRecord {
  task: Task;
  rawInput: unknown;
  events: TaskEvent[];
  listeners: Set<{
    onEvent: (event: TaskEvent) => void;
    onDone: () => void;
  }>;
  timers: number[];
  done: boolean;
  inSuggestionDelivery: boolean;
}

const STORAGE_TRIPS_KEY = 'lvtu.workspace.trips.v2';
const STORAGE_SUGGESTIONS_KEY = 'lvtu.workspace.suggestions.v2';
const STORAGE_TASKS_KEY = 'lvtu.workspace.tasks.v2';

class DemoTravelEngine {
  private trips = new Map<string, Trip>();
  private suggestions = new Map<string, Suggestion>();
  private tasks = new Map<string, DemoTaskRecord>();
  private taskTrips = new Map<string, string>();
  private seqEventId = 100;
  private seqId = 1;

  public faultConfig: DemoFaultConfig = {
    triggerConflictOnNextSave: false,
    routeUnavailableMode: false,
    nextTaskOutcome: 'NORMAL',
  };

  constructor() {
    this.hydrateWorkspace();
  }

  private hydrateWorkspace(): void {
    this.trips.clear();
    this.suggestions.clear();
    this.tasks.clear();
    this.taskTrips.clear();
    if (typeof window === 'undefined') return;
    try {
      const rawTrips = window.localStorage.getItem(STORAGE_TRIPS_KEY);
      if (rawTrips) {
        const parsed = JSON.parse(rawTrips) as Trip[];
        if (Array.isArray(parsed)) {
          for (const t of parsed) {
            if (t && typeof t.id === 'string' && t.plan) {
              this.trips.set(t.id, { ...t, plan: normalizePlan(t.plan) });
            }
          }
        }
      }
      const rawSugs = window.localStorage.getItem(STORAGE_SUGGESTIONS_KEY);
      if (rawSugs) {
        const parsed = JSON.parse(rawSugs) as Suggestion[];
        if (Array.isArray(parsed)) {
          for (const s of parsed) {
            if (s && typeof s.id === 'string') {
              this.suggestions.set(s.id, s);
            }
          }
        }
      }
      const rawTasks = window.localStorage.getItem(STORAGE_TASKS_KEY);
      if (rawTasks) {
        const stored = JSON.parse(rawTasks) as {records?: Array<Pick<DemoTaskRecord, 'task'|'rawInput'|'events'|'done'>>; bindings?: Array<[string,string]>};
        for (const item of stored.records ?? []) {
          if (!item?.task || typeof item.task.id !== 'string' || !Array.isArray(item.events)) continue;
          const record: DemoTaskRecord = {...item, listeners: new Set(), timers: [], inSuggestionDelivery: false};
          this.tasks.set(record.task.id, record);
          this.seqEventId = Math.max(this.seqEventId, ...record.events.map(event => Number(event.id) || 0));
        }
        for (const pair of stored.bindings ?? []) {
          if (Array.isArray(pair) && pair.length === 2 && pair.every(value => typeof value === 'string')) this.taskTrips.set(pair[0], pair[1]);
        }
        for (const record of this.tasks.values()) {
          if (['QUEUED', 'RUNNING'].includes(record.task.status)) {
            record.task.status = 'INTERRUPTED';
            record.task.errorCode = 'WORKSPACE_RELOADED';
            record.task.errorMessage = '页面已刷新，未完成的任务已中断；原始输入和阶段记录已保留，请确认后重新提交。';
            record.done = true;
            this.emitEvent(record, 'error', record.task.stage, record.task.errorMessage, {code: 'WORKSPACE_RELOADED'});
          }
        }
      }
    } catch {
      // ignore corrupted storage and keep clean empty workspace
    }
  }

  private persistWorkspace(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        STORAGE_TRIPS_KEY,
        JSON.stringify(Array.from(this.trips.values())),
      );
      window.localStorage.setItem(
        STORAGE_SUGGESTIONS_KEY,
        JSON.stringify(Array.from(this.suggestions.values())),
      );
      window.localStorage.setItem(STORAGE_TASKS_KEY, JSON.stringify({
        records: Array.from(this.tasks.values(), ({task, rawInput, events, done}) => ({task, rawInput, events, done})),
        bindings: Array.from(this.taskTrips.entries()),
      }));
    } catch {
      // ignore quota errors
    }
  }

  public resetDemoData(): void {
    this.trips.clear();
    this.suggestions.clear();
    for (const record of this.tasks.values()) {
      record.timers.forEach((t) => window.clearTimeout(t));
    }
    this.tasks.clear();
    this.taskTrips.clear();
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(STORAGE_TRIPS_KEY);
        window.localStorage.removeItem(STORAGE_SUGGESTIONS_KEY);
        window.localStorage.removeItem(STORAGE_TASKS_KEY);
      } catch {
        // ignore
      }
    }
  }

  private nextId(prefix: string): string {
    this.seqId += 1;
    return `${prefix}-${Date.now().toString(36)}-${this.seqId}`;
  }

  public async listTrips(limit = 30): Promise<TripSummary[]> {
    await sleep(120);
    return Array.from(this.trips.values())
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .slice(0, Math.max(1, Math.min(100, limit)))
      .map((t) => ({
        id: t.id,
        version: t.version,
        title: t.plan.title,
        city: t.plan.cities?.length ? t.plan.cities.join(' · ') : t.plan.city,
        cities: t.plan.cities?.length ? [...t.plan.cities] : [t.plan.city],
        startDate: t.plan.startDate,
        endDate: t.plan.endDate,
        updatedAt: t.updatedAt,
      }));
  }

  public async getTrip(tripId: string): Promise<Trip> {
    await sleep(90);
    const found = this.trips.get(tripId);
    if (!found) throw new ApiError(404, 'TRIP_NOT_FOUND', '未找到对应的行程记录');
    return { ...clone(found), plan: normalizePlan(found.plan) };
  }

  public async createTrip(plan: Plan): Promise<Trip> {
    await sleep(160);
    return this.storeTrip(plan);
  }

  private storeTrip(plan: Plan): Trip {
    this.validatePlan(plan);
    const now = new Date().toISOString();
    const trip: Trip = {
      id: this.nextId('trip'),
      version: 0,
      plan: normalizePlan(plan),
      createdAt: now,
      updatedAt: now,
    };
    this.trips.set(trip.id, clone(trip));
    this.persistWorkspace();
    return clone(trip);
  }

  public async updateTrip(tripId: string, expectedVersion: number, plan: Plan): Promise<Trip> {
    await sleep(180);
    const existing = this.trips.get(tripId);
    if (!existing) throw new ApiError(404, 'TRIP_NOT_FOUND', '未找到需要更新的行程');
    this.validatePlan(plan);

    if (this.faultConfig.triggerConflictOnNextSave) {
      // 模拟外部并发更新导致版本前移 +1，并消耗该一次性开关
      this.faultConfig.triggerConflictOnNextSave = false;
      existing.version += 1;
      existing.updatedAt = new Date().toISOString();
      if (existing.plan.days[0]) {
        existing.plan.days[0].title = `${existing.plan.days[0].title ?? '第1天'}（远端已更新）`;
      }
      this.persistWorkspace();
      throw new ApiError(
        409,
        'VERSION_CONFLICT',
        `保存被拒绝：行程版本已更新为 v${existing.version}（您提交的版本为 v${expectedVersion}）。已保留您的编辑草稿，请先刷新并对比差异。`,
      );
    }

    if (existing.version !== expectedVersion) {
      throw new ApiError(
        409,
        'VERSION_CONFLICT',
        `行程版本冲突：当前最新版本为 v${existing.version}，提交版本为 v${expectedVersion}。`,
      );
    }

    const updated: Trip = {
      ...existing,
      version: existing.version + 1,
      plan: normalizePlan(plan),
      updatedAt: new Date().toISOString(),
    };
    this.trips.set(tripId, clone(updated));
    this.persistWorkspace();
    return clone(updated);
  }

  public async deleteTrip(tripId: string, expectedVersion: number): Promise<void> {
    await sleep(120);
    const existing = this.trips.get(tripId);
    if (!existing) throw new ApiError(404, 'TRIP_NOT_FOUND', '行程不存在或已被删除');
    if (existing.version !== expectedVersion) {
      throw new ApiError(409, 'VERSION_CONFLICT', '行程版本已变化，请刷新后再删除');
    }
    this.trips.delete(tripId);
    for (const [sugId, sug] of this.suggestions.entries()) {
      if (sug.tripId === tripId) this.suggestions.delete(sugId);
    }
    this.persistWorkspace();
  }

  public async listSuggestions(tripId: string): Promise<Suggestion[]> {
    await sleep(90);
    return Array.from(this.suggestions.values())
      .filter((s) => s.tripId === tripId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((s) => ({
        ...clone(s),
        before: normalizePlan(s.before),
        proposed: normalizePlan(s.proposed),
      }));
  }

  public async getSuggestion(tripId: string, suggestionId: string): Promise<Suggestion> {
    await sleep(90);
    const found = this.suggestions.get(suggestionId);
    if (!found || found.tripId !== tripId) {
      throw new ApiError(404, 'SUGGESTION_NOT_FOUND', '未找到对应的调整建议');
    }
    return {
      ...clone(found),
      before: normalizePlan(found.before),
      proposed: normalizePlan(found.proposed),
    };
  }

  public async applySuggestion(tripId: string, suggestionId: string): Promise<Trip> {
    await sleep(180);
    const sug = this.suggestions.get(suggestionId);
    const existing = this.trips.get(tripId);
    if (!sug || sug.tripId !== tripId || !existing) {
      throw new ApiError(404, 'NOT_FOUND', '未找到对应的建议或行程');
    }
    if (sug.status !== 'PENDING') {
      throw new ApiError(409, 'SUGGESTION_ALREADY_HANDLED', '该调整建议已被处理，不能重复应用');
    }
    if (existing.version !== sug.baseVersion) {
      throw new ApiError(
        409,
        'VERSION_CONFLICT',
        `应用失败：正式行程已更新至 v${existing.version}，而建议基于 v${sug.baseVersion} 生成。请保留或重新发起调整。`,
      );
    }
    this.validatePlan(sug.proposed);
    sug.status = 'APPLIED';
    const updated: Trip = {
      ...existing,
      version: existing.version + 1,
      plan: normalizePlan(sug.proposed),
      updatedAt: new Date().toISOString(),
    };
    this.trips.set(tripId, clone(updated));
    this.persistWorkspace();
    return clone(updated);
  }

  public async cancelSuggestion(tripId: string, suggestionId: string): Promise<Suggestion> {
    await sleep(120);
    const sug = this.suggestions.get(suggestionId);
    if (!sug || sug.tripId !== tripId) {
      throw new ApiError(404, 'SUGGESTION_NOT_FOUND', '未找到对应的调整建议');
    }
    if (sug.status !== 'PENDING') {
      throw new ApiError(409, 'SUGGESTION_ALREADY_HANDLED', '该调整建议已结束处理');
    }
    sug.status = 'CANCELLED';
    this.persistWorkspace();
    return clone(sug);
  }

  private emitEvent(record: DemoTaskRecord, type: string, stage: string, message: string, data: unknown = {}): void {
    this.seqEventId += 1;
    const event: TaskEvent = {
      id: this.seqEventId,
      taskId: record.task.id,
      type,
      stage,
      message,
      data,
      createdAt: new Date().toISOString(),
    };
    record.events.push(event);
    record.task.stage = stage;
    record.task.updatedAt = event.createdAt;
    this.persistWorkspace();
    for (const listener of record.listeners) {
      listener.onEvent(clone(event));
    }
  }

  private finishStream(record: DemoTaskRecord): void {
    if (record.done) return;
    record.done = true;
    this.persistWorkspace();
    for (const listener of Array.from(record.listeners)) {
      listener.onDone();
    }
    record.listeners.clear();
  }

  private validatePlan(plan: Plan): void {
    try {
      const validation = validateSchedule(plan);
      if (validation.hasErrors) throw new Error(validation.issues.filter(issue => issue.severity === 'ERROR').map(issue => issue.message).join('；'));
    } catch (error) {
      throw new ApiError(400, 'INVALID_PLAN', error instanceof Error ? error.message : '行程无效');
    }
  }

  private validateTarget(target?: PlanningTarget): Trip | null {
    if (!target) return null;
    const existing = this.trips.get(target.tripId);
    if (!existing) throw new ApiError(404, 'TRIP_NOT_FOUND', '目标行程不存在');
    if (existing.version !== target.expectedVersion) {
      throw new ApiError(
        409,
        'VERSION_CONFLICT',
        `提交失败：正式行程已更新为 v${existing.version}，请刷新后再基于最新版本发起 AI 调整。`,
      );
    }
    return existing;
  }

  private buildAdjustedProposal(baseTrip: Trip, instruction: string): { proposed: Plan; changes: string[] } {
    const proposed = normalizePlan(baseTrip.plan);
    const changes: string[] = [];
    const firstDay = proposed.days[0];
    const lastDay = proposed.days[proposed.days.length - 1];

    const hasRelaxKeyword = /宽松|轻松|慢|休闲|别太赶|减少/.test(instruction);
    const hasCultureKeyword = /博物馆|文化|历史|寺|茶/.test(instruction);

    if (firstDay && firstDay.stops.length >= 2) {
      if (hasRelaxKeyword && firstDay.stops.length >= 3) {
        const removed = firstDay.stops.splice(1, 1)[0];
        firstDay.stops[0].stayMinutes = Math.min(180, firstDay.stops[0].stayMinutes + 30);
        firstDay.stops[1].arrivalTime = '14:30';
        firstDay.routes = [
          {
            fromVisitId: firstDay.stops[0].id,
            toVisitId: firstDay.stops[1].id,
            mode: 'TRANSIT',
            distanceMeters: 1820,
            durationSeconds: 1020,
            polylines: [
              `${firstDay.stops[0].longitude},${firstDay.stops[0].latitude};${firstDay.stops[1].longitude},${firstDay.stops[1].latitude}`,
            ],
            status: 'AVAILABLE',
            message: null,
          },
        ];
        changes.push(`精简第 1 天行程节奏：移除了「${removed.name}」，将「${firstDay.stops[0].name}」停留时间延长 30 分钟，下午 14:30 从容前往「${firstDay.stops[1].name}」。`);
      } else {
        const candidate =
          DEMO_POI_CATALOG.find(
            (p) =>
              (p.city === (firstDay.city ?? proposed.city)) &&
              !proposed.days.some((d) => d.stops.some((s) => s.poiId === p.id)) &&
              (!hasCultureKeyword || p.name.includes('博物馆') || p.name.includes('寺') || p.name.includes('茶')),
          ) ??
          DEMO_POI_CATALOG.find((p) => !proposed.days.some((d) => d.stops.some((s) => s.poiId === p.id)));

        if (candidate) {
          const newVisitId = this.nextId('visit-adj');
          const prevStop = firstDay.stops[firstDay.stops.length - 1];
          firstDay.stops.push({
            id: newVisitId,
            poiId: candidate.id,
            name: candidate.name,
            address: candidate.address,
            longitude: candidate.longitude,
            latitude: candidate.latitude,
            arrivalTime: '17:15',
            stayMinutes: 75,
            category: 'ATTRACTION',
            notes: `根据您的调整要求「${instruction.slice(0, 28)}」新增推荐站。`,
            imageUrls: candidate.imageUrls,
          });
          firstDay.routes.push({
            fromVisitId: prevStop.id,
            toVisitId: newVisitId,
            mode: 'DRIVING',
            distanceMeters: 3400,
            durationSeconds: 840,
            polylines: [
              `${prevStop.longitude},${prevStop.latitude};${((prevStop.longitude + candidate.longitude) / 2).toFixed(4)},${((prevStop.latitude + candidate.latitude) / 2).toFixed(4)};${candidate.longitude},${candidate.latitude}`,
            ],
            status: 'AVAILABLE',
            message: null,
          });
          changes.push(`第 1 天新增景点「${candidate.name}」（17:15 到达，停留 75 分钟），已同步补充高德交通路线。`);
        }
      }
    }

    if (lastDay && lastDay.stops[0]) {
      const oldTime = lastDay.stops[0].arrivalTime ?? '09:30';
      lastDay.stops[0].arrivalTime = oldTime === '09:30' ? '10:00' : '09:30';
      changes.push(`微调第 ${proposed.days.length} 天首站「${lastDay.stops[0].name}」出发时刻为 ${lastDay.stops[0].arrivalTime}，预留更充裕的晨间休整时间。`);
    }

    if (proposed.budgetItems.length > 0) {
      proposed.budgetItems.push({
        name: 'AI 调整新增体验/交通机动预留',
        category: 'OTHER',
        date: null,
        estimatedAmount: 80,
        note: '因行程方案微调增加的参考估算',
      });
      proposed.estimatedCost = proposed.budgetItems.reduce((sum, i) => sum + i.estimatedAmount, 0);
      changes.push('已同步更新预算明细，预计总费用调整为 ¥' + proposed.estimatedCost.toLocaleString('zh-CN') + '（参考估算）。');
    }

    proposed.summary = `${proposed.summary ?? ''}（已按要求「${instruction.slice(0, 40)}」完成方案优化）`;
    if (changes.length === 0) {
      changes.push(`根据要求「${instruction}」重新核验了每日时刻与动线衔接。`);
    }
    return { proposed, changes };
  }

  private scheduleSimulation(
    record: DemoTaskRecord,
    mode: 'AUTO' | 'NOTES',
    resolvedRequest: PlanningRequest,
    planBuilder: () => Plan,
    baseTrip: Trip | null,
    adjustInstruction?: string,
  ): void {
    const outcome = this.faultConfig.nextTaskOutcome;
    if (outcome !== 'NORMAL') {
      // 消耗一次性异常触发器
      this.faultConfig.nextTaskOutcome = 'NORMAL';
    }

    const steps: Array<{ delay: number; fn: () => void }> = [];
    let t = 350;

    steps.push({
      delay: t,
      fn: () => {
        record.task.status = 'RUNNING';
        this.emitEvent(record, 'status', 'QUEUED', '任务已分配至多 Agent 执行队列', { status: 'RUNNING' });
      },
    });

    if (mode === 'NOTES') {
      t += 550;
      steps.push({
        delay: t,
        fn: () => {
          this.emitEvent(record, 'stage', 'NOTE_READING', '攻略采集 Agent 正在读取分享链接与图文素材');
          this.emitEvent(record, 'tool', 'NOTE_READING', '调用 read_note 读取公开攻略文本与配图', {
            tool: 'read_note',
            action: 'completed',
          });
        },
      });
      t += 650;
      steps.push({
        delay: t,
        fn: () => {
          this.emitEvent(record, 'stage', 'NOTE_UNDERSTANDING', '图文理解 Agent 正在提取目的地城市、停留天数与原 Day 动线');
          record.task.request = resolvedRequest;
          this.emitEvent(
            record,
            'request_resolved',
            'NOTE_UNDERSTANDING',
            `已识别目的地「${resolvedRequest.cities?.map((c) => c.city).join(' · ') ?? resolvedRequest.city}」，日期 ${resolvedRequest.startDate} 至 ${resolvedRequest.endDate}`,
            { request: resolvedRequest },
          );
        },
      });
    } else {
      t += 500;
      steps.push({
        delay: t,
        fn: () => {
          this.emitEvent(record, 'stage', 'SEARCH', `资料研究 Agent 正在按城市检索 ${resolvedRequest.cities?.map((c) => c.city).join('、') ?? resolvedRequest.city} 口碑路线`);
          this.emitEvent(record, 'tool', 'SEARCH', '检索精选旅行攻略与季节玩法', {
            tool: 'search_notes',
            action: 'completed',
          });
        },
      });
      t += 550;
      steps.push({
        delay: t,
        fn: () => {
          this.emitEvent(record, 'stage', 'DETAIL', '详情提炼 Agent 正在拆解景点推荐时段与本地特色餐饮');
        },
      });
    }

    t += 600;
    steps.push({
      delay: t,
      fn: () => {
        this.emitEvent(record, 'stage', 'GEO', '地理校准 Agent 正在通过高德 POI 核验真实地址与 GCJ-02 坐标');
        // 演示契约中的 tool rejected 自纠动作（不应被渲染为任务失败）
        this.emitEvent(record, 'tool', 'GEO', '首次检索关键词过宽触发参数校正，Agent 正在使用精确城市编码重试', {
          tool: 'search_pois',
          action: 'rejected',
          result: 'INVALID_INPUT: keyword 过泛，已按规范自动收缩关键词重试',
        });
      },
    });

    t += 500;
    steps.push({
      delay: t,
      fn: () => {
        this.emitEvent(record, 'tool', 'GEO', '地点校准完成，全部候选点位已获取有效 GCJ-02 坐标', {
          tool: 'search_pois',
          action: 'completed',
        });
      },
    });

    if (outcome === 'FAILED') {
      t += 600;
      steps.push({
        delay: t,
        fn: () => {
          record.task.status = 'FAILED';
          record.task.errorCode = 'PROVIDER_TIMEOUT';
          record.task.errorMessage = '（演示触发）外部气象与高德接口连续超时，任务未能完成，请稍后重新提交。';
          this.emitEvent(record, 'error', 'WEATHER', record.task.errorMessage, { code: 'PROVIDER_TIMEOUT' });
          this.finishStream(record);
        },
      });
    } else if (outcome === 'INTERRUPTED') {
      t += 600;
      steps.push({
        delay: t,
        fn: () => {
          record.task.status = 'INTERRUPTED';
          record.task.errorCode = 'SERVICE_RESTARTED';
          record.task.errorMessage = '（演示触发）规划服务重启导致执行中断，原输入已保留，可一键重新提交。';
          this.emitEvent(record, 'error', 'WEATHER', record.task.errorMessage, { code: 'SERVICE_RESTARTED' });
          this.finishStream(record);
        },
      });
    } else {
      t += 500;
      steps.push({
        delay: t,
        fn: () => {
          this.emitEvent(record, 'stage', 'WEATHER', '气象查询 Agent 正在查询目的地行政区天气预报');
        },
      });

      t += 550;
      steps.push({
        delay: t,
        fn: () => {
          this.emitEvent(record, 'stage', 'HOSPITALITY', '食宿推荐 Agent 正在按每日景点锚点匹配周边酒店与早午晚餐');
        },
      });

      t += 450;
      steps.push({
        delay: t,
        fn: () => {
          this.emitEvent(record, 'stage', 'MERGE', '信息整合 Agent 正在汇总多城景点、气象与食宿数据');
        },
      });

      t += 650;
      steps.push({
        delay: t,
        fn: () => {
          this.emitEvent(record, 'stage', 'PLANNING', '总行程规划师正在编排每日时间线、换城衔接与费用估算明细');
        },
      });

      t += 550;
      steps.push({
        delay: t,
        fn: () => {
          this.emitEvent(record, 'stage', 'REVIEW', '行程质检 Agent 正在复核日期连续性、时间重叠与预算合计一致性');
          this.emitEvent(record, 'stage_result', 'REVIEW', '复核通过：日期连续、时刻无冲突、预算明细与估算总额一致');
        },
      });

      t += 550;
      steps.push({
        delay: t,
        fn: () => {
          this.emitEvent(record, 'stage', 'ROUTES', '路线规划 Agent 正在查询相邻景点真实路径折线、距离与耗时');
        },
      });

      if (baseTrip) {
        t += 550;
        steps.push({
          delay: t,
          fn: () => {
            record.inSuggestionDelivery = true;
            this.emitEvent(record, 'stage', 'SUGGESTION', '正在基于原行程快照计算变更并生成待确认调整建议');
          },
        });
      }

      t += 500;
      steps.push({
        delay: t,
        fn: () => {
          if (baseTrip) {
            const currentLatest = this.trips.get(baseTrip.id);
            if (!currentLatest || currentLatest.version !== baseTrip.version) {
              record.task.status = 'FAILED';
              record.task.errorCode = 'VERSION_CONFLICT';
              record.task.errorMessage = '规划期间正式行程已被手动更新，旧版本任务无法交付过期建议，您已保存的手动编辑保持不变。';
              this.emitEvent(record, 'error', 'SUGGESTION', record.task.errorMessage, { code: 'VERSION_CONFLICT' });
              this.finishStream(record);
              return;
            }
            const { proposed, changes } = this.buildAdjustedProposal(
              baseTrip,
              adjustInstruction || '优化每日节奏并补充推荐站点',
            );
            const sugId = this.nextId('sug');
            const suggestion: Suggestion = {
              id: sugId,
              tripId: baseTrip.id,
              baseVersion: baseTrip.version,
              status: 'PENDING',
              summary: adjustInstruction
                ? `根据「${adjustInstruction.slice(0, 48)}」生成的优化方案`
                : 'AI 行程调整建议方案',
              before: normalizePlan(baseTrip.plan),
              proposed: normalizePlan(proposed),
              changes,
              createdAt: new Date().toISOString(),
            };
            this.suggestions.set(sugId, clone(suggestion));
            this.persistWorkspace();
            record.task.status = 'SUCCEEDED';
            record.task.result = normalizePlan(proposed);
            record.task.suggestionId = sugId;
            this.emitEvent(record, 'result', 'SUGGESTION', '调整建议已生成，请在对比确认后决定是否应用', {
              suggestionId: sugId,
            });
            this.finishStream(record);
          } else {
            const generatedPlan = normalizePlan(planBuilder());
            record.task.status = 'SUCCEEDED';
            record.task.result = generatedPlan;
            this.emitEvent(record, 'result', 'ROUTES', '完整行程方案已生成，审阅后可保存为正式行程');
            this.finishStream(record);
          }
        },
      });
    }

    for (const step of steps) {
      const timerId = window.setTimeout(() => {
        if (record.done || record.task.status === 'CANCELLED') return;
        step.fn();
      }, step.delay);
      record.timers.push(timerId);
    }
  }

  public async submitAutoTrip(input: TripstarAutoRequest, target?: PlanningTarget): Promise<Task> {
    await sleep(160);
    if (this.faultConfig.nextTaskOutcome === 'QUEUE_FULL') {
      this.faultConfig.nextTaskOutcome = 'NORMAL';
      throw new ApiError(429, 'QUEUE_FULL', '（演示触发）规划任务队列已满（最多 2 个执行、8 个排队），请稍后重试。');
    }
    const baseTrip = this.validateTarget(target);

    const cityList = (input.cities ?? [])
      .filter((c) => c.city && c.city.trim())
      .map((c) => ({ city: c.city.trim(), days: Math.max(1, Number(c.days) || 1) }));
    if (cityList.length === 0) {
      if (input.city?.trim()) {
        cityList.push({ city: input.city.trim(), days: Math.max(1, Number(input.travel_days) || 2) });
      } else {
        throw new ApiError(400, 'INVALID_INPUT', '请至少添加一个目的地城市');
      }
    }

    const startDate = input.start_date || getLocalIsoDate();
    const totalDays = cityList.reduce((acc, c) => acc + c.days, 0);
    const endDate = addDays(startDate, totalDays - 1);
    const budgetSpecified = input.budget !== null && input.budget !== undefined;
    const now = new Date().toISOString();

    const resolvedReq: PlanningRequest = {
      mode: 'AUTO',
      city: cityList[0].city,
      cities: cityList,
      startDate,
      endDate,
      budget: budgetSpecified ? Number(input.budget) : 0,
      budgetSpecified,
      preferences: [
        ...(input.preferences ?? []),
        input.free_text_input ?? '',
      ]
        .filter(Boolean)
        .join('；') || null,
      notes: [],
      transportation: input.transportation ?? '公共交通',
      accommodation: input.accommodation ?? '舒适型酒店',
      baseTripId: target?.tripId ?? null,
    };

    const task: Task = {
      id: this.nextId('task'),
      status: 'QUEUED',
      stage: 'QUEUED',
      request: resolvedReq,
      result: null,
      suggestionId: null,
      errorCode: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
      target: target ?? null,
    };

    const record: DemoTaskRecord = {
      task,
      rawInput: clone(input),
      events: [],
      listeners: new Set(),
      timers: [],
      done: false,
      inSuggestionDelivery: false,
    };
    this.tasks.set(task.id, record);
    this.persistWorkspace();

    this.scheduleSimulation(
      record,
      'AUTO',
      resolvedReq,
      () =>
        buildGeneratedDemoPlan({
          cities: cityList,
          startDate,
          budget: input.budget ?? null,
          transportation: input.transportation,
          accommodation: input.accommodation,
          freeText: input.free_text_input,
        }),
      baseTrip,
      input.free_text_input || input.preferences?.join('、') || undefined,
    );

    return clone(task);
  }

  public async submitNoteTrip(input: TripstarNoteRequest, target?: PlanningTarget): Promise<Task> {
    await sleep(160);
    if (this.faultConfig.nextTaskOutcome === 'QUEUE_FULL') {
      this.faultConfig.nextTaskOutcome = 'NORMAL';
      throw new ApiError(429, 'QUEUE_FULL', '（演示触发）规划任务队列已满，请等待当前任务完成后再试。');
    }
    const baseTrip = this.validateTarget(target);
    const hasShare = Boolean(input.share_text?.trim());
    const hasContent = Boolean(input.note_content?.trim());
    if (!hasShare && !hasContent) {
      throw new ApiError(400, 'INVALID_INPUT', '请至少填写分享链接/文案或攻略正文中的一项');
    }

    const combined = `${input.share_text ?? ''} ${input.note_content ?? ''}`;
    const detectedCities: { city: string; days: number }[] = [];

    // 优先尊重用户在融合规划中显式填写的「目的地安排：城市 X天」
    const reqText = input.requirement ?? '';
    const explicitMatch = reqText.match(/目的地安排：([^；\n]+)/);
    if (explicitMatch?.[1]) {
      const segments = explicitMatch[1].split('→').map((s) => s.trim()).filter(Boolean);
      for (const seg of segments) {
        const m = seg.match(/^(.+?)\s*(\d+)\s*天$/);
        if (m) {
          detectedCities.push({ city: m[1].trim(), days: Math.max(1, Number(m[2]) || 1) });
        } else if (seg) {
          detectedCities.push({ city: seg, days: 2 });
        }
      }
    }

    // 其次从攻略链接与正文中识别所有中国城市
    if (detectedCities.length === 0) {
      const searchCorpus = `${combined} ${reqText}`;
      const matched: { city: string; days: number }[] = [];
      for (const candidate of Object.keys(CHINA_CITY_COORDS)) {
        if (searchCorpus.includes(candidate)) {
          matched.push({ city: candidate, days: 1 });
          if (matched.length >= 4) break;
        }
      }
      if (matched.length === 1) {
        matched[0].days = 2;
      }
      detectedCities.push(...matched);
    }

    if (detectedCities.length === 0) {
      detectedCities.push({ city: baseTrip?.plan.city || '杭州', days: 2 });
    }

    const startDate = input.start_date || getLocalIsoDate();
    const totalDays = detectedCities.reduce((acc, c) => acc + c.days, 0);
    const endDate = addDays(startDate, totalDays - 1);
    const budgetSpecified = input.budget !== null && input.budget !== undefined;
    const now = new Date().toISOString();

    const resolvedReq: PlanningRequest = {
      mode: 'NOTES',
      city: detectedCities[0].city,
      cities: detectedCities,
      startDate,
      endDate,
      budget: budgetSpecified ? Number(input.budget) : 0,
      budgetSpecified,
      preferences: input.requirement ?? null,
      notes: [input.share_text ?? '', input.note_content ?? ''].filter((s) => s.trim().length > 0),
      baseTripId: target?.tripId ?? null,
    };

    // 契约规定：按攻略规划 202 返回时 Task.request 可以尚为 null，待 NOTE_UNDERSTANDING 阶段 request_resolved 后填充
    const task: Task = {
      id: this.nextId('task'),
      status: 'QUEUED',
      stage: 'QUEUED',
      request: null,
      result: null,
      suggestionId: null,
      errorCode: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
      target: target ?? null,
    };

    const record: DemoTaskRecord = {
      task,
      rawInput: clone(input),
      events: [],
      listeners: new Set(),
      timers: [],
      done: false,
      inSuggestionDelivery: false,
    };
    this.tasks.set(task.id, record);
    this.persistWorkspace();

    const urlMatch = combined.match(/https?:\/\/[^\s]+/);

    this.scheduleSimulation(
      record,
      'NOTES',
      resolvedReq,
      () =>
        buildGeneratedDemoPlan({
          cities: detectedCities,
          startDate,
          budget: input.budget ?? null,
          noteSourceTitle: `用户提交攻略（识别城市：${detectedCities.map((c) => c.city).join(' · ')}）`,
          noteSourceUrl: urlMatch ? urlMatch[0] : null,
          freeText: input.requirement,
        }),
      baseTrip,
      input.requirement || '按提交攻略内容优化现有行程',
    );

    return clone(task);
  }

  public async submitTask(input: PlanningRequest): Promise<Task> {
    if (input.mode === 'NOTES') {
      return this.submitNoteTrip({
        note_content: input.notes.join('\n'),
        requirement: input.preferences,
        start_date: input.startDate,
        budget: input.budgetSpecified === false ? null : input.budget,
      });
    }
    return this.submitAutoTrip({
      city: input.city,
      cities: input.cities,
      start_date: input.startDate,
      end_date: input.endDate,
      transportation: input.transportation,
      accommodation: input.accommodation,
      free_text_input: input.preferences,
      budget: input.budgetSpecified === false ? null : input.budget,
    });
  }

  public async listTasks(): Promise<Task[]> {
    await sleep(90);
    return Array.from(this.tasks.values())
      .map((r) => clone(r.task))
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .slice(0, 30);
  }

  public async getTask(taskId: string): Promise<Task> {
    await sleep(80);
    const record = this.tasks.get(taskId);
    if (!record) throw new ApiError(404, 'TASK_NOT_FOUND', '未找到对应的规划任务');
    return clone(record.task);
  }

  public async getTaskInput(taskId: string): Promise<unknown> {
    await sleep(60);
    const record = this.tasks.get(taskId);
    if (!record) throw new ApiError(404, 'TASK_NOT_FOUND', '未找到任务原始输入');
    return clone(record.rawInput);
  }

  public async getSavedTaskTrip(taskId: string): Promise<TaskTripState> {
    await sleep(60);
    if (!this.tasks.has(taskId)) throw new ApiError(404, 'TASK_NOT_FOUND', '未找到对应的规划任务');
    const tripId = this.taskTrips.get(taskId) ?? null;
    return { taskId, tripId, deleted: tripId !== null && !this.trips.has(tripId) };
  }

  public async saveTaskResult(taskId: string, plan?: Plan): Promise<Trip> {
    await sleep(160);
    const task = this.tasks.get(taskId)?.task;
    if (!task) throw new ApiError(404, 'TASK_NOT_FOUND', '未找到对应的规划任务');
    if (task.status !== 'SUCCEEDED' || !task.result) {
      throw new ApiError(409, 'CONFLICT', '只有成功且包含结果的规划任务可以保存');
    }
    if (task.target || task.suggestionId || task.request?.baseTripId) {
      throw new ApiError(409, 'CONFLICT', '已有行程的调整请预览并确认修改建议，不能作为新任务结果保存');
    }
    const tripId = this.taskTrips.get(taskId);
    if (tripId) {
      const existing = this.trips.get(tripId);
      if (!existing) throw new ApiError(409, 'CONFLICT', '该任务保存的行程已删除，不会自动重新创建；如需副本请明确新建行程');
      return clone(existing);
    }
    const trip = this.storeTrip(plan ?? task.result);
    this.taskTrips.set(taskId, trip.id);
    this.persistWorkspace();
    return trip;
  }

  public async cancelTask(taskId: string): Promise<Task> {
    await sleep(120);
    const record = this.tasks.get(taskId);
    if (!record) throw new ApiError(404, 'TASK_NOT_FOUND', '任务不存在');
    if (record.inSuggestionDelivery) {
      throw new ApiError(409, 'CANNOT_CANCEL_DELIVERING', '任务已进入建议交付阶段，请等待该次交付完成。');
    }
    if (!['QUEUED', 'RUNNING'].includes(record.task.status)) {
      throw new ApiError(409, 'TASK_ALREADY_TERMINATED', '任务已结束，无法取消');
    }
    record.timers.forEach((id) => window.clearTimeout(id));
    record.timers = [];
    record.task.status = 'CANCELLED';
    record.task.updatedAt = new Date().toISOString();
    this.emitEvent(record, 'status', record.task.stage, '用户已取消该规划任务', { status: 'CANCELLED' });
    this.finishStream(record);
    return clone(record.task);
  }

  public subscribeTask(
    taskId: string,
    onEvent: (event: TaskEvent) => void,
    onDone: () => void,
    _onDisconnect?: () => void,
    after = 0,
  ): () => void {
    const record = this.tasks.get(taskId);
    if (!record) {
      window.setTimeout(() => onDone(), 50);
      return () => undefined;
    }

    let closed = false;
    const listener = {
      onEvent: (ev: TaskEvent) => {
        if (!closed) onEvent(ev);
      },
      onDone: () => {
        if (!closed) {
          closed = true;
          onDone();
        }
      },
    };

    // 先补发游标之后的历史事件（模拟 SSE after 续读）
    for (const ev of record.events) {
      if (ev.id > after) {
        window.setTimeout(() => listener.onEvent(clone(ev)), 0);
      }
    }

    if (record.done) {
      window.setTimeout(() => listener.onDone(), 20);
      return () => {
        closed = true;
      };
    }

    record.listeners.add(listener);
    return () => {
      closed = true;
      record.listeners.delete(listener);
    };
  }

  public async searchPlaces(city: string, keyword: string, category?: string): Promise<Place[]> {
    const kw = keyword.trim();
    const c = city.trim();

    // 优先走真实免费地理检索（OpenStreetMap Nominatim + Photon，自动 WGS-84 -> GCJ-02 纠偏）
    if (kw) {
      const realPlaces = await searchRealPlaces(c, kw, { category });
      if (realPlaces.length > 0) {
        return realPlaces;
      }
    }

    // 若关键词为空或网络完全离线，再回退匹配内置目录（绝不再捏造假的市中心坐标点）
    const lowerKw = kw.toLowerCase();
    const matched = DEMO_POI_CATALOG.filter((p) => {
      const cityMatch = !c || !p.city || p.city.includes(c) || c.includes(p.city);
      const kwMatch =
        !lowerKw ||
        p.name.toLowerCase().includes(lowerKw) ||
        (p.address?.toLowerCase().includes(lowerKw) ?? false) ||
        (p.type?.toLowerCase().includes(lowerKw) ?? false);
      return cityMatch && kwMatch;
    });
    if (matched.length > 0) return clone(matched);
    if (!kw) {
      const sameCity = DEMO_POI_CATALOG.filter(
        (p) => p.city && (p.city.includes(c) || c.includes(p.city)),
      );
      return clone(sameCity);
    }
    return [];
  }

  public async nearbyPlaces(
    city: string,
    keyword: string,
    category: 'HOTEL' | 'FOOD' | 'ALL',
    location: string,
    _radius = 3000,
  ): Promise<Place[]> {
    const [lng, lat] = location.split(',').map(Number);
    if(category==='ALL')return clone(DEMO_POI_CATALOG.filter(place=>place.city?.replace(/市$/,'')===city.replace(/市$/,'')));
    const nearGcj: [number, number] | undefined =
      Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : undefined;
    const effectiveKw = keyword.trim() || (category === 'HOTEL' ? '酒店' : '餐厅');
    const realPlaces = await searchRealPlaces(city, effectiveKw, { category, nearGcj });
    if (realPlaces.length > 0) return realPlaces;
    return this.searchPlaces(city, effectiveKw, category);
  }

  public async weather(adcode: string): Promise<Weather> {
    await sleep(140);
    const cityMap: Record<string, string> = {
      '530100': '昆明',
      '532901': '大理',
      '330100': '杭州',
    };
    const today = getLocalIsoDate();
    return {
      city: cityMap[adcode] ?? '目标城市',
      adcode,
      reportTime: new Date().toISOString().slice(0, 16).replace('T', ' '),
      source: '高德天气（演示仿真）',
      limitation: '仅覆盖未来 3–4 日实况预报。',
      forecasts: [0, 1, 2].map((i) => ({
        date: addDays(today, i),
        dayWeather: i === 1 ? '多云' : '晴',
        nightWeather: '晴',
        dayTemp: String(19 - i),
        nightTemp: String(8 - i),
      })),
    };
  }

  public async route(
    origin: string,
    destination: string,
    mode: TransportMode = 'DRIVING',
    _city?: string,
    _destinationCity?: string,
  ): Promise<Route> {
    if (this.faultConfig.routeUnavailableMode) {
      await sleep(160);
      throw new ApiError(502, 'ROUTE_UNAVAILABLE', '（演示触发）路径规划未能返回该路段有效方案，请稍后重试或更换交通方式。');
    }

    // 优先使用 OSRM 真实道路网规划（自动完成 GCJ-02 <-> WGS-84 双向纠偏）
    const realRoute = await fetchRealRoute(origin, destination, mode);
    if (realRoute) {
      return realRoute;
    }

    await sleep(180);
    const [lng1, lat1] = origin.split(',').map(Number);
    const [lng2, lat2] = destination.split(',').map(Number);
    const dx = (lng2 - lng1) * 111000 * Math.cos(((lat1 + lat2) * Math.PI) / 360);
    const dy = (lat2 - lat1) * 111000;
    const straight = Math.max(300, Math.round(Math.hypot(dx, dy)));
    const distanceMeters = Math.round(straight * 1.24);
    const speedMps =
      mode === 'WALKING' ? 1.25 : mode === 'BICYCLING' ? 3.8 : mode === 'TRANSIT' ? 6.2 : 9.5;
    const durationSeconds = Math.max(120, Math.round(distanceMeters / speedMps));
    const midLng = ((lng1 + lng2) / 2 + (lat2 - lat1) * 0.08).toFixed(4);
    const midLat = ((lat1 + lat2) / 2 - (lng2 - lng1) * 0.08).toFixed(4);
    return {
      mode,
      distanceMeters,
      durationSeconds,
      polylines: [`${lng1},${lat1};${midLng},${midLat};${lng2},${lat2}`],
      source: 'ROUTE_ESTIMATE',
    };
  }

  public async searchNotes(keyword: string, _page = 1): Promise<NoteHit[]> {
    await sleep(160);
    return [
      { id: 'note-demo-1', title: `${keyword} 3 天慢游不绕路实测攻略`, url: 'https://www.xiaohongshu.com/explore/demo-1' },
    ];
  }

  public async readNote(input: string): Promise<Note> {
    await sleep(160);
    return {
      id: 'note-demo-read',
      title: '演示攻略正文',
      text: input,
      url: input.startsWith('http') ? input : null,
      imageUrls: [],
      source: 'DEMO',
    };
  }

  public async resourceStatus(): Promise<Capability[]> {
    await sleep(100);
    return [
      { name: 'AMAP', configured: true, message: '演示模式已模拟高德 POI 与路径能力（正式接入请在 Java 后端配置高德 Web 服务 Key）' },
      { name: 'XIAOHONGSHU', configured: false, message: '演示模式未配置小红书搜索登录态，公开分享链接与正文粘贴可用' },
    ];
  }

  public async modelStatus(): Promise<Capability[]> {
    await sleep(100);
    return [
      { name: 'TEXT', configured: true, message: '演示模式模拟文本规划模型已配置（尚未执行主动探测）' },
      { name: 'TOOLS', configured: true, message: '演示模式模拟工具调用能力已配置（尚未执行主动探测）' },
      { name: 'VISION', configured: true, message: '演示模式模拟图文多模态理解能力已配置（尚未执行主动探测）' },
    ];
  }

  public async probeResource(input: ResourceProbeRequest): Promise<ProbeResult> {
    await sleep(420);
    if (input.capability === 'AMAP') {
      return {
        capability: 'AMAP',
        configured: true,
        success: true,
        code: 'OK',
        message: `演示探测通过：已验证 ${input.city || '昆明'} POI 与路线仿真响应（真实联调请切换至真实接口模式）。`,
        durationMillis: 318,
        details: { city: input.city || '昆明', mode: 'demo' },
      };
    }
    return {
      capability: 'XIAOHONGSHU',
      configured: Boolean(input.noteInput),
      success: Boolean(input.noteInput),
      code: input.noteInput ? 'OK' : 'NOT_CONFIGURED',
      message: input.noteInput
        ? '演示探测通过：公开分享链接解析链路模拟可用。'
        : '未配置小红书搜索 Cookie，仅支持提供公开笔记链接或直接粘贴攻略正文。',
      durationMillis: 265,
      details: { mode: 'demo' },
    };
  }

  public async probeModel(input: ModelProbeRequest): Promise<ProbeResult> {
    await sleep(380);
    return {
      capability: input.capability,
      configured: true,
      success: true,
      code: 'OK',
      message: `演示探测通过：${input.capability} 能力仿真正常（真实模型验证请切换至真实接口模式）。`,
      durationMillis: 294,
      details: { mode: 'demo' },
    };
  }

  public async getTripGraph(tripId: string): Promise<TripGraph> {
    await sleep(120);
    const trip = this.trips.get(tripId);
    if (!trip) throw new ApiError(404, 'TRIP_NOT_FOUND', '未找到行程');
    const nodes: TripGraph['nodes'] = [
      { id: trip.id, type: 'TRIP', label: trip.plan.title, data: { version: trip.version, city: trip.plan.city } },
    ];
    const edges: TripGraph['edges'] = [];

    trip.plan.days.forEach((day, idx) => {
      const dayNodeId = `day-${day.date}`;
      nodes.push({
        id: dayNodeId,
        type: 'DAY',
        label: `第 ${idx + 1} 天 · ${day.city ?? trip.plan.city}`,
        data: { date: day.date, title: day.title },
      });
      edges.push({ id: `e-${trip.id}-${dayNodeId}`, source: trip.id, target: dayNodeId, type: 'HAS_DAY', data: {} });

      day.stops.forEach((stop, sIdx) => {
        nodes.push({
          id: stop.id,
          type: 'STOP',
          label: stop.name,
          data: { arrivalTime: stop.arrivalTime, stayMinutes: stop.stayMinutes, index: sIdx + 1 },
        });
        edges.push({ id: `e-${dayNodeId}-${stop.id}`, source: dayNodeId, target: stop.id, type: 'VISITS', data: {} });
      });

      if (day.hotel) {
        const hId = `hotel-${day.date}-${day.hotel.place.id}`;
        nodes.push({
          id: hId,
          type: 'HOTEL',
          label: day.hotel.place.name,
          data: { estimatedCost: day.hotel.estimatedCost },
        });
        edges.push({ id: `e-${dayNodeId}-${hId}`, source: dayNodeId, target: hId, type: 'STAYS_AT', data: {} });
      }

      (day.mealPlans ?? []).forEach((meal, mIdx) => {
        const mId = `meal-${day.date}-${meal.type}-${mIdx}`;
        nodes.push({
          id: mId,
          type: 'MEAL',
          label: meal.place.name,
          data: { mealType: meal.type, estimatedCost: meal.estimatedCost },
        });
        edges.push({ id: `e-${dayNodeId}-${mId}`, source: dayNodeId, target: mId, type: 'DINES_AT', data: {} });
      });
    });

    return { tripId: trip.id, version: trip.version, nodes, edges };
  }

  public async downloadTripPdf(tripId: string): Promise<Blob> {
    await sleep(160);
    const trip = this.trips.get(tripId);
    if (!trip) throw new ApiError(404, 'TRIP_NOT_FOUND', '未找到行程');
    // 返回可读文本摘要以配合演示模式导出下载（真实模式返回后端 application/pdf 真实 PDF）
    const lines = [
      `旅图 Agent 行程单（演示模式导出）`,
      `====================================`,
      `行程名称：${trip.plan.title}`,
      `城市：${(trip.plan.cities ?? [trip.plan.city]).join(' → ')}`,
      `日期：${trip.plan.startDate} 至 ${trip.plan.endDate}`,
      `版本：v${trip.version}`,
      `预算上限：${trip.plan.budgetSpecified === false ? '未设预算上限' : `¥${trip.plan.budget}`}`,
      `预计估算总额：¥${trip.plan.estimatedCost}（估算）`,
      ``,
      ...trip.plan.days.flatMap((d, idx) => [
        `第 ${idx + 1} 天（${d.date} · ${d.city ?? trip.plan.city}）${d.title ?? ''}`,
        ...d.stops.map((s, si) => `  ${si + 1}. [${s.arrivalTime ?? '待定'}] ${s.name}（停留 ${s.stayMinutes} 分钟）`),
        d.hotel ? `  住宿推荐（未预订）：${d.hotel.place.name}（约 ¥${d.hotel.estimatedCost}）` : '  住宿：当日未安排',
        ...(d.mealPlans ?? []).map((m) => `  餐饮（${m.type}）：${m.place.name}（约 ¥${m.estimatedCost}）`),
        ``,
      ]),
    ];
    return new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  }
}

export const demoEngine = new DemoTravelEngine();
