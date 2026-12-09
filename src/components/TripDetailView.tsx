import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRightLeft,
  ArrowUp,
  BedDouble,
  BookHeart,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudSun,
  Crosshair,
  Download,
  ExternalLink,
  GripVertical,
  MapPin,
  Network,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  RefreshCw,
  Save,
  Sparkles,
  Star,
  Trash2,
  Utensils,
  Wallet,
} from 'lucide-react';
import {
  ApiError,
  PlanEditError,
  addPlace,
  attachRoute,
  diffPlans,
  getRouteQuery,
  markRouteUnavailable,
  moveVisit,
  normalizePlan,
  pendingRouteQueries,
  removeVisit,
  reorderVisits,
  resizeDates,
  shiftPlanDates,
  renamePlan,
  setDayCity,
  setBudgetItems,
  setBudgetLimit,
  updateHospitality,
  removeHospitality,
  setRouteMode,
  setVisitTiming,
  setHospitality,
  validateSchedule,
  type NormalizedPlan,
  type Place,
  type Plan,
  type RouteLeg,
  type Suggestion,
  type TransportMode,
  type Trip,
  type Visit,
} from '../sdk/index.js';
import type { DataMode } from '../config/env.js';
import type { TravelApiClient } from '../services/travelService.js';
import {
  BUDGET_CATEGORY_LABELS,
  formatCurrency,
  formatDateWithWeekday,
  formatDistance,
  formatDuration,
  formatStayMinutes,
  getTripAutoCover,
  MEAL_TYPE_LABELS,
  TRANSPORT_LABELS,
} from '../utils/format.js';
import {
  formatCheckInTime,
  getTripCheckIns,
  type SpotCheckIn,
} from '../utils/checkins.js';
import { getTripMemory, getTripMemoryOverview } from '../utils/tripMemories.js';
import { CoverPickerModal } from './CoverPickerModal.js';
import { SceneryImage } from './SceneryImage.js';
import { SpotCheckInModal } from './SpotCheckInModal.js';
import { TripGraphModal } from './TripGraphModal.js';
import {
  findPlaceInPlan,
  TripMap,
  type DuplicatePlaceMatch,
  type MapStyleKind,
} from './TripMap.js';
import { TripSummaryModal } from './TripSummaryModal.js';
import {AddPlaceModal, type PlaceUse} from './AddPlaceModal.js';
import type {HospitalityOptions,HospitalityTarget} from '../sdk/index.js';
import {TripDurationEditor} from './TripDurationEditor.js';
import {BudgetOverview} from './BudgetOverview.js';
import {TripBasicsEditor,type TripBasicsPatch} from './TripBasicsEditor.js';
import {BudgetItemsEditor} from './BudgetItemsEditor.js';
import {BudgetLimitEditor} from './BudgetLimitEditor.js';
import {HospitalityEditModal} from './HospitalityEditModal.js';
import {TripPreferencesEditor} from './TripPreferencesEditor.js';
import {updatePlanPreferences} from '../utils/tripPreferences.js';

type DetailTab = 'schedule' | 'hospitality' | 'budget_weather' | 'sources';

interface TripDetailViewProps {
  trip?: Trip | null;
  unsavedPlan?: Plan | null;
  api: TravelApiClient;
  dataMode: DataMode;
  pendingSuggestions?: Suggestion[];
  onBack: () => void;
  backLabel?: string;
  onTripUpdated: (trip: Trip) => void;
  onSaveUnsavedPlan?: (plan: Plan) => Promise<void>;
  onStartAiAdjust: (trip: Trip) => void;
  onOpenSuggestion: (tripId: string, suggestionId: string) => void;
  onDeleteTrip?: (trip: Trip) => Promise<void>;
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
  onDirtyChange?: (dirty:boolean)=>void;
  onSavingChange?: (saving:boolean)=>void;
}

export function TripDetailView({
  trip,
  unsavedPlan,
  api,
  dataMode,
  pendingSuggestions = [],
  onBack,
  backLabel = '返回行程画廊',
  onTripUpdated,
  onSaveUnsavedPlan,
  onStartAiAdjust,
  onOpenSuggestion,
  onDeleteTrip,
  onNotify,
  onDirtyChange,
  onSavingChange,
}: TripDetailViewProps) {
  const isUnsavedPreview = !trip && Boolean(unsavedPlan);

  const sourcePlan = useMemo<NormalizedPlan | null>(() => {
    if (trip) return normalizePlan(trip.plan);
    if (unsavedPlan) return normalizePlan(unsavedPlan);
    return null;
  }, [trip, unsavedPlan]);

  const [editMode, setEditMode] = useState(false);
  const [draftPlan, setDraftPlan] = useState<NormalizedPlan | null>(sourcePlan);
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // 409 版本冲突保护态：保留草稿，绝不自动覆盖
  const [conflictState, setConflictState] = useState<{
    message: string;
    latestTrip: Trip | null;
    loadingLatest: boolean;
  } | null>(null);

  const [activeDayIndex, setActiveDayIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<DetailTab>('schedule');
  const [selectedMapKey, setSelectedMapKey] = useState<string | null>(null);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [mapStyle, setMapStyle] = useState<MapStyleKind>('light');
  const [pickMode, setPickMode] = useState(false);

  const [showGraphModal, setShowGraphModal] = useState(false);
  const [showCoverModal, setShowCoverModal] = useState(false);
  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [checkInStop, setCheckInStop] = useState<Visit | null>(null);
  const [checkInRevision, setCheckInRevision] = useState(0);
  const [showCandidates, setShowCandidates] = useState(false);
  const [recomputingRoutes, setRecomputingRoutes] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [draggedVisitId, setDraggedVisitId] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [activeEditor,setActiveEditor]=useState<'basics'|'budget'|'budgetLimit'|'preferences'|null>(null);
  const [editingHospitality,setEditingHospitality]=useState<{date:string;target:HospitalityTarget}|null>(null);
  const [addingPlace,setAddingPlace]=useState<{place:Place;date:string;options:{arrivalTime:string|null;stayMinutes:number;notes?:string;forceDuplicate?:boolean}}|null>(null);
  const editGeneration=useRef(0);
  const routeRequests=useRef(0);
  const draftRef=useRef(draftPlan);
  const commitDraft=(plan:NormalizedPlan|null)=>{draftRef.current=plan;setDraftPlan(plan);};
  useEffect(()=>()=>{editGeneration.current++;},[]);
  useEffect(()=>()=>onSavingChange?.(false),[onSavingChange]);
  const hasOpenEditor=Boolean(activeEditor||editingHospitality||addingPlace);
  useEffect(()=>{onDirtyChange?.(isDirty||hasOpenEditor);return ()=>onDirtyChange?.(false);},[isDirty,hasOpenEditor,onDirtyChange]);
  useEffect(()=>{
    if(!isDirty&&!hasOpenEditor)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[isDirty,hasOpenEditor]);

  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const tripKey = trip ? `${trip.id}:${trip.version}` : unsavedPlan ? `unsaved:${unsavedPlan.title}` : 'none';
  useEffect(() => {
    editGeneration.current++;
    commitDraft(sourcePlan);
    setIsDirty(false);
    setEditMode(false);
    setEditError(null);
    setConflictState(null);
    setActiveDayIndex(0);
    setSelectedMapKey(null);
    setPickMode(false);
    setAddingPlace(null);
    setActiveEditor(null);setEditingHospitality(null);
  }, [tripKey, sourcePlan]);

  const activePlan = draftPlan ?? sourcePlan;
  const activeDay = activePlan?.days[Math.min(activeDayIndex, (activePlan?.days.length ?? 1) - 1)] ?? null;
  const editingDay=activePlan?.days.find(day=>day.date===editingHospitality?.date);
  const editingStay=editingHospitality?.target.kind==='HOTEL'?editingDay?.hotel:editingDay?.mealPlans.find(meal=>meal.type===editingHospitality?.target.mealType);
  const editingNotes=editingHospitality?.target.kind==='HOTEL'?editingDay?.hotel?.note:editingDay?.mealPlans.find(meal=>meal.type===editingHospitality?.target.mealType)?.description;

  const tripCheckIns = useMemo<Record<string, SpotCheckIn>>(() => {
    void checkInRevision;
    if (!trip) return {};
    return getTripCheckIns(trip.id);
  }, [trip, checkInRevision]);

  const tripMemoryOverview = useMemo(() => {
    void checkInRevision;
    if (!trip) return null;
    return getTripMemoryOverview(trip.id);
  }, [trip, checkInRevision]);

  const tripSummaryRecord = useMemo(() => {
    void checkInRevision;
    if (!trip) return null;
    return getTripMemory(trip.id).summary ?? null;
  }, [trip, checkInRevision]);

  const dayCheckedCount = useMemo(() => {
    if (!activeDay || !trip) return 0;
    return activeDay.stops.filter((s) => Boolean(tripCheckIns[s.id])).length;
  }, [activeDay, trip, tripCheckIns]);

  const dayWeather = useMemo(() => {
    if (!activePlan || !activeDay) return null;
    const city = activeDay.city ?? activePlan.city;
    const group = activePlan.weather.find((w) => w.city === city);
    return group?.forecasts.find((f) => f.date === activeDay.date) ?? null;
  }, [activePlan, activeDay]);

  const scheduleValidation = useMemo(() => {
    if (!activePlan) return null;
    try {
      return validateSchedule(activePlan);
    } catch {
      return null;
    }
  }, [activePlan]);

  const dayIssues = useMemo(
    () => (scheduleValidation && activeDay ? scheduleValidation.issues.filter((i) => i.date === activeDay.date) : []),
    [scheduleValidation, activeDay],
  );
  const dayUnverified = useMemo(
    () => (scheduleValidation && activeDay ? scheduleValidation.unverified.filter((u) => u.date === activeDay.date) : []),
    [scheduleValidation, activeDay],
  );

  const handleSelectFromMap = (key: string | null) => {
    setSelectedMapKey(key);
    if (!key) return;
    if (!rightPanelOpen) setRightPanelOpen(true);
    if (key === 'hotel' || key.startsWith('meal:')) {
      setActiveTab('hospitality');
    } else if (key.startsWith('stop:')) {
      setActiveTab('schedule');
      window.setTimeout(() => {
        itemRefs.current[key]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 90);
    }
  };

  const refreshPendingRoutes = async (basePlan: NormalizedPlan) => {
    const generation=editGeneration.current;
    let current = basePlan;
    const queries = pendingRouteQueries(current);
    if (queries.length === 0) return current;

    routeRequests.current++;
    setRecomputingRoutes(true);
    try {
      for (const query of queries) {
        if(generation!==editGeneration.current)return draftRef.current??current;
        try {
          const routeRes = await api.route(
            query.origin,
            query.destination,
            query.mode,
            query.city,
            query.destinationCity,
          );
          if(generation!==editGeneration.current)return draftRef.current??current;
          current = attachRoute(current, query, routeRes);
        } catch (err: unknown) {
          if(generation!==editGeneration.current)return draftRef.current??current;
          const msg = err instanceof Error ? err.message : '路线查询失败，暂时不可用';
          current = markRouteUnavailable(current, query, msg);
        }
      }
      if(generation===editGeneration.current)commitDraft(current);
      return current;
    } finally {
      routeRequests.current--;
      setRecomputingRoutes(routeRequests.current>0);
    }
  };

  const applyPlanEdit = async (
    mutator: (plan: NormalizedPlan) => NormalizedPlan,
    autoRequeryRoutes = true,
  ) => {
    if (!activePlan) return false;
    if(saving){setEditError('正在保存，请稍后再编辑');return false;}
    setEditError(null);
    try {
      const next = mutator(activePlan);
      editGeneration.current++;
      commitDraft(next);
      setIsDirty(true);
      if (!isUnsavedPreview) setEditMode(true);
      if (autoRequeryRoutes) {
        await refreshPendingRoutes(next);
      }
      return true;
    } catch (err: unknown) {
      if (err instanceof PlanEditError) setEditError(err.message);
      else setEditError(err instanceof Error ? err.message : '编辑操作未能完成');
      return false;
    }
  };

  const handleJumpToExistingPlace = (match: DuplicatePlaceMatch) => {
    setActiveDayIndex(match.dayIndex);
    setSelectedMapKey(match.key);
    setActiveTab(match.kind === 'stop' ? 'schedule' : 'hospitality');
    setRightPanelOpen(true);
    onNotify(
      `「${match.name}」已在第 ${match.dayNumber} 天计划内${match.stopIndex ? `（第 ${match.stopIndex} 站）` : ''}，已为您定位`,
      'info',
    );
  };

  const handleResizeDates=async(endDate:string,startDate=activePlan?.startDate)=>{
    if(!activePlan||saving)return false;
    const shifted=startDate&&startDate!==activePlan.startDate?shiftPlanDates(activePlan,startDate):activePlan;
    let change=resizeDates(shifted,shifted.startDate,endDate);
    if(!change.ok){
      const dates=change.removedDays.map(day=>day.date).join('、');
      if(!window.confirm(`缩短行程将移除 ${dates} 的日程、食宿和相关日期费用（${change.removedBudgetItems.length} 项明细）。其余日期安排保留。是否继续？`))return false;
      change=resizeDates(shifted,shifted.startDate,endDate,{confirmRemoval:true});
    }
    if(!change.ok)return false;
    const next=change.plan;
    const ok=await applyPlanEdit(()=>next,false);
    if(ok){setActiveDayIndex(index=>Math.min(index,next.days.length-1));setSelectedMapKey(null);setPickMode(false);setAddingPlace(null);onNotify(`已调整为 ${next.days.length} 天，请保存更改`,'success');}
    return ok;
  };
  const handleBasicsEdit=async(patch:TripBasicsPatch)=>{
    if(!activePlan||saving)return false;
    let next=renamePlan(activePlan,patch.title);
    for(const item of patch.cities){
      let change=setDayCity(next,item.date,item.city);
      if(!change.ok){
        if(!window.confirm(`${item.date} 从${change.oldCity}改为${change.newCity}，与当天已有景点、食宿或日期费用冲突。确定清空当天这些安排后更换城市吗？取消后可先将景点移到原城市的其他日期。`))return false;
        change=setDayCity(next,item.date,item.city,{clearExisting:true});
      }
      if(change.ok)next=change.plan;
    }
    const ok=await applyPlanEdit(()=>next,false);if(ok){setSelectedMapKey(null);onNotify('行程名称和每日城市已应用，请保存更改','success');}return ok;
  };

  const handleAddPlace = (
    place: Place,
    options: { arrivalTime: string | null; stayMinutes: number; notes?: string; forceDuplicate?: boolean },
  ) => {
    if (!activeDay || !activePlan) return;
    setAddingPlace({place,date:activeDay.date,options});
  };
  const confirmAddPlace=async(kind:PlaceUse,hospitality:Omit<HospitalityOptions,'kind'>)=>{
    if(!addingPlace||!activePlan)return false;
    const {place,date,options}=addingPlace;
    const targetDay=activePlan.days.find(day=>day.date===date);
    if(!targetDay)return false;
    if(kind!=='ATTRACTION'){
      const next=setHospitality(activePlan,date,place,{...hospitality,kind,notes:options.notes});
      const ok=await applyPlanEdit(()=>next,false);
      if(ok){setActiveDayIndex(activePlan.days.indexOf(targetDay));setSelectedMapKey(kind==='HOTEL'?'hotel':`meal:${hospitality.mealType}`);setActiveTab('hospitality');setRightPanelOpen(true);onNotify('食宿已加入草稿，请保存更改','success');}
      return ok;
    }
    if (!options.forceDuplicate) {
      const existing = findPlaceInPlan(activePlan.days, {
        id: place.id,
        name: place.name,
        city: place.city || targetDay.city || activePlan.city,
        longitude: place.longitude,
        latitude: place.latitude,
      });
      if (existing) {
        handleJumpToExistingPlace(existing);
        return true;
      }
    }
    const visitId = `visit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const ok=await applyPlanEdit((plan) =>
      addPlace(plan, date, place, {
        id: visitId,
        arrivalTime: options.arrivalTime,
        stayMinutes: options.stayMinutes,
        notes: options.notes,
      }),
    );
    if(ok){
      setSelectedMapKey(`stop:${visitId}`);
      setActiveTab('schedule');
      setRightPanelOpen(true);
      onNotify(`已将「${place.name}」加入草稿，请保存更改`, 'success');
    }
    return ok;
  };

  const handleRemoveStop = (visitId: string) => {
    void applyPlanEdit((plan) => removeVisit(plan, visitId));
  };

  const handleMoveStopOrder = (index: number, delta: -1 | 1) => {
    if (!activeDay) return;
    const target = index + delta;
    if (target < 0 || target >= activeDay.stops.length) return;
    const ids = activeDay.stops.map((s) => s.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    void applyPlanEdit((plan) => reorderVisits(plan, activeDay.date, ids));
  };

  const handleDropStop = (targetVisitId: string) => {
    if (!draggedVisitId || !activeDay || draggedVisitId === targetVisitId) {
      setDraggedVisitId(null);
      return;
    }
    const ids = activeDay.stops.map((s) => s.id);
    const fromIdx = ids.indexOf(draggedVisitId);
    const toIdx = ids.indexOf(targetVisitId);
    if (fromIdx < 0 || toIdx < 0) {
      setDraggedVisitId(null);
      return;
    }
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, draggedVisitId);
    setDraggedVisitId(null);
    void applyPlanEdit((plan) => reorderVisits(plan, activeDay.date, ids));
  };

  const handleMoveAcrossDay = (visitId: string, targetDate: string) => {
    if (!activePlan) return;
    const targetDay = activePlan.days.find((d) => d.date === targetDate);
    if (!targetDay) return;
    void applyPlanEdit((plan) =>
      moveVisit(plan, visitId, targetDate, targetDay.stops.length, { arrivalTime: null }),
    );
    onNotify(`已跨天移至 ${targetDate}（已清空原到达时刻以便核对）`, 'info');
  };

  const handleTimingChange = (visitId: string, patch: { arrivalTime?: string | null; stayMinutes?: number }) => {
    void applyPlanEdit((plan) => setVisitTiming(plan, visitId, patch), false);
  };

  const handleChangeRouteMode = async (leg: RouteLeg, newMode: TransportMode) => {
    if (!activeDay || !activePlan || saving) return;
    try {
      const updated = setRouteMode(activePlan, activeDay.date, leg.fromVisitId, leg.toVisitId, newMode);
      editGeneration.current++;
      commitDraft(updated);
      setIsDirty(true);
      await refreshPendingRoutes(updated);
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : '切换交通方式失败');
    }
  };

  const handleRetrySingleRoute = async (leg: RouteLeg) => {
    if (!activeDay || !activePlan || saving) return;
    const generation=++editGeneration.current;
    routeRequests.current++;
    setRecomputingRoutes(true);
    try {
      const query = getRouteQuery(activePlan, activeDay.date, leg.fromVisitId, leg.toVisitId, leg.mode);
      try {
        const res = await api.route(query.origin, query.destination, query.mode, query.city, query.destinationCity);
        if(generation!==editGeneration.current)return;
        const next = attachRoute(activePlan, query, res);
        commitDraft(next);
        setIsDirty(true);
        onNotify('路段路线已更新', 'success');
      } catch (err: unknown) {
        if(generation!==editGeneration.current)return;
        const msg = err instanceof Error ? err.message : '路线查询失败';
        const next = markRouteUnavailable(activePlan, query, msg);
        commitDraft(next);
        setIsDirty(true);
        onNotify(msg, 'error');
      }
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : '无法构建路线查询');
    } finally {
      routeRequests.current--;
      setRecomputingRoutes(routeRequests.current>0);
    }
  };

  const handleSave = async () => {
    if (!activePlan) return;
    if(recomputingRoutes||saving)return;
    if (scheduleValidation?.hasErrors) {
      setEditError('当前日程存在时间倒序或停留重叠冲突，请先修正标红项再保存。');
      return;
    }

    setSaving(true);
    onSavingChange?.(true);
    setEditError(null);
    setConflictState(null);

    try {
      if (isUnsavedPreview && onSaveUnsavedPlan) {
        await onSaveUnsavedPlan(activePlan);
        setIsDirty(false);
        return;
      }
      if (!trip) return;
      const saved = await api.updateTrip(trip.id, trip.version, activePlan);
      setIsDirty(false);
      setEditMode(false);
      onTripUpdated(saved);
      onNotify(`行程已保存（版本更新至 v${saved.version}）`, 'success');
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictState({
          message: err.message,
          latestTrip: null,
          loadingLatest: false,
        });
      } else {
        setEditError(err instanceof Error ? err.message : '保存行程失败，请稍后重试');
      }
    } finally {
      setSaving(false);
      onSavingChange?.(false);
    }
  };

  const handleFetchLatestForConflict = async () => {
    if (!trip || !conflictState) return;
    setConflictState({ ...conflictState, loadingLatest: true });
    try {
      const latest = await api.getTrip(trip.id);
      setConflictState({ ...conflictState, latestTrip: latest, loadingLatest: false });
    } catch (err: unknown) {
      setConflictState({ ...conflictState, loadingLatest: false });
      onNotify(err instanceof Error ? err.message : '拉取最新版本失败', 'error');
    }
  };

  const handleDiscardDraftAndAdoptLatest = () => {
    if (!conflictState?.latestTrip) return;
    const latest = conflictState.latestTrip;
    setConflictState(null);
    setIsDirty(false);
    setEditMode(false);
    onTripUpdated(latest);
    onNotify(`已刷新为最新正式版本 v${latest.version}`, 'info');
  };

  const handleExportPdf = async () => {
    if (!trip) return;
    setExportingPdf(true);
    try {
      const blob = await api.downloadTripPdf(trip.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const ext = blob.type.includes('pdf') ? 'pdf' : 'txt';
      a.download = `${trip.plan.title}_v${trip.version}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(
        ext === 'pdf' ? '中文行程 PDF 已开始下载' : '行程摘要已开始下载',
        'success',
      );
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : '导出 PDF 失败', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const conflictDiff = useMemo(() => {
    if (!conflictState?.latestTrip || !draftPlan) return null;
    try {
      return diffPlans(conflictState.latestTrip.plan, draftPlan);
    } catch {
      return null;
    }
  }, [conflictState?.latestTrip, draftPlan]);

  if (!activePlan || !activeDay) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-[#6E6E73] p-8">
        <p className="text-sm">未找到行程数据</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 px-5 py-2.5 rounded-full bg-[#1D1D1F] text-white text-sm font-medium cursor-pointer"
        >
          {backLabel}
        </button>
      </div>
    );
  }

  const dayNumPadded = String(activeDayIndex + 1).padStart(2, '0');
  const dayDateInfo = formatDateWithWeekday(activeDay.date);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#ECEEF2]">
      {activeEditor==='basics'&&<TripBasicsEditor plan={activePlan} onApply={handleBasicsEdit} onClose={()=>setActiveEditor(null)} />}
      {activeEditor==='budget'&&<BudgetItemsEditor plan={activePlan} onApply={async items=>{const next=setBudgetItems(activePlan,items);return applyPlanEdit(()=>next,false);}} onClose={()=>setActiveEditor(null)} />}
      {activeEditor==='budgetLimit'&&<BudgetLimitEditor plan={activePlan} onApply={budget=>applyPlanEdit(plan=>setBudgetLimit(plan,budget),false)} onClose={()=>setActiveEditor(null)} />}
      {activeEditor==='preferences'&&<div className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"><div role="dialog" aria-modal="true" aria-label="编辑出行偏好" className="spatial-glass rounded-3xl p-5 w-full max-w-md max-h-[90vh] overflow-y-auto"><TripPreferencesEditor plan={activePlan} disabled={saving} onApply={patch=>applyPlanEdit(plan=>updatePlanPreferences(plan,patch),false)} /><button type="button" className="mt-4 text-sm text-[#0071E3]" onClick={()=>setActiveEditor(null)}>关闭偏好编辑</button></div></div>}
      {editingHospitality&&editingStay&&<HospitalityEditModal date={editingHospitality.date} kind={editingHospitality.target.kind} mealType={editingHospitality.target.mealType} name={editingStay.place.name} estimatedCost={editingStay.estimatedCost} notes={editingNotes}
        onSave={patch=>{const next=updateHospitality(activePlan,editingHospitality.date,editingHospitality.target,patch);return applyPlanEdit(()=>next,false);}}
        onRemove={async()=>{const next=removeHospitality(activePlan,editingHospitality.date,editingHospitality.target);const ok=await applyPlanEdit(()=>next,false);if(ok)setSelectedMapKey(null);return ok;}}
        onClose={()=>setEditingHospitality(null)} />}
      {addingPlace&&<AddPlaceModal place={addingPlace.place} date={addingPlace.date}
        hotelName={activePlan.days.find(day=>day.date===addingPlace.date)?.hotel?.place.name}
        mealNames={Object.fromEntries((activePlan.days.find(day=>day.date===addingPlace.date)?.mealPlans??[]).map(meal=>[meal.type,meal.place.name]))}
        onConfirm={confirmAddPlace} onClose={()=>setAddingPlace(null)} />}
      {/* 1. 全视口沉浸式真实中文可滑动地图背景 */}
      <div className="absolute inset-0">
        <TripMap
          day={activeDay}
          allDays={activePlan.days}
          dayNumber={activeDayIndex + 1}
          cityName={activeDay.city ?? activePlan.city}
          selectedKey={selectedMapKey}
          onSelect={handleSelectFromMap}
          api={api}
          dataMode={dataMode}
          mapStyle={mapStyle}
          onChangeMapStyle={setMapStyle}
          pickMode={pickMode}
          onTogglePickMode={setPickMode}
          rightPanelOpen={rightPanelOpen}
          onAddPlaceFromMap={handleAddPlace}
          onJumpToExisting={handleJumpToExistingPlace}
          checkIns={tripCheckIns}
          onOpenCheckIn={trip ? (stop) => setCheckInStop(stop) : undefined}
          onFocusInSheet={(key) => {
            setRightPanelOpen(true);
            handleSelectFromMap(key);
          }}
        />
      </div>

      {/* 2. 顶部 macOS 悬浮毛玻璃双岛工作栏 */}
      <header className="absolute top-4 left-5 right-5 z-30 flex flex-wrap items-center justify-between gap-3 pointer-events-none">
        {/* 左岛：返回画廊 + 行程标题与元信息 */}
        <div className="pointer-events-auto spatial-glass rounded-full pl-2 pr-5 py-1.5 flex items-center gap-3 max-w-[calc(100vw-2.5rem)] lg:max-w-[560px]">
          <button
            type="button"
            onClick={onBack}
            disabled={saving}
            className="w-8 h-8 rounded-full bg-black/[0.05] hover:bg-black/[0.1] flex items-center justify-center text-[#1D1D1F] transition-colors shrink-0 cursor-pointer"
            title={backLabel}
            aria-label={backLabel}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold text-[#1D1D1F] truncate">
                {activePlan.title}
              </h1>
              {(editMode||isUnsavedPreview)&&<button type="button" aria-label="编辑行程名称与城市" disabled={saving} onClick={()=>setActiveEditor('basics')} className="text-[#0071E3] p-1 shrink-0"><Pencil className="w-3.5 h-3.5" /></button>}
              {trip && (
                <span className="text-[11px] text-[#6E6E73] tabular-nums shrink-0">
                  v{trip.version}
                </span>
              )}
              {isDirty && (
                <span className="text-[11px] font-semibold text-amber-700 shrink-0">
                  · 未保存
                </span>
              )}
            </div>
            <div className="text-[11px] text-[#6E6E73] tabular-nums truncate">
              {activePlan.cities.join(' → ')} · {activePlan.startDate} – {activePlan.endDate} · 估算{' '}
              {formatCurrency(activePlan.estimatedCost)}
            </div>
          </div>
        </div>

        {/* 右岛：主要工作流操作按钮 */}
        <div className="pointer-events-auto spatial-glass rounded-full px-2 py-1.5 flex items-center gap-1.5">
          {isUnsavedPreview ? (
            <button
              type="button"
              disabled={saving || recomputingRoutes}
              onClick={handleSave}
              className="px-4 py-1.5 rounded-full bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? '保存中…' : '保存为正式行程'}
            </button>
          ) : (
            <>
              {editMode || isDirty ? (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      if(saving)return;
                      if(isDirty&&!window.confirm('放弃尚未保存的修改？'))return;
                      editGeneration.current++;
                      commitDraft(sourcePlan);
                      setIsDirty(false);
                      setEditMode(false);
                      setEditError(null);
                      setConflictState(null);
                    }}
                    className="px-3 py-1.5 rounded-full hover:bg-black/6 text-[#1D1D1F] text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                  >
                    放弃
                  </button>
                  <button
                    type="button"
                    disabled={saving || recomputingRoutes || !isDirty}
                    onClick={handleSave}
                    className="px-4 py-1.5 rounded-full bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-45 text-white text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? '保存中…' : '保存更改'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditMode(true);
                      setRightPanelOpen(true);
                      setActiveTab('schedule');
                    }}
                    className="px-3.5 py-1.5 rounded-full hover:bg-black/6 text-[#1D1D1F] text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    编辑
                  </button>
                  {trip && (
                    <button
                      type="button"
                      onClick={() => onStartAiAdjust(trip)}
                      className="px-3.5 py-1.5 rounded-full bg-[#0071E3] hover:bg-[#0077ED] text-white text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      AI 调整
                    </button>
                  )}
                  {trip && (
                    <button
                      type="button"
                      onClick={() => setShowSummaryModal(true)}
                      title="行程总结"
                      className="px-3 py-1.5 rounded-full hover:bg-black/6 text-[#1D1D1F] text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <BookHeart
                        className={`w-3.5 h-3.5 ${
                          tripSummaryRecord?.summary ? 'text-amber-600' : 'text-[#1D1D1F]'
                        }`}
                      />
                      行程总结
                    </button>
                  )}
                  {trip && (
                    <button
                      type="button"
                      onClick={() => setShowCoverModal(true)}
                      title="上传照片自定义行程封面"
                      className="hidden sm:flex px-3 py-1.5 rounded-full hover:bg-black/6 text-[#1D1D1F] text-xs font-medium items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      封面
                    </button>
                  )}
                  {trip && (
                    <button
                      type="button"
                      onClick={() => setShowGraphModal(true)}
                      title="行程关系图"
                      className="hidden sm:flex px-3 py-1.5 rounded-full hover:bg-black/6 text-[#1D1D1F] text-xs font-medium items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Network className="w-3.5 h-3.5" />
                      关系图
                    </button>
                  )}
                  {trip && (
                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={handleExportPdf}
                      title="导出行程单"
                      className="hidden sm:flex px-3 py-1.5 rounded-full hover:bg-black/6 disabled:opacity-50 text-[#1D1D1F] text-xs font-medium items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {exportingPdf ? '导出中' : 'PDF'}
                    </button>
                  )}
                </>
              )}
            </>
          )}

          <div className="h-4 w-px bg-black/10 mx-0.5" />

          <button
            type="button"
            onClick={() => setRightPanelOpen((v) => !v)}
            title={rightPanelOpen ? '收起右侧行程面板（查看全屏地图）' : '展开行程面板'}
            className="w-8 h-8 rounded-full hover:bg-black/6 flex items-center justify-center text-[#1D1D1F] transition-colors cursor-pointer"
          >
            {rightPanelOpen ? (
              <PanelRightClose className="w-4 h-4" />
            ) : (
              <PanelRightOpen className="w-4 h-4" />
            )}
          </button>
        </div>
      </header>

      {/* 3. 右侧 macOS 悬浮毛玻璃行程工作面板（可折叠） */}
      <aside
        className={`absolute top-[74px] right-4 sm:right-5 bottom-20 lg:bottom-5 w-[calc(100vw-2rem)] sm:w-[416px] xl:w-[444px] z-20 spatial-glass rounded-[28px] flex flex-col overflow-hidden transition-all duration-300 ease-out ${
          rightPanelOpen
            ? 'translate-x-0 opacity-100'
            : 'translate-x-[calc(100%+32px)] opacity-0 pointer-events-none'
        }`}
      >
        {/* 面板顶栏：大号编辑部天数序号 + 天气 + 分段标签 */}
        <div className="px-5 pt-5 pb-3.5 border-b border-black/[0.06] shrink-0 space-y-3.5">
          {activePlan.warnings.length>0&&<div role="status" className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 max-h-40 overflow-y-auto">
            <strong>行程提醒与待确认项</strong>
            <ul className="list-disc pl-4 mt-1 space-y-1">{activePlan.warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul>
          </div>}
          {/* 待保存 / 待确认建议 / 409冲突浮条 */}
          {trip && pendingSuggestions.length > 0 && (
            <div className="rounded-2xl bg-[#0071E3]/10 border border-[#0071E3]/20 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-[#1D1D1F]">
                有 <strong>{pendingSuggestions.length}</strong> 份待确认 AI 调整建议
              </span>
              <button
                type="button"
                onClick={() => onOpenSuggestion(trip.id, pendingSuggestions[0].id)}
                className="text-[#0071E3] font-semibold hover:underline cursor-pointer shrink-0"
              >
                去对比 →
              </button>
            </div>
          )}

          {conflictState && (
            <div className="rounded-2xl bg-red-50/95 border border-red-200 p-3.5 space-y-2.5 text-xs text-red-800">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">409 版本冲突 · 已保留本地草稿</div>
                  <p className="mt-0.5 leading-relaxed">{conflictState.message}</p>
                </div>
              </div>
              {conflictState.latestTrip && conflictDiff && (
                <div className="bg-white/90 rounded-xl px-3 py-2 text-[11px] text-[#1D1D1F]">
                  远端 v{conflictState.latestTrip.version} 与本地草稿差异：字段 {conflictDiff.fields.length} 项 · 日程{' '}
                  {conflictDiff.days.length} 天 · 景点 {conflictDiff.visits.length} 处
                </div>
              )}
              <div className="flex items-center gap-2">
                {!conflictState.latestTrip ? (
                  <button
                    type="button"
                    disabled={conflictState.loadingLatest}
                    onClick={handleFetchLatestForConflict}
                    className="px-3 py-1.5 rounded-xl bg-white border border-red-300 font-medium text-red-700 hover:bg-red-100/50 cursor-pointer"
                  >
                    {conflictState.loadingLatest ? '拉取中…' : '拉取最新版本对比'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleDiscardDraftAndAdoptLatest}
                    className="px-3 py-1.5 rounded-xl bg-red-600 text-white font-medium hover:bg-red-700 cursor-pointer"
                  >
                    采用远端 v{conflictState.latestTrip.version}（放弃草稿）
                  </button>
                )}
              </div>
            </div>
          )}

          {editError && (
            <div className="rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700 flex items-center justify-between gap-2">
              <span>{editError}</span>
              <button
                type="button"
                onClick={() => setEditError(null)}
                className="underline shrink-0 cursor-pointer"
              >
                关闭
              </button>
            </div>
          )}

          {/* 当日画报级标题头 */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-baseline gap-3 min-w-0">
              <span className="text-3xl font-semibold tracking-tighter text-[#1D1D1F] tabular-nums leading-none">
                {dayNumPadded}
              </span>
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-[#1D1D1F] truncate">
                  {activeDay.title || `第 ${activeDayIndex + 1} 天`}
                </h2>
                <div className="text-xs text-[#6E6E73] mt-0.5 tabular-nums flex items-center gap-1.5">
                  <span>{activeDay.city ?? activePlan.city}</span>
                  <span>·</span>
                  <span>
                    {dayDateInfo.short} {dayDateInfo.weekday}
                  </span>
                  <span>·</span>
                  <span>{activeDay.stops.length} 站</span>
                  {dayCheckedCount > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-emerald-700 font-medium">
                        已打卡 {dayCheckedCount} 处
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {dayWeather ? (
              <div className="text-right shrink-0 tabular-nums">
                <div className="text-xs font-semibold text-[#1D1D1F]">{dayWeather.dayWeather}</div>
                <div className="text-[11px] text-[#6E6E73]">
                  {dayWeather.nightTemp}° / {dayWeather.dayTemp}°C
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-[#86868B] shrink-0">天气未知</div>
            )}
          </div>

          {/* macOS 苹果分段控件 */}
          <div className="grid grid-cols-4 bg-black/[0.05] p-1 rounded-2xl">
            {(
              [
                { id: 'schedule', label: '日程' },
                { id: 'hospitality', label: '食宿' },
                { id: 'budget_weather', label: '预算天数' },
                { id: 'sources', label: '来源' },
              ] as Array<{ id: DetailTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-1.5 rounded-xl text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-white text-[#1D1D1F] shadow-xs'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* 内部独立滚动工作区 */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* TAB 1：日程时间线 */}
          {activeTab === 'schedule' && (
            <>
              {activeDay.transferDay && (
                <div className="rounded-2xl bg-[#0071E3]/[0.07] border border-[#0071E3]/15 px-3.5 py-3 text-xs text-[#1D1D1F] flex items-start gap-2.5">
                  <ArrowRightLeft className="w-4 h-4 text-[#0071E3] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">换城日交通衔接</div>
                    <p className="text-[#6E6E73] mt-0.5 leading-relaxed">
                      {activeDay.transferInfo || `当日换城至 ${activeDay.city ?? activePlan.city}`}
                    </p>
                  </div>
                </div>
              )}

              {recomputingRoutes && (
                <div className="flex items-center gap-2 text-xs text-[#0071E3] px-1">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  正在根据最新顺序重新查询路线折线与耗时…
                </div>
              )}

              {(dayIssues.length > 0 || dayUnverified.length > 0) && (
                <div className="space-y-1.5">
                  {dayIssues.map((issue, idx) => (
                    <div
                      key={`${issue.code}-${idx}`}
                      className={`rounded-2xl px-3.5 py-2.5 text-xs flex items-start gap-2 border ${
                        issue.severity === 'ERROR'
                          ? 'bg-red-50/90 border-red-200 text-red-700'
                          : 'bg-amber-50/90 border-amber-200 text-amber-800'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{issue.message}</span>
                    </div>
                  ))}
                  {dayUnverified.length > 0 && (
                    <div className="rounded-2xl px-3.5 py-2 text-[11px] bg-black/[0.04] text-[#6E6E73]">
                      未核实提醒（{dayUnverified.length}）：{dayUnverified[0].message}
                    </div>
                  )}
                </div>
              )}

              {activeDay.stops.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-black/15 py-10 px-5 text-center bg-white/50">
                  <MapPin className="w-7 h-7 text-[#86868B] mx-auto mb-2 stroke-[1.5]" />
                  <p className="text-sm font-semibold text-[#1D1D1F]">暂无景点</p>
                  <div className="mt-4 flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPickMode(true)}
                      className="px-3.5 py-2 rounded-full bg-[#0071E3] text-white text-xs font-medium cursor-pointer"
                    >
                      地图加点
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const input = document.getElementById('trip-map-search-input') as HTMLInputElement | null;
                        input?.focus();
                      }}
                      className="px-3.5 py-2 rounded-full bg-white border border-black/10 text-[#1D1D1F] text-xs font-medium cursor-pointer"
                    >
                      搜索地点
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 pb-4">
                  {activeDay.stops.map((stop, idx) => {
                    const mapKey = `stop:${stop.id}`;
                    const isSelected = selectedMapKey === mapKey;
                    const nextStop = activeDay.stops[idx + 1];
                    const leg = nextStop
                      ? activeDay.routes.find(
                          (r) => r.fromVisitId === stop.id && r.toVisitId === nextStop.id,
                        )
                      : undefined;

                    const checkIn = trip ? tripCheckIns[stop.id] ?? null : null;

                    return (
                      <div key={stop.id} className="space-y-2">
                        <div
                          ref={(el) => {
                            itemRefs.current[mapKey] = el;
                          }}
                          draggable={editMode}
                          onDragStart={() => setDraggedVisitId(stop.id)}
                          onDragOver={(e) => {
                            if (editMode) e.preventDefault();
                          }}
                          onDrop={() => handleDropStop(stop.id)}
                          onClick={() => setSelectedMapKey(mapKey)}
                          className={`rounded-2xl p-3.5 transition-all cursor-pointer border ${
                            isSelected
                              ? 'bg-white border-[#0071E3] shadow-md'
                              : 'bg-white/75 border-black/[0.06] hover:bg-white hover:border-black/15'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <div className="flex flex-col items-center gap-1 pt-0.5 shrink-0">
                              <span
                                className={`relative w-6 h-6 rounded-full text-xs font-semibold flex items-center justify-center tabular-nums transition-colors ${
                                  isSelected
                                    ? 'bg-[#0071E3] text-white'
                                    : checkIn
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-[#1D1D1F] text-white'
                                }`}
                              >
                                {idx + 1}
                                {checkIn && (
                                  <span
                                    className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-500 text-white border border-white flex items-center justify-center"
                                    title="已打卡"
                                  >
                                    <Check className="w-2 h-2 stroke-[3]" />
                                  </span>
                                )}
                              </span>
                              {editMode && (
                                <GripVertical className="w-3.5 h-3.5 text-[#86868B] cursor-grab" />
                              )}
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="flex items-start justify-between gap-2.5">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <h3 className="text-sm font-semibold text-[#1D1D1F] leading-snug">
                                      {stop.name}
                                    </h3>
                                    {checkIn && (
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-[10px] font-medium text-emerald-700 shrink-0">
                                        <CheckCircle2 className="w-2.5 h-2.5" />
                                        已打卡
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-[#6E6E73] mt-0.5 tabular-nums">
                                    {stop.arrivalTime ? `${stop.arrivalTime} 到达` : '未设到达时刻'} · 停留{' '}
                                    {formatStayMinutes(stop.stayMinutes)}
                                  </div>
                                </div>

                                {(checkIn?.photos?.[0] || stop.imageUrls?.[0]) && (
                                  <SceneryImage
                                    src={checkIn?.photos?.[0] || stop.imageUrls[0]}
                                    alt={stop.name}
                                    className="w-16 h-12 rounded-xl shrink-0 border border-black/6"
                                  />
                                )}
                              </div>

                              {stop.address && (
                                <p className="text-[11px] text-[#86868B] mt-1.5 truncate">
                                  {stop.address}
                                </p>
                              )}
                              {stop.notes && (
                                <p className="text-xs text-[#1D1D1F]/80 mt-1.5 leading-relaxed">
                                  {stop.notes}
                                </p>
                              )}

                              {/* 景点打卡足迹与实拍照片条（不影响原计划，未打卡景点可自由留空） */}
                              {trip && !editMode && (
                                <div
                                  className="mt-2.5 pt-2 border-t border-black/[0.05] space-y-2"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {checkIn ? (
                                    <>
                                      {checkIn.photos.length > 0 && (
                                        <div className="flex items-center gap-1.5">
                                          {checkIn.photos.slice(0, 4).map((photo, pIdx) => (
                                            <button
                                              key={`${stop.id}-p-${pIdx}`}
                                              type="button"
                                              onClick={() => setCheckInStop(stop)}
                                              className="w-11 h-9 rounded-lg overflow-hidden border border-black/8 shrink-0 cursor-pointer hover:opacity-90 transition-opacity"
                                              title="打卡相册"
                                            >
                                              <img
                                                src={photo}
                                                alt={`${stop.name} 实拍 ${pIdx + 1}`}
                                                className="w-full h-full object-cover"
                                              />
                                            </button>
                                          ))}
                                          {checkIn.photos.length > 4 && (
                                            <button
                                              type="button"
                                              onClick={() => setCheckInStop(stop)}
                                              className="w-11 h-9 rounded-lg bg-[#F5F5F7] text-[11px] font-medium text-[#6E6E73] flex items-center justify-center cursor-pointer"
                                            >
                                              +{checkIn.photos.length - 4}
                                            </button>
                                          )}
                                        </div>
                                      )}
                                      {checkIn.note && (
                                        <p className="text-[11px] text-emerald-900/90 bg-emerald-50/70 rounded-xl px-2.5 py-1.5 leading-relaxed">
                                          {checkIn.note}
                                        </p>
                                      )}
                                      <div className="flex items-center justify-between gap-2 text-[11px]">
                                        <span className="text-[#86868B] tabular-nums">
                                          打卡于 {formatCheckInTime(checkIn.checkedInAt)}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => setCheckInStop(stop)}
                                          className="text-emerald-700 hover:underline font-medium flex items-center gap-1 cursor-pointer"
                                        >
                                          <Camera className="w-3 h-3" />
                                          照片与随记
                                        </button>
                                      </div>
                                    </>
                                  ) : (
                                    <div className="flex items-center justify-end">
                                      <button
                                        type="button"
                                        onClick={() => setCheckInStop(stop)}
                                        className="px-2.5 py-1 rounded-full bg-black/[0.045] hover:bg-[#0071E3]/10 text-[#6E6E73] hover:text-[#0071E3] text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer"
                                      >
                                        <Camera className="w-3 h-3" />
                                        打卡留念
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}

                              {editMode && (
                                <div
                                  className="mt-3 pt-2.5 border-t border-black/6 space-y-2"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="grid grid-cols-2 gap-2">
                                    <label className="text-[11px] text-[#6E6E73]">
                                      到达时刻
                                      <input
                                        type="time"
                                        value={stop.arrivalTime ?? ''}
                                        onChange={(e) =>
                                          handleTimingChange(stop.id, {
                                            arrivalTime: e.target.value || null,
                                          })
                                        }
                                        className="mt-1 w-full h-8 bg-[#F5F5F7] border border-black/10 rounded-xl px-2.5 py-1 text-xs leading-normal text-[#1D1D1F] tabular-nums"
                                      />
                                    </label>
                                    <label className="text-[11px] text-[#6E6E73]">
                                      停留（分钟）
                                      <input
                                        type="number"
                                        min={15}
                                        max={720}
                                        step={15}
                                        value={stop.stayMinutes}
                                        onChange={(e) =>
                                          handleTimingChange(stop.id, {
                                            stayMinutes: Math.max(1, Number(e.target.value) || 60),
                                          })
                                        }
                                        className="mt-1 w-full h-8 bg-[#F5F5F7] border border-black/10 rounded-xl px-2.5 py-1 text-xs leading-normal text-[#1D1D1F] tabular-nums"
                                      />
                                    </label>
                                  </div>

                                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={idx === 0}
                                        onClick={() => handleMoveStopOrder(idx, -1)}
                                        className="p-1.5 rounded-lg bg-[#F5F5F7] hover:bg-black/8 disabled:opacity-30 text-[#1D1D1F] cursor-pointer"
                                        title="上移"
                                      >
                                        <ArrowUp className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={idx === activeDay.stops.length - 1}
                                        onClick={() => handleMoveStopOrder(idx, 1)}
                                        className="p-1.5 rounded-lg bg-[#F5F5F7] hover:bg-black/8 disabled:opacity-30 text-[#1D1D1F] cursor-pointer"
                                        title="下移"
                                      >
                                        <ArrowDown className="w-3.5 h-3.5" />
                                      </button>
                                      {activePlan.days.length > 1 && (
                                        <select
                                          aria-label="跨天移动"
                                          value=""
                                          onChange={(e) => {
                                            if (e.target.value) handleMoveAcrossDay(stop.id, e.target.value);
                                          }}
                                          className="h-8 px-2.5 py-1 rounded-lg bg-[#F5F5F7] text-xs leading-normal text-[#1D1D1F] border border-black/8 cursor-pointer"
                                        >
                                          <option value="">移至其他天…</option>
                                          {activePlan.days
                                            .filter((d) => d.date !== activeDay.date)
                                            .map((d) => (
                                              <option key={d.date} value={d.date}>
                                                移至 {d.date}（{d.city ?? activePlan.city}）
                                              </option>
                                            ))}
                                        </select>
                                      )}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveStop(stop.id)}
                                      className="px-2 py-1 rounded-lg text-[11px] text-red-600 hover:bg-red-50 flex items-center gap-1 cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      移除
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* 相邻景点交通连接线 */}
                        {nextStop && (
                          <div className="ml-6 pl-4 border-l-2 border-[#0071E3]/25 py-0.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E6E73]">
                            <div className="flex items-center gap-1.5 tabular-nums">
                              {leg && leg.status === 'AVAILABLE' ? (
                                <>
                                  <span className="font-medium text-[#1D1D1F]">
                                    {TRANSPORT_LABELS[leg.mode]}
                                  </span>
                                  <span>·</span>
                                  <span>{formatDistance(leg.distanceMeters)}</span>
                                  <span>·</span>
                                  <span>约 {formatDuration(leg.durationSeconds)}</span>
                                </>
                              ) : leg && leg.status === 'UNAVAILABLE' ? (
                                <span className="text-red-600">
                                  路线不可用（{leg.message || '未查询成功'}）
                                </span>
                              ) : (
                                <span className="text-amber-700">路线待重新查询</span>
                              )}
                            </div>

                            {leg && (
                              <div className="flex items-center gap-1.5">
                                <select
                                  aria-label="切换交通方式"
                                  value={leg.mode}
                                  onChange={(e) =>
                                    handleChangeRouteMode(leg, e.target.value as TransportMode)
                                  }
                                  className="bg-white/90 border border-black/10 rounded-full px-2.5 py-1 text-xs leading-normal text-[#1D1D1F] cursor-pointer"
                                >
                                  {(Object.keys(TRANSPORT_LABELS) as TransportMode[]).map((m) => (
                                    <option key={m} value={m}>
                                      {TRANSPORT_LABELS[m]}
                                    </option>
                                  ))}
                                </select>
                                {leg.status !== 'AVAILABLE' && (
                                  <button
                                    type="button"
                                    disabled={recomputingRoutes}
                                    onClick={() => handleRetrySingleRoute(leg)}
                                    className="text-[#0071E3] font-medium hover:underline cursor-pointer"
                                  >
                                    重查
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 行程整体回顾与总结入口（独立于计划路线，同步点亮首页足迹地图） */}
              {trip && !editMode && (
                <div className="mt-4 rounded-2xl bg-white/85 border border-black/[0.06] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#1D1D1F]">
                      <BookHeart className="w-4 h-4 text-amber-600" />
                      <span>整趟旅程回顾与总结</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowSummaryModal(true)}
                      className="text-xs font-medium text-[#0071E3] hover:underline cursor-pointer"
                    >
                      {tripSummaryRecord?.summary ? '编辑总结' : '写下总结'}
                    </button>
                  </div>

                  {tripSummaryRecord?.summary ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-[11px] text-[#6E6E73] tabular-nums">
                        {tripSummaryRecord.mood && (
                          <span className="font-medium text-amber-700">
                            {tripSummaryRecord.mood}
                          </span>
                        )}
                        {tripSummaryRecord.rating && tripSummaryRecord.rating > 0 ? (
                          <span className="inline-flex items-center gap-0.5 text-amber-600">
                            <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                            {tripSummaryRecord.rating}.0
                          </span>
                        ) : null}
                        <span>· 已打卡 {tripMemoryOverview?.checkedInCount ?? 0} 处</span>
                      </div>
                      <p className="text-xs text-[#1D1D1F]/85 leading-relaxed line-clamp-3">
                        {tripSummaryRecord.summary}
                      </p>
                      {tripSummaryRecord.photos.length > 0 && (
                        <div className="flex items-center gap-1.5 pt-0.5">
                          {tripSummaryRecord.photos.slice(0, 4).map((photo: string, pIdx: number) => (
                            <img
                              key={pIdx}
                              src={photo}
                              alt="旅程回忆"
                              className="w-11 h-11 rounded-xl object-cover border border-black/[0.06]"
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              )}
            </>
          )}

          {/* TAB 2：住宿与三餐 */}
          {activeTab === 'hospitality' && (
            <div className="space-y-5 pb-4">
              {(editMode||isUnsavedPreview)&&<p className="text-xs text-[#6E6E73]">已选食宿可直接编辑金额、备注或移除，应用后保存更改。</p>}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#1D1D1F] flex items-center gap-1.5">
                    <BedDouble className="w-4 h-4 text-[#0071E3]" />
                    当日已选住宿
                  </span>
                  <span className="text-[#6E6E73]">推荐估算 · 未预订</span>
                </div>

                {activeDay.hotel ? (
                  <div
                    onClick={() => setSelectedMapKey('hotel')}
                    className={`rounded-2xl p-4 border transition-all cursor-pointer ${
                      selectedMapKey === 'hotel'
                        ? 'bg-white border-[#0071E3] shadow-md'
                        : 'bg-white/75 border-black/[0.06] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#1D1D1F]">
                          {activeDay.hotel.place.name}
                        </div>
                        <div className="text-[11px] text-[#6E6E73] mt-0.5">
                          {activeDay.hotel.place.address || activeDay.city}
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-sm font-semibold text-[#1D1D1F]">
                          {formatCurrency(activeDay.hotel.estimatedCost)}
                        </div>
                        <div className="text-[10px] text-[#86868B]">
                          {activeDay.hotel.priceRange || '估算/晚'}
                        </div>
                      </div>
                    </div>
                    {activeDay.hotel.note && (
                      <p className="text-xs text-[#1D1D1F]/80 mt-2 leading-relaxed">
                        {activeDay.hotel.note}
                      </p>
                    )}
                    {(editMode||isUnsavedPreview)&&<button type="button" aria-label="编辑当日住宿" disabled={saving} onClick={event=>{event.stopPropagation();setEditingHospitality({date:activeDay.date,target:{kind:'HOTEL'}});}} className="text-xs text-[#0071E3] mt-3">编辑／移除住宿</button>}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white/60 border border-black/[0.06] p-4 text-xs text-[#6E6E73]">
                    {activeDay.accommodation || '当日未安排住宿'}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#1D1D1F] flex items-center gap-1.5">
                    <Utensils className="w-4 h-4 text-[#B45309]" />
                    当日已选三餐
                  </span>
                  <span className="text-[#6E6E73]">人民币估算</span>
                </div>

                {(['breakfast', 'lunch', 'dinner'] as const).map((mealType) => {
                  const meal = activeDay.mealPlans.find((m) => m.type === mealType);
                  const mapKey = `meal:${mealType}`;
                  return (
                    <div
                      key={mealType}
                      onClick={() => meal && setSelectedMapKey(mapKey)}
                      className={`rounded-2xl p-3.5 border transition-all ${
                        meal ? 'cursor-pointer' : ''
                      } ${
                        selectedMapKey === mapKey
                          ? 'bg-white border-[#0071E3] shadow-md'
                          : 'bg-white/75 border-black/[0.06] hover:bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium text-[#6E6E73]">
                            {MEAL_TYPE_LABELS[mealType]}
                          </div>
                          {meal ? (
                            <>
                              <div className="text-sm font-semibold text-[#1D1D1F] mt-0.5">
                                {meal.place.name}
                              </div>
                              {meal.description && (
                                <p className="text-xs text-[#6E6E73] mt-1">{meal.description}</p>
                              )}
                            </>
                          ) : (
                            <div className="text-xs text-[#86868B] mt-0.5">
                              暂未安排{MEAL_TYPE_LABELS[mealType]}
                            </div>
                          )}
                        </div>
                        {meal && (
                          <div className="text-xs font-semibold text-[#1D1D1F] tabular-nums shrink-0">
                            {formatCurrency(meal.estimatedCost)}
                          </div>
                        )}
                      </div>
                      {meal&&(editMode||isUnsavedPreview)&&<button type="button" aria-label={`编辑${MEAL_TYPE_LABELS[mealType]}`} disabled={saving} onClick={event=>{event.stopPropagation();setEditingHospitality({date:activeDay.date,target:{kind:'FOOD',mealType}});}} className="text-xs text-[#0071E3] mt-3">编辑／移除{MEAL_TYPE_LABELS[mealType]}</button>}
                    </div>
                  );
                })}
              </div>

              {(activeDay.hotels.length > 0 || activeDay.meals.length > 0) && (
                <div className="pt-2 border-t border-black/8">
                  <button
                    type="button"
                    onClick={() => setShowCandidates((v) => !v)}
                    className="w-full flex items-center justify-between text-[11px] font-medium text-[#6E6E73] hover:text-[#1D1D1F] cursor-pointer"
                  >
                    <span>
                      周边参考候选（非已选：{activeDay.hotels.length} 宿 · {activeDay.meals.length} 餐）
                    </span>
                    {showCandidates ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                  {showCandidates && (
                    <div className="mt-2.5 space-y-1.5 text-xs">
                      {activeDay.hotels.map((h) => (
                        <div key={h.id} className="rounded-xl bg-white/70 px-3 py-2">
                          <div className="font-medium text-[#1D1D1F]">备选住宿 · {h.name}</div>
                          <div className="text-[11px] text-[#6E6E73]">{h.address || h.city}</div>
                        </div>
                      ))}
                      {activeDay.meals.map((m) => (
                        <div key={m.id} className="rounded-xl bg-white/70 px-3 py-2">
                          <div className="font-medium text-[#1D1D1F]">备选餐饮 · {m.name}</div>
                          <div className="text-[11px] text-[#6E6E73]">{m.address || m.city}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3：预算与天气 */}
          {activeTab === 'budget_weather' && (
            <div className="space-y-5 pb-4">
              {(editMode||isUnsavedPreview)&&<TripDurationEditor key={`${activePlan.startDate}:${activePlan.endDate}`} plan={activePlan} disabled={saving} onApply={handleResizeDates} />}
              {(editMode||isUnsavedPreview)&&<div className="flex flex-wrap gap-2"><button type="button" disabled={saving} onClick={()=>setActiveEditor('basics')} className="rounded-full border border-black/10 px-3 py-2 text-xs text-[#0071E3]">编辑名称与城市</button><button type="button" disabled={saving} onClick={()=>setActiveEditor('preferences')} className="rounded-full border border-black/10 px-3 py-2 text-xs text-[#0071E3]">编辑出行偏好</button><button type="button" disabled={saving} onClick={()=>setActiveEditor('budgetLimit')} className="rounded-full border border-black/10 px-3 py-2 text-xs text-[#0071E3]">编辑预算上限</button><button type="button" disabled={saving} onClick={()=>setActiveEditor('budget')} className="rounded-full border border-black/10 px-3 py-2 text-xs text-[#0071E3]">编辑费用明细</button></div>}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#1D1D1F] flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-[#0071E3]" />
                  费用估算与预算上限
                </div>
                <BudgetOverview plan={activePlan} />

                {activePlan.budgetItems.length > 0 && (
                  <div className="rounded-2xl bg-white/80 border border-black/[0.06] divide-y divide-black/[0.05]">
                    {activePlan.budgetItems.map((item, idx) => (
                      <div
                        key={`${item.name}-${idx}`}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[#1D1D1F] truncate">{item.name}</div>
                          <div className="text-[11px] text-[#86868B] tabular-nums">
                            {BUDGET_CATEGORY_LABELS[item.category]} · {item.date ?? '全程共用'}
                          </div>
                        </div>
                        <div className="font-semibold text-[#1D1D1F] tabular-nums shrink-0">
                          {formatCurrency(item.estimatedAmount)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2.5 pt-2 border-t border-black/8">
                <div className="text-xs font-semibold text-[#1D1D1F] flex items-center gap-1.5">
                  <CloudSun className="w-4 h-4 text-[#0071E3]" />
                  各日天气预报
                </div>
                <div className="space-y-2">
                  {activePlan.days.map((d, idx) => {
                    const c = d.city ?? activePlan.city;
                    const group = activePlan.weather.find((w) => w.city === c);
                    const fc = group?.forecasts.find((f) => f.date === d.date);
                    return (
                      <div
                        key={d.date}
                        className="rounded-2xl bg-white/80 border border-black/[0.06] px-3.5 py-2.5 flex items-center justify-between text-xs tabular-nums"
                      >
                        <div>
                          <span className="font-semibold text-[#1D1D1F]">D{idx + 1} · {c}</span>
                          <span className="text-[#6E6E73] ml-2">{d.date}</span>
                        </div>
                        {fc ? (
                          <span className="text-[#1D1D1F]">
                            {fc.dayWeather} · {fc.nightTemp}°~{fc.dayTemp}°C
                          </span>
                        ) : (
                          <span className="text-[#86868B]">未知（超出预报期）</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4：来源与提醒 */}
          {activeTab === 'sources' && (
            <div className="space-y-4 pb-4 text-xs">
              {activePlan.summary && (
                <div className="rounded-2xl bg-white/80 border border-black/[0.06] p-3.5 leading-relaxed text-[#1D1D1F]/85">
                  {activePlan.summary}
                </div>
              )}

              <div className="space-y-2">
                <div className="font-semibold text-[#1D1D1F]">出行提醒（{activePlan.warnings.length}）</div>
                {activePlan.warnings.map((w, i) => (
                  <div key={i} className="rounded-xl bg-white/75 border border-black/[0.06] px-3.5 py-2.5 leading-relaxed text-[#1D1D1F]">
                    {w}
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <div className="font-semibold text-[#1D1D1F]">资料来源（{activePlan.sources.length}）</div>
                {activePlan.sources.map((src, i) => (
                  <div
                    key={`${src.title}-${i}`}
                    className="rounded-xl bg-white/75 border border-black/[0.06] px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#1D1D1F] truncate">{src.title}</div>
                      <div className="text-[11px] text-[#86868B] truncate">
                        {src.url ?? '正文来源（无外部链接）'}
                      </div>
                    </div>
                    {src.url && (
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#0071E3] hover:underline flex items-center gap-0.5 shrink-0"
                      >
                        打开 <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>

              {trip && onDeleteTrip && (
                <div className="pt-3 border-t border-black/8 flex items-center justify-between">
                  <span className="text-[#6E6E73]">移除此行程及关联建议</span>
                  {!confirmingDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(true)}
                      className="px-3 py-1.5 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      删除行程
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmingDelete(false)}
                        className="px-2.5 py-1.5 rounded-xl bg-black/6 text-[#1D1D1F] cursor-pointer"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteTrip(trip)}
                        className="px-3 py-1.5 rounded-xl bg-red-600 text-white font-medium cursor-pointer flex items-center gap-1"
                      >
                        <Check className="w-3 h-3" /> 确认
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* 4. 底部 macOS 悬浮日期与地图操作 Dock */}
      <div
        className={`fixed bottom-5 z-30 spatial-glass rounded-full p-1.5 flex items-center gap-1.5 max-w-[calc(100vw-2rem)] overflow-x-auto transition-all duration-300 ${
          rightPanelOpen
            ? 'left-1/2 -translate-x-1/2 lg:left-[calc((100vw-464px)/2)]'
            : 'left-1/2 -translate-x-1/2'
        }`}
      >
        {/* 日期胶囊切换 */}
        <div className="flex items-center gap-1">
          {activePlan.days.map((day, idx) => {
            const isActive = idx === activeDayIndex;
            const dInfo = formatDateWithWeekday(day.date);
            return (
              <button
                key={day.date}
                type="button"
                onClick={() => {
                  setActiveDayIndex(idx);
                  setSelectedMapKey(null);
                }}
                className={`px-3.5 py-2 rounded-full text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-[#1D1D1F] text-white shadow-sm'
                    : 'text-[#1D1D1F] hover:bg-black/[0.06]'
                }`}
              >
                <span className="tabular-nums font-semibold">D{idx + 1}</span>
                <span className="opacity-70 tabular-nums hidden sm:inline">{dInfo.short}</span>
                <span>{day.city ?? activePlan.city}</span>
                {day.transferDay && (
                  <span className={isActive ? 'text-sky-300' : 'text-[#0071E3]'}>· 换城</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="h-5 w-px bg-black/10 mx-1 shrink-0" />

        {/* 直接在地图上落点添加节点按钮 */}
        <button
          type="button"
          onClick={() => setPickMode((v) => !v)}
          className={`px-3.5 py-2 rounded-full text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all cursor-pointer ${
            pickMode
              ? 'bg-[#0071E3] text-white shadow-sm'
              : 'bg-black/[0.05] hover:bg-black/[0.09] text-[#1D1D1F]'
          }`}
        >
          <Crosshair className="w-3.5 h-3.5" />
          {pickMode ? '地图加点中' : '地图加点'}
        </button>
      </div>

      {/* 行程关系图弹窗 */}
      {showGraphModal && trip && (
        <TripGraphModal
          tripId={trip.id}
          tripTitle={trip.plan.title}
          api={api}
          onClose={() => setShowGraphModal(false)}
        />
      )}

      {/* 自定义行程封面照片弹窗 */}
      {showCoverModal && trip && (
        <CoverPickerModal
          tripId={trip.id}
          city={activePlan.city}
          title={activePlan.title}
          currentAutoPhotoUrl={getTripAutoCover({ id: trip.id })}
          onClose={() => setShowCoverModal(false)}
          onChanged={(msg) => {
            setCheckInRevision((v) => v + 1);
            onNotify(msg, 'success');
          }}
        />
      )}

      {/* 单个景点打卡与实拍相册弹窗（独立于行程计划，未打卡不影响路线） */}
      {checkInStop && trip && (
        <SpotCheckInModal
          tripId={trip.id}
          tripTitle={activePlan.title}
          stop={checkInStop}
          dayNumber={activeDayIndex + 1}
          dateLabel={`${dayDateInfo.short} ${dayDateInfo.weekday}`}
          existing={tripCheckIns[checkInStop.id] ?? null}
          onClose={() => setCheckInStop(null)}
          onChanged={(msg) => {
            setCheckInRevision((v) => v + 1);
            onNotify(msg, 'success');
          }}
        />
      )}

      {/* 整趟旅程总结与回忆弹窗（同步更新首页足迹地图悬停概要） */}
      {showSummaryModal && trip && (
        <TripSummaryModal
          tripId={trip.id}
          plan={activePlan}
          onClose={() => setShowSummaryModal(false)}
          onSaved={(msg) => {
            setCheckInRevision((v) => v + 1);
            onNotify(msg, 'success');
          }}
        />
      )}
    </div>
  );
}
