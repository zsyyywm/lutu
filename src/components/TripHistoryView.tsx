import { useLayoutEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, Calendar, MapPin, RefreshCw, Search } from 'lucide-react';
import type { TripSummary } from '../sdk/index.js';
import { daysBetween, getTripAutoCover, getTripExplicitCover } from '../utils/format.js';
import { SceneryImage } from './SceneryImage.js';
import {TripCompletionButton,type TripCompletionFeedback} from './TripCompletionButton.js';

interface TripHistoryViewProps extends TripCompletionFeedback {
  trips: TripSummary[];
  loading: boolean;
  error: string | null;
  query: string;
  scrollTop: number;
  selectedTripId: string | null;
  onQueryChange: (query: string) => void;
  onScrollPositionChange: (top: number) => void;
  onOpenTrip: (id: string) => void;
  onRefresh: () => void;
  onBack: () => void;
}

export function TripHistoryView({ trips, loading, error, query, scrollTop, selectedTripId,
  onQueryChange, onScrollPositionChange, onOpenTrip, onRefresh, onBack,onMemoryUpdated,onNotify }: TripHistoryViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const visible = trips.filter(trip => `${trip.title} ${trip.city} ${(trip.cities ?? []).join(' ')}`
    .toLowerCase().includes(query.trim().toLowerCase()));

  // Restore the list's own scroll container after returning from a detail view.
  useLayoutEffect(() => {
    if (!loading && scrollRef.current) scrollRef.current.scrollTop = scrollTop;
  }, [loading, scrollTop]);

  return (
    <div ref={scrollRef} data-testid="trip-history-scroll" className="h-full overflow-y-auto bg-[#F5F5F7] dark:bg-[#0D0F14]"
      onScroll={event => { if (!loading) onScrollPositionChange(event.currentTarget.scrollTop); }}>
      <div className="max-w-5xl mx-auto px-5 sm:px-10 pt-8 md:pt-28 pb-12 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button type="button" onClick={onBack} aria-label="返回行程画廊"
              className="p-2.5 rounded-full bg-white dark:bg-[#171B24] border border-black/10 dark:border-white/10 cursor-pointer">
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h1 className="text-2xl font-semibold">历史行程</h1>
            <span className="text-sm text-[#6E6E73] dark:text-[#A1A1AA]">{trips.length} 份</span>
          </div>
          <button type="button" onClick={onRefresh} disabled={loading}
            className="px-4 py-2 rounded-full bg-white dark:bg-[#171B24] border border-black/10 dark:border-white/10 text-sm flex items-center gap-2 cursor-pointer disabled:opacity-50">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />刷新
          </button>
        </div>
        <div className="flex items-center gap-3 rounded-2xl bg-white dark:bg-[#171B24] border border-black/10 dark:border-white/10 px-4">
          <Search className="w-4 h-4 text-[#6E6E73] dark:text-[#A1A1AA] shrink-0" />
          <input type="search" aria-label="搜索历史行程" placeholder="搜索行程或城市" value={query}
            onChange={event => onQueryChange(event.target.value)}
            className="w-full h-12 bg-transparent text-sm outline-none placeholder:text-[#86868B] dark:placeholder:text-[#A1A1AA]" />
        </div>
        {error && <p role="alert" className="rounded-2xl p-4 bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300">{error}</p>}
        {loading ? <p className="py-12 text-center text-[#6E6E73] dark:text-[#A1A1AA]">正在加载行程…</p> : (
          <ul aria-label="历史行程列表" className="space-y-3">
            {visible.map(trip => (
              <li key={trip.id} className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                <button type="button" onClick={() => onOpenTrip(trip.id)} aria-label={`查看行程：${trip.title}`}
                  aria-current={selectedTripId === trip.id ? 'true' : undefined}
                  className={`min-w-0 w-full flex-1 rounded-2xl p-3 sm:p-4 flex items-center gap-4 text-left border cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[#0071E3] ${
                    selectedTripId === trip.id
                      ? 'bg-blue-50 border-[#0071E3]/50 dark:bg-blue-500/10 dark:border-[#60A5FA]/60'
                      : 'bg-white border-black/8 hover:border-[#0071E3]/35 dark:bg-[#171B24] dark:border-white/10 dark:hover:border-[#60A5FA]/50'
                  }`}>
                  <SceneryImage src={getTripExplicitCover(trip) || getTripAutoCover(trip)} alt=""
                    className="w-20 h-20 rounded-xl object-cover shrink-0" />
                  <span className="min-w-0 flex-1 space-y-2">
                    <span className="block font-semibold truncate">{trip.title}</span>
                    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6E6E73] dark:text-[#A1A1AA]">
                      <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{(trip.cities?.length ? trip.cities : [trip.city]).join(' · ')}</span>
                      <span>{daysBetween(trip.startDate, trip.endDate)} 天</span>
                      <span className="inline-flex items-center gap-1 tabular-nums"><Calendar className="w-3.5 h-3.5" />{trip.startDate} 至 {trip.endDate}</span>
                    </span>
                  </span>
                  <ArrowRight className="w-4 h-4 text-[#6E6E73] dark:text-[#A1A1AA] shrink-0" />
                </button>
                <TripCompletionButton tripId={trip.id} title={trip.title} onMemoryUpdated={onMemoryUpdated} onNotify={onNotify} />
              </li>
            ))}
            {!visible.length && !error && <li className="py-12 text-center text-sm text-[#6E6E73] dark:text-[#A1A1AA]">{query.trim() ? '没有匹配的行程' : '暂无历史行程'}</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
