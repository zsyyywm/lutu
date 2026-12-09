import { useState } from 'react';
import { MapPin, Plus, Search, X } from 'lucide-react';
import type { Place } from '../sdk/index.js';
import type { TravelApiClient } from '../services/travelService.js';

interface PlaceSearchDrawerProps {
  defaultCity: string;
  targetDate: string;
  api: TravelApiClient;
  onAdd: (place: Place, options: { arrivalTime: string | null; stayMinutes: number; notes: string }) => void;
  onClose: () => void;
}

export function PlaceSearchDrawer({
  defaultCity,
  targetDate,
  api,
  onAdd,
  onClose,
}: PlaceSearchDrawerProps) {
  const [city, setCity] = useState(defaultCity);
  const [keyword, setKeyword] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  const [arrivalTime, setArrivalTime] = useState('15:00');
  const [stayMinutes, setStayMinutes] = useState(90);
  const [notes, setNotes] = useState('');

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!city.trim() || !keyword.trim()) {
      setError('请输入城市名称和地点关键词');
      return;
    }
    setLoading(true);
    setError(null);
    setSearched(true);
    try {
      const list = await api.searchPlaces(city.trim(), keyword.trim(), 'ATTRACTION');
      setResults(list);
      setSelectedPlace(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '地点查询失败，请检查后端或网络');
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmAdd = () => {
    if (!selectedPlace) return;
    onAdd(selectedPlace, {
      arrivalTime: arrivalTime.trim() ? arrivalTime.trim() : null,
      stayMinutes: Math.max(1, Math.min(1440, Number(stayMinutes) || 60)),
      notes: notes.trim(),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-xs flex justify-end">
      <div className="bg-white w-full max-w-md h-full flex flex-col border-l border-black/10 shadow-2xl">
        <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-[#1D1D1F]">搜索并添加景点</h3>
            <p className="text-xs text-[#6E6E73] mt-0.5 tabular-nums">
              目标日期：{targetDate}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭搜索面板"
            className="p-2 rounded-xl text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 搜索栏 */}
        <form onSubmit={handleSearch} className="p-4 border-b border-black/8 space-y-3 bg-[#F5F5F7]">
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="城市"
              className="col-span-1 bg-white border border-black/10 rounded-xl px-3 py-2 text-sm text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
            />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="景点名称"
              className="col-span-2 bg-white border border-black/10 rounded-xl px-3 py-2 text-sm text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2 px-4 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Search className="w-4 h-4" />
            {loading ? '正在检索地点…' : '查询地点'}
          </button>
          {error && <p className="text-xs text-red-600">{error}</p>}
        </form>

        {/* 查询结果 */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {searched && !loading && results.length === 0 && !error && (
            <div className="py-12 text-center text-xs text-[#6E6E73]">
              暂无匹配地点
            </div>
          )}

          {results.map((place) => {
            const isSelected = selectedPlace?.id === place.id;
            return (
              <button
                key={place.id}
                type="button"
                onClick={() => setSelectedPlace(place)}
                className={`w-full text-left rounded-xl p-3.5 border transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-[#0071E3] bg-[#0071E3]/5'
                    : 'border-black/8 bg-white hover:bg-[#F5F5F7]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#1D1D1F] truncate">{place.name}</div>
                    <div className="text-xs text-[#6E6E73] mt-0.5 line-clamp-2">
                      {place.address || place.city || '暂无详细地址'}
                    </div>
                  </div>
                  <MapPin className={`w-4 h-4 shrink-0 mt-0.5 ${isSelected ? 'text-[#0071E3]' : 'text-[#86868B]'}`} />
                </div>
                <div className="mt-2 text-[11px] text-[#86868B] flex items-center gap-2 tabular-nums">
                  <span>{place.longitude.toFixed(4)}, {place.latitude.toFixed(4)}</span>
                  {place.rating && (
                    <>
                      <span>·</span>
                      <span>评分 {place.rating}</span>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* 选中后补充到达时刻与停留时长 */}
        {selectedPlace && (
          <div className="p-4 border-t border-black/8 bg-[#F5F5F7] space-y-3">
            <div className="text-xs font-semibold text-[#1D1D1F] truncate">
              将添加：{selectedPlace.name}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs text-[#6E6E73]">
                到达时刻（选填）
                <input
                  type="time"
                  value={arrivalTime}
                  onChange={(e) => setArrivalTime(e.target.value)}
                  className="mt-1 w-full bg-white border border-black/10 rounded-xl px-3 py-1.5 text-sm text-[#1D1D1F] tabular-nums"
                />
              </label>
              <label className="block text-xs text-[#6E6E73]">
                停留时长（分钟）
                <input
                  type="number"
                  min={15}
                  max={720}
                  step={15}
                  value={stayMinutes}
                  onChange={(e) => setStayMinutes(Number(e.target.value))}
                  className="mt-1 w-full bg-white border border-black/10 rounded-xl px-3 py-1.5 text-sm text-[#1D1D1F] tabular-nums"
                />
              </label>
            </div>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="备注（选填）"
              className="w-full bg-white border border-black/10 rounded-xl px-3 py-2 text-sm text-[#1D1D1F]"
            />
            <button
              type="button"
              onClick={handleConfirmAdd}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] text-white text-sm font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              添加到当日日程
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
