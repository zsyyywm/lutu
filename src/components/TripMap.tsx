import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  BedDouble,
  Camera,
  CheckCircle2,
  Clock,
  Crosshair,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  Minus,
  Navigation,
  Plus,
  Search,
  Sparkles,
  Star,
  Ticket,
  Utensils,
  X,
} from 'lucide-react';
import type { NormalizedDay, Place, RouteLeg, Visit } from '../sdk/index.js';
import type { DataMode } from '../config/env.js';
import type { TravelApiClient } from '../services/travelService.js';
import { DEMO_POI_CATALOG } from '../demo/demoData.js';
import { resolveCityLatLng } from '../utils/chinaCities.js';
import {createMapDrop,customMapPlace,MapSelectionRequests,type MapDropSelection} from '../utils/mapPlaceSelection.js';
import {
  formatDistance,
  formatDuration,
  formatStayMinutes,
  MEAL_TYPE_LABELS,
  resolveCoverImage,
  TRANSPORT_LABELS,
} from '../utils/format.js';
import type { SpotCheckIn } from '../utils/checkins.js';
import { SceneryImage } from './SceneryImage.js';

export type MapStyleKind = 'standard' | 'light' | 'satellite';

interface MapMarkerItem {
  key: string;
  kind: 'stop' | 'hotel' | 'meal';
  index?: number;
  name: string;
  subtitle: string;
  address: string;
  longitude: number;
  latitude: number;
  meta?: string;
  notes?: string | null;
  category?: string | null;
  rating?: string | null;
  costLabel?: string | null;
  imageUrl?: string | null;
  stop?: Visit;
  prevLeg?: RouteLeg | null;
  nextLeg?: RouteLeg | null;
}

type PendingMapDrop=MapDropSelection;

export interface DuplicatePlaceMatch {
  dayIndex: number;
  dayNumber: number;
  date: string;
  kind: 'stop' | 'hotel' | 'meal';
  name: string;
  key: string;
  stopIndex?: number;
}

function normalizePlaceName(name: string, city?: string | null): string {
  let clean = name.trim().toLowerCase().replace(/[\s·\-—_()（）【】\[\].,，。]/g, '');
  if (city) {
    const cleanCity = city.trim().toLowerCase().replace(/(市|县|区)$/u, '');
    if (cleanCity && clean.startsWith(cleanCity) && clean.length > cleanCity.length + 1) {
      clean = clean.slice(cleanCity.length);
    }
  }
  return clean;
}

export function findPlaceInPlan(
  days: NormalizedDay[],
  candidate: { id?: string | null; name: string; city?: string | null; longitude?: number; latitude?: number },
): DuplicatePlaceMatch | null {
  const candId = candidate.id?.trim() || '';
  const candNorm = normalizePlaceName(candidate.name, candidate.city);
  if (!candNorm && !candId) return null;

  for (let dIdx = 0; dIdx < days.length; dIdx++) {
    const d = days[dIdx];
    const dCity = d.city ?? candidate.city;

    for (let sIdx = 0; sIdx < d.stops.length; sIdx++) {
      const stop = d.stops[sIdx];
      const stopNorm = normalizePlaceName(stop.name, dCity);
      const idHit = Boolean(candId && stop.poiId && stop.poiId === candId);
      const nameHit = Boolean(candNorm && stopNorm && stopNorm === candNorm);
      const nearHit =
        typeof candidate.latitude === 'number' &&
        typeof candidate.longitude === 'number' &&
        approxMeters(candidate.latitude, candidate.longitude, stop.latitude, stop.longitude) < 120 &&
        Boolean(candNorm && stopNorm && (stopNorm.includes(candNorm) || candNorm.includes(stopNorm)));
      if (idHit || nameHit || nearHit) {
        return {
          dayIndex: dIdx,
          dayNumber: dIdx + 1,
          date: d.date,
          kind: 'stop',
          name: stop.name,
          key: `stop:${stop.id}`,
          stopIndex: sIdx + 1,
        };
      }
    }

    if (d.hotel?.place) {
      const hp = d.hotel.place;
      const hNorm = normalizePlaceName(hp.name, dCity);
      if ((candId && hp.id === candId) || (candNorm && hNorm && hNorm === candNorm)) {
        return {
          dayIndex: dIdx,
          dayNumber: dIdx + 1,
          date: d.date,
          kind: 'hotel',
          name: hp.name,
          key: `hotel:${hp.id}`,
        };
      }
    }

    for (const meal of d.mealPlans ?? []) {
      const mp = meal.place;
      const mNorm = normalizePlaceName(mp.name, dCity);
      if ((candId && mp.id === candId) || (candNorm && mNorm && mNorm === candNorm)) {
        return {
          dayIndex: dIdx,
          dayNumber: dIdx + 1,
          date: d.date,
          kind: 'meal',
          name: mp.name,
          key: `meal:${meal.type}`,
        };
      }
    }
  }
  return null;
}

function buildCurvedConnector(
  from: [number, number],
  to: [number, number],
  curveSign: 1 | -1 = 1,
  segments = 16,
): Array<[number, number]> {
  const lat1 = from[0];
  const lng1 = from[1];
  const lat2 = to[0];
  const lng2 = to[1];
  const dLat = lat2 - lat1;
  const dLng = lng2 - lng1;
  const len = Math.hypot(dLat, dLng);
  if (len < 1e-6) return [from, to];

  // 垂直方向轻微弯曲，避免往返或食宿连线与蓝色主路线重叠
  const offset = len * 0.085 * curveSign;
  const ctrlLat = (lat1 + lat2) / 2 - (dLng / len) * offset;
  const ctrlLng = (lng1 + lng2) / 2 + (dLat / len) * offset;

  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const inv = 1 - t;
    pts.push([
      inv * inv * lat1 + 2 * inv * t * ctrlLat + t * t * lat2,
      inv * inv * lng1 + 2 * inv * t * ctrlLng + t * t * lng2,
    ]);
  }
  return pts;
}

interface TripMapProps {
  day: NormalizedDay;
  allDays?: NormalizedDay[];
  dayNumber: number;
  cityName: string;
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
  api: TravelApiClient;
  dataMode: DataMode;
  mapStyle: MapStyleKind;
  onChangeMapStyle: (style: MapStyleKind) => void;
  pickMode: boolean;
  onTogglePickMode: (active: boolean) => void;
  rightPanelOpen: boolean;
  onAddPlaceFromMap: (
    place: Place,
    options: { arrivalTime: string | null; stayMinutes: number; notes?: string; forceDuplicate?: boolean },
  ) => void;
  onFocusInSheet?: (key: string) => void;
  onJumpToExisting?: (match: DuplicatePlaceMatch) => void;
  checkIns?: Record<string, SpotCheckIn>;
  onOpenCheckIn?: (stop: Visit) => void;
}

function parsePolylinesLatLng(polylines: string[]): Array<[number, number]> {
  const coords: Array<[number, number]> = [];
  for (const line of polylines) {
    for (const pair of line.split(';')) {
      const [lngStr, latStr] = pair.split(',');
      const lng = Number(lngStr);
      const lat = Number(latStr);
      if (Number.isFinite(lng) && Number.isFinite(lat)) {
        // Leaflet 使用 [纬度, 经度]，与后端 GCJ-02 经度在前严格转换
        coords.push([lat, lng]);
      }
    }
  }
  return coords;
}

function approxMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dx = (lng2 - lng1) * 111000 * Math.cos(((lat1 + lat2) * Math.PI) / 360);
  const dy = (lat2 - lat1) * 111000;
  return Math.hypot(dx, dy);
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function resolvePoiCategoryMeta(type: string | null | undefined): {
  label: string;
  color: string;
  glyph: string;
} {
  const t = type ?? '';
  if (t.includes('餐饮') || t.includes('美食') || t.includes('茶') || t.includes('咖啡')) {
    return { label: '美食街区', color: '#D97706', glyph: '食' };
  }
  if (t.includes('博物') || t.includes('科教') || t.includes('文创') || t.includes('艺术')) {
    return { label: '人文展馆', color: '#7C3AED', glyph: '馆' };
  }
  if (t.includes('酒店') || t.includes('住宿')) {
    return { label: '酒店住宿', color: '#1D1D1F', glyph: '宿' };
  }
  if (t.includes('购物') || t.includes('花市')) {
    return { label: '特色市集', color: '#DB2777', glyph: '市' };
  }
  return { label: '风景地标', color: '#059669', glyph: '景' };
}

function suggestNextArrival(stops: Visit[]): string {
  const last = stops[stops.length - 1];
  if (!last?.arrivalTime) return '15:00';
  const [hStr, mStr] = last.arrivalTime.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return '15:00';
  const totalMins = Math.min(22 * 60, h * 60 + m + (last.stayMinutes || 90) + 30);
  const nh = Math.floor(totalMins / 60);
  const nm = Math.floor((totalMins % 60) / 15) * 15;
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
}

function createPinIcon(
  item: MapMarkerItem,
  isSelected: boolean,
  isCheckedIn = false,
): L.DivIcon {
  const shortName = item.name.length > 9 ? `${item.name.slice(0, 9)}…` : item.name;
  const bg =
    item.kind === 'stop'
      ? isSelected
        ? '#0051A3'
        : '#0071E3'
      : item.kind === 'hotel'
        ? '#1D1D1F'
        : '#B45309';
  const size = item.kind === 'stop' ? (isSelected ? 36 : 30) : isSelected ? 32 : 26;
  const badgeText =
    item.kind === 'stop' ? String(item.index ?? '') : item.kind === 'hotel' ? '宿' : '餐';

  const halo = isSelected
    ? `<span style="position:absolute;inset:-7px;border-radius:999px;background:${bg};opacity:0.22;"></span>`
    : '';

  const checkDot =
    item.kind === 'stop' && isCheckedIn
      ? `<span style="position:absolute;top:-4px;right:-4px;width:15px;height:15px;border-radius:999px;background:#059669;color:#fff;font-size:9px;font-weight:800;display:flex;align-items:center;justify-content:center;border:1.5px solid #fff;box-shadow:0 2px 6px rgba(5,150,105,0.45);line-height:1;">✓</span>`
      : '';

  const labelBg = isSelected ? bg : 'rgba(255,255,255,0.95)';
  const labelColor = isSelected ? '#FFFFFF' : '#1D1D1F';
  const labelBorder = isSelected ? bg : 'rgba(15,23,42,0.10)';

  const html = `
    <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);pointer-events:auto;">
      <div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;">
        ${halo}
        <div style="position:relative;width:${size}px;height:${size}px;border-radius:999px;background:${bg};color:#fff;font-weight:600;font-size:${item.kind === 'stop' ? 13 : 11}px;display:flex;align-items:center;justify-content:center;border:2.5px solid #fff;box-shadow:0 6px 16px rgba(15,23,42,0.24);transition:transform 0.18s ease;">
          ${escapeHtml(badgeText)}
        </div>
        ${checkDot}
      </div>
      <div style="margin-top:5px;padding:2px 8px;border-radius:8px;background:${labelBg};color:${labelColor};border:1px solid ${labelBorder};font-size:11px;font-weight:600;white-space:nowrap;box-shadow:0 4px 12px rgba(15,23,42,0.12);backdrop-filter:blur(10px);">
        ${escapeHtml(shortName)}
      </div>
    </div>
  `;

  return L.divIcon({
    className: 'lvtu-custom-marker',
    html,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function createExplorePoiIcon(place: Place, isInspected: boolean): L.DivIcon {
  const shortName = place.name.length > 9 ? `${place.name.slice(0, 9)}…` : place.name;
  const meta = resolvePoiCategoryMeta(place.type);
  const borderColor = isInspected ? meta.color : 'rgba(15,23,42,0.12)';
  const bgColor = isInspected ? meta.color : 'rgba(255,255,255,0.95)';
  const textColor = isInspected ? '#FFFFFF' : '#1D1D1F';
  const badgeBg = isInspected ? 'rgba(255,255,255,0.24)' : meta.color;
  const scale = isInspected ? 'scale(1.08)' : 'scale(1)';

  const html = `
    <div style="display:flex;align-items:center;gap:5px;transform:translate(-50%,-50%) ${scale};padding:3px 10px 3px 4px;border-radius:999px;background:${bgColor};border:1.5px solid ${borderColor};box-shadow:${isInspected ? '0 10px 24px rgba(15,23,42,0.24)' : '0 4px 14px rgba(15,23,42,0.12)'};backdrop-filter:blur(12px);white-space:nowrap;cursor:pointer;transition:transform 0.16s ease;">
      <span style="width:20px;height:20px;border-radius:999px;background:${badgeBg};color:#fff;font-size:10px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;line-height:1;">${escapeHtml(meta.glyph)}</span>
      <span style="font-size:11.5px;font-weight:600;color:${textColor};">${escapeHtml(shortName)}</span>
    </div>
  `;
  return L.divIcon({
    className: 'lvtu-explore-poi-marker',
    html,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function createDraftPinIcon(): L.DivIcon {
  const html = `
    <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);pointer-events:none;">
      <div style="width:36px;height:36px;border-radius:999px 999px 999px 4px;transform:rotate(-45deg);background:#0071E3;border:3px solid #fff;box-shadow:0 8px 20px rgba(0,113,227,0.45);display:flex;align-items:center;justify-content:center;">
        <span style="transform:rotate(45deg);color:#fff;font-size:16px;font-weight:700;line-height:1;">+</span>
      </div>
      <div style="width:8px;height:8px;border-radius:999px;background:rgba(0,113,227,0.35);margin-top:2px;"></div>
    </div>
  `;
  return L.divIcon({
    className: 'lvtu-draft-pin',
    html,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

export function TripMap({
  day,
  allDays,
  dayNumber,
  cityName,
  selectedKey,
  onSelect,
  api,
  dataMode,
  mapStyle,
  onChangeMapStyle,
  pickMode,
  onTogglePickMode,
  rightPanelOpen,
  onAddPlaceFromMap,
  onFocusInSheet,
  onJumpToExisting,
  checkIns,
  onOpenCheckIn,
}: TripMapProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileGroupRef = useRef<L.LayerGroup | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);
  const draftLayerRef = useRef<L.LayerGroup | null>(null);

  const [showStyleMenu, setShowStyleMenu] = useState(false);
  const [showExplorePois, setShowExplorePois] = useState(true);

  // 统一地图内搜索 + 结果下拉列表（已合并原底部重复的“搜索景点”入口，且自动提示已在计划内的地点）
  const [mapSearchInput, setMapSearchInput] = useState('');
  const [mapSearching, setMapSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<Place[] | null>(null);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [remotePois, setRemotePois] = useState<Place[] | null>(null);
  const [inspectedPoi, rawSetInspectedPoi] = useState<Place | null>(null);
  const selectionRequests=useRef(new MapSelectionRequests());
  const nearbyCache=useRef(new Map<string,Place[]>());
  const setInspectedPoi=(place:Place|null)=>{selectionRequests.current.invalidate();setMapSearching(false);setNearbyLoading(false);rawSetInspectedPoi(place);};
  const [mapSearchError,setMapSearchError]=useState<string|null>(null);
  const [showAddConfigInCard, setShowAddConfigInCard] = useState(false);

  const effectivePlanDays = useMemo(() => (allDays && allDays.length > 0 ? allDays : [day]), [allDays, day]);

  // 自定义落点（地图加点模式点击空白街道/湖畔时触发）
  const [pendingDrop, rawSetPendingDrop] = useState<PendingMapDrop | null>(null);
  const setPendingDrop=(drop:PendingMapDrop|null)=>{selectionRequests.current.invalidate();setMapSearching(false);setNearbyLoading(false);rawSetPendingDrop(drop);};
  const [nearbyLoading,setNearbyLoading]=useState(false);
  const [nearbyError,setNearbyError]=useState<string|null>(null);
  const [dropName, setDropName] = useState('');
  const [dropAddress, setDropAddress] = useState('');
  const [dropArrival, setDropArrival] = useState('15:00');
  const [dropStay, setDropStay] = useState(90);
  const [dropNotes, setDropNotes] = useState('');
  const [dropNotesTouched,setDropNotesTouched]=useState(false);
  useEffect(()=>{setDropNotes('');setDropNotesTouched(false);},[inspectedPoi?.id,pendingDrop?.longitude,pendingDrop?.latitude]);
  useEffect(()=>()=>selectionRequests.current.invalidate(),[]);
  useEffect(()=>{
    selectionRequests.current.invalidate();setMapSearching(false);setNearbyLoading(false);
    setPendingDrop(null);setInspectedPoi(null);setSearchResults(null);setShowSearchDropdown(false);setMapSearchError(null);
  },[day.date,cityName,dataMode,api,pickMode]);

  // 当日已安排的景点 / 酒店 / 三餐标记
  const markers = useMemo<MapMarkerItem[]>(() => {
    const list: MapMarkerItem[] = [];
    day.stops.forEach((stop, idx) => {
      const prevLeg =
        idx > 0
          ? day.routes.find(
              (r) => r.fromVisitId === day.stops[idx - 1].id && r.toVisitId === stop.id,
            ) ?? null
          : null;
      const nextLeg =
        idx < day.stops.length - 1
          ? day.routes.find(
              (r) => r.fromVisitId === stop.id && r.toVisitId === day.stops[idx + 1].id,
            ) ?? null
          : null;

      list.push({
        key: `stop:${stop.id}`,
        kind: 'stop',
        index: idx + 1,
        name: stop.name,
        subtitle: stop.address || cityName,
        address: stop.address || `${cityName}景区位置`,
        longitude: stop.longitude,
        latitude: stop.latitude,
        meta: `${stop.arrivalTime ?? '未设时刻'} · 停留 ${formatStayMinutes(stop.stayMinutes)}`,
        notes: stop.notes,
        category: stop.category || '已排景点',
        imageUrl: stop.imageUrls?.[0] ?? null,
        stop,
        prevLeg,
        nextLeg,
      });
    });
    if (day.hotel?.place) {
      list.push({
        key: `hotel:${day.hotel.place.id}`,
        kind: 'hotel',
        name: day.hotel.place.name,
        subtitle: day.hotel.place.address || cityName,
        address: day.hotel.place.address || `${cityName}住宿位置`,
        longitude: day.hotel.place.longitude,
        latitude: day.hotel.place.latitude,
        meta: `住宿估算 ¥${day.hotel.estimatedCost} · 未预订`,
        notes: day.hotel.note ?? null,
        category: '当日住宿',
        rating: day.hotel.rating ?? day.hotel.place.rating ?? null,
        costLabel: `约 ¥${day.hotel.estimatedCost}/晚`,
        imageUrl: day.hotel.place.imageUrls?.[0] ?? null,
      });
    }
    (day.mealPlans ?? []).forEach((meal) => {
      list.push({
        key: `meal:${meal.type}`,
        kind: 'meal',
        name: meal.place.name,
        subtitle: `${MEAL_TYPE_LABELS[meal.type]} · ${meal.place.address || cityName}`,
        address: meal.place.address || `${cityName}推荐餐厅`,
        longitude: meal.place.longitude,
        latitude: meal.place.latitude,
        meta: meal.description || `餐饮估算 ¥${meal.estimatedCost}`,
        notes: meal.description ?? null,
        category: `${MEAL_TYPE_LABELS[meal.type]}推荐`,
        rating: meal.place.rating ?? null,
        costLabel: `人均约 ¥${meal.estimatedCost}`,
        imageUrl: meal.place.imageUrls?.[0] ?? null,
      });
    });
    return list;
  }, [day, cityName]);

  // 切换城市时清空上次搜索并自动在真实后端模式下预拉取城市热门地标
  useEffect(() => {
    setMapSearchInput('');
    setRemotePois(null);
    setInspectedPoi(null);
    if (dataMode === 'real' && cityName) {
      let active = true;
      const token=selectionRequests.current.begin();
      api
        .searchPlaces(cityName, '风景名胜', 'ATTRACTION')
        .then((places) => {
          if (active && selectionRequests.current.isCurrent(token) && places.length > 0) setRemotePois(places.slice(0, 14));
        })
        .catch(() => {
          // 真实模式查询失败时保持空列表，不使用演示地点补齐
        });
      return () => {
        active = false;
      };
    }
    return undefined;
  }, [cityName, dataMode, api]);

  // 地图上可点击查看详情的地标气泡集合
  const discoverablePois = useMemo(() => {
    const existingPoiIds = new Set(day.stops.map((s) => s.poiId));
    const existingNames = new Set(day.stops.map((s) => s.name));
    const sourceList =
      dataMode === 'real'
        ? remotePois ?? []
        : remotePois && remotePois.length > 0
        ? remotePois
        : DEMO_POI_CATALOG.filter(
            (p) => p.city && (p.city.includes(cityName) || cityName.includes(p.city)),
          );
    return sourceList.filter((p) => !existingPoiIds.has(p.id) && !existingNames.has(p.name));
  }, [day.stops, cityName, remotePois, dataMode]);

  const selectedMarker = useMemo(
    () => markers.find((m) => m.key === selectedKey) ?? null,
    [markers, selectedKey],
  );

  const unavailableRoutes = useMemo<RouteLeg[]>(
    () => day.routes.filter((r) => r.status === 'UNAVAILABLE'),
    [day.routes],
  );
  const pendingRoutes = useMemo<RouteLeg[]>(
    () => day.routes.filter((r) => r.status === 'PENDING'),
    [day.routes],
  );

  const focusPoint = (lat: number, lng: number, minZoom = 14) => {
    const map = mapRef.current;
    if (!map) return;
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
    const targetZoom = Math.max(map.getZoom(), minZoom);
    const point = map.project([lat, lng], targetZoom);
    const offsetX = isDesktop && rightPanelOpen ? 210 : 0;
    const adjustedLatLng = map.unproject([point.x + offsetX, point.y], targetZoom);
    map.flyTo(adjustedLatLng, targetZoom, { duration: 0.6 });
  };

  const fitMapToDay = (animate = true) => {
    const map = mapRef.current;
    if (!map) return;
    const pts: Array<[number, number]> = markers.map((m) => [m.latitude, m.longitude]);
    for (const leg of day.routes) {
      if (leg.status === 'AVAILABLE') {
        pts.push(...parsePolylinesLatLng(leg.polylines));
      }
    }
    if (pts.length === 0 && discoverablePois.length > 0) {
      for (const poi of discoverablePois.slice(0, 6)) {
        pts.push([poi.latitude, poi.longitude]);
      }
    }

    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
    const padBottomRight: [number, number] = isDesktop && rightPanelOpen ? [470, 110] : [56, 120];
    const padTopLeft: [number, number] = [64, 130];

    if (pts.length >= 2) {
      const bounds = L.latLngBounds(pts);
      map.fitBounds(bounds, {
        paddingTopLeft: padTopLeft,
        paddingBottomRight: padBottomRight,
        maxZoom: 15,
        animate,
      });
    } else if (pts.length === 1) {
      map.setView(pts[0], 14, { animate });
    } else {
      map.setView(resolveCityLatLng(cityName), 12, { animate });
    }
  };

  // 地图内统一搜索地点（搜完展示候选下拉并标注“已在计划内”，点击即可定位或看详情加入）
  const handleMapSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setPendingDrop(null);setInspectedPoi(null);setMapSearchError(null);
    const token=selectionRequests.current.begin();
    const q = mapSearchInput.trim();
    if (!q) {
      setSearchResults(null);
      setShowSearchDropdown(false);
      setRemotePois(null);
      return;
    }
    setMapSearching(true);
    try {
      const found = await api.searchPlaces(cityName, q);
      if(!selectionRequests.current.isCurrent(token))return;
      setSearchResults(found);
      setShowSearchDropdown(true);
      setRemotePois(found);
      setShowExplorePois(true);
      if(!found.length)setMapSearchError('未找到匹配地点，请调整关键词或添加自定义坐标');
    } catch(error) {
      if(selectionRequests.current.isCurrent(token))setMapSearchError(error instanceof Error?error.message:'地点搜索失败，请稍后重试');
    } finally {
      if(selectionRequests.current.isCurrent(token))setMapSearching(false);
    }
  };

  // 初始化真实 Leaflet 可拖拽/缩放地图实例
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;

    const initialCenter = markers[0]
      ? ([markers[0].latitude, markers[0].longitude] as [number, number])
      : resolveCityLatLng(cityName);

    const map = L.map(mapElRef.current, {
      center: initialCenter,
      zoom: 13,
      // CSS zoom completion in Leaflet can fire after React removes the map pane.
      // flyTo/pan animations still use frames that map.remove() cancels.
      zoomAnimation: false,
      zoomControl: false,
      attributionControl: true,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      dragging: true,
      inertia: true,
    });

    tileGroupRef.current = L.layerGroup().addTo(map);
    overlayGroupRef.current = L.layerGroup().addTo(map);
    draftLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tileGroupRef.current = null;
      overlayGroupRef.current = null;
      draftLayerRef.current = null;
    };
  }, []);

  // 切换真实高清中文街道瓦片样式（苹果浅雅 / 高德标准 / 高清卫星，GCJ-02）
  useEffect(() => {
    const tileGroup = tileGroupRef.current;
    const container = mapElRef.current;
    if (!tileGroup || !container) return;

    tileGroup.clearLayers();

    if (mapStyle === 'satellite') {
      L.tileLayer('https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}', {
        subdomains: ['1', '2', '3', '4'],
        maxZoom: 18,
        attribution: '影像底图 © 高德地图 · 真实地理检索',
      }).addTo(tileGroup);
      L.tileLayer('https://webst0{s}.is.autonavi.com/appmaptile?style=8&x={x}&y={y}&z={z}', {
        subdomains: ['1', '2', '3', '4'],
        maxZoom: 18,
        opacity: 0.88,
      }).addTo(tileGroup);
    } else {
      L.tileLayer(
        'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x={x}&y={y}&z={z}',
        {
          subdomains: ['1', '2', '3', '4'],
          maxZoom: 18,
          attribution:
            mapStyle === 'light'
              ? '中文街道底图 © 高德地图'
              : '中文街道底图 © 高德地图 · 真实地点检索',
        },
      ).addTo(tileGroup);
    }

    const tilePane = mapRef.current?.getPane('tilePane');
    if (tilePane) {
      tilePane.style.transition = 'filter 220ms ease';
      tilePane.style.filter =
        mapStyle === 'light'
          ? 'saturate(0.38) contrast(0.94) brightness(1.05) hue-rotate(-6deg)'
          : 'none';
    }
  }, [mapStyle]);

  // Retain the clicked coordinates and present candidates; distance alone never selects a POI.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const container = map.getContainer();
    if (pickMode) container.classList.add('map-picking-cursor');
    else container.classList.remove('map-picking-cursor');

    const handleMapClick = (e: L.LeafletMouseEvent) => {
      setShowSearchDropdown(false);
      if (!pickMode) {
        onSelect(null);
        setInspectedPoi(null);
        return;
      }
      const lat = Number(e.latlng.lat.toFixed(5));
      const lng = Number(e.latlng.lng.toFixed(5));

      const candidatePool =
        dataMode === 'real'
          ? remotePois ?? []
          : remotePois && remotePois.length > 0 ? [...remotePois, ...DEMO_POI_CATALOG] : DEMO_POI_CATALOG;
      onSelect(null);
      setInspectedPoi(null);
      setPendingDrop(createMapDrop(lng,lat,cityName,candidatePool));
      setDropName('');
      setDropAddress(`${cityName}地图自选坐标`);
      setDropArrival(suggestNextArrival(day.stops));
      setDropStay(90);
      setDropNotes('');
      setNearbyError(null);
      if(dataMode!=='real'){setNearbyLoading(false);return;}
      const token=selectionRequests.current.begin();
      const cacheKey=JSON.stringify([cityName,lng,lat]);
      const cached=nearbyCache.current.get(cacheKey);
      if(cached){rawSetPendingDrop(createMapDrop(lng,lat,cityName,cached));setNearbyLoading(false);return;}
      setNearbyLoading(true);
      void api.nearbyPlaces(cityName,'','ALL',`${lng},${lat}`,2500).then(places=>{
        if(!selectionRequests.current.isCurrent(token))return;
        if(nearbyCache.current.size>=20)nearbyCache.current.delete(nearbyCache.current.keys().next().value!);
        nearbyCache.current.set(cacheKey,places);
        rawSetPendingDrop(createMapDrop(lng,lat,cityName,places));
      }).catch(error=>{
        if(selectionRequests.current.isCurrent(token))setNearbyError(error instanceof Error?error.message:'附近地点查询失败');
      }).finally(()=>{if(selectionRequests.current.isCurrent(token))setNearbyLoading(false);});
    };

    map.on('click', handleMapClick);
    return () => {
      map.off('click', handleMapClick);
      container.classList.remove('map-picking-cursor');
    };
  }, [pickMode, cityName, onSelect, day.stops, remotePois, dataMode,api]);

  // 按 ESC 快捷关闭卡片或退出地图加点模式
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingDrop(null);
        setInspectedPoi(null);
        setShowSearchDropdown(false);
        if (pickMode) onTogglePickMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickMode, onTogglePickMode]);

  // 渲染当日所有真实路线折线、景点/住宿/三餐标点、及高德风格可点击地标图标
  useEffect(() => {
    const overlay = overlayGroupRef.current;
    if (!overlay) return;
    overlay.clearLayers();

    // 1. 仅将后端 AVAILABLE 且含 polylines 的景点主路段绘制为蓝色实线，绝不用直线冒充失败或待查路线
    for (const leg of day.routes) {
      if (leg.status !== 'AVAILABLE' || !leg.polylines.length) continue;
      const coords = parsePolylinesLatLng(leg.polylines);
      if (coords.length < 2) continue;

      const isHighlighted =
        selectedKey === `stop:${leg.fromVisitId}` || selectedKey === `stop:${leg.toVisitId}`;

      L.polyline(coords, {
        color: '#FFFFFF',
        weight: isHighlighted ? 10 : 8,
        opacity: 0.92,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(overlay);

      const line = L.polyline(coords, {
        color: isHighlighted ? '#0051A3' : '#0071E3',
        weight: isHighlighted ? 5.5 : 4,
        opacity: 0.95,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(overlay);

      if (leg.distanceMeters !== null && leg.durationSeconds !== null) {
        line.bindTooltip(
          `景点路线 · ${TRANSPORT_LABELS[leg.mode].slice(0, 2)} · ${formatDistance(leg.distanceMeters)} · ${formatDuration(leg.durationSeconds)}`,
          {
            sticky: true,
            direction: 'top',
            className: 'lvtu-route-tooltip',
          },
        );
      }
    }

    // 1b. 食宿衔接路线（不计入景点节点数，用不同颜色虚线区分：餐饮=暖琥珀橙 #D97706，住宿=靛蓝紫 #4F46E5）
    const drawHospitalityLink = (
      from: [number, number],
      to: [number, number],
      kind: 'hotel' | 'meal',
      targetKey: string,
      label: string,
      curveSign: 1 | -1,
    ) => {
      const distMeters = Math.round(approxMeters(from[0], from[1], to[0], to[1]));
      if (distMeters < 40) return;
      const pts = buildCurvedConnector(from, to, curveSign);
      const isSelected = selectedKey === targetKey;
      const strokeColor = kind === 'hotel' ? '#4F46E5' : '#D97706';

      L.polyline(pts, {
        color: '#FFFFFF',
        weight: isSelected ? 7.5 : 6,
        opacity: 0.85,
        lineCap: 'round',
      }).addTo(overlay);

      const seg = L.polyline(pts, {
        color: strokeColor,
        weight: isSelected ? 4.5 : 3.2,
        opacity: isSelected ? 0.98 : 0.86,
        dashArray: kind === 'hotel' ? '7 7' : '5 6',
        lineCap: 'round',
      }).addTo(overlay);

      seg.bindTooltip(`${label} · 约 ${formatDistance(distMeters)}`, {
        sticky: true,
        direction: 'top',
        className: 'lvtu-route-tooltip',
      });
      seg.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        setInspectedPoi(null);
        setPendingDrop(null);
        onSelect(targetKey);
      });
    };

    const firstStop = day.stops[0] ?? null;
    const lastStop = day.stops[day.stops.length - 1] ?? null;
    const midIndex = day.stops.length > 0 ? Math.floor((day.stops.length - 1) / 2) : -1;
    const midStop = midIndex >= 0 ? day.stops[midIndex] : null;
    const afterMidStop = midIndex >= 0 && midIndex + 1 < day.stops.length ? day.stops[midIndex + 1] : null;

    const breakfastMeal = (day.mealPlans ?? []).find((m) => m.type === 'breakfast') ?? null;
    const lunchMeal = (day.mealPlans ?? []).find((m) => m.type === 'lunch') ?? null;
    const dinnerMeal = (day.mealPlans ?? []).find((m) => m.type === 'dinner') ?? null;
    const hotelPlace = day.hotel?.place ?? null;

    // 住宿出发路线：宿 -> 早餐（或第 1 站）
    if (hotelPlace) {
      const hotelKey = `hotel:${hotelPlace.id}`;
      const morningTarget = breakfastMeal?.place ?? firstStop;
      if (morningTarget) {
        drawHospitalityLink(
          [hotelPlace.latitude, hotelPlace.longitude],
          [morningTarget.latitude, morningTarget.longitude],
          'hotel',
          hotelKey,
          `住宿出发「${hotelPlace.name}」→「${morningTarget.name}」`,
          1,
        );
      }
      // 夜间返宿路线：晚餐（或最后一站）-> 宿
      const eveningOrigin = dinnerMeal?.place ?? lastStop;
      if (eveningOrigin && (day.stops.length > 1 || Boolean(dinnerMeal) || eveningOrigin !== morningTarget)) {
        drawHospitalityLink(
          [eveningOrigin.latitude, eveningOrigin.longitude],
          [hotelPlace.latitude, hotelPlace.longitude],
          'hotel',
          hotelKey,
          `返回住宿「${eveningOrigin.name}」→「${hotelPlace.name}」`,
          -1,
        );
      }
    }

    // 早餐衔接第 1 站
    if (breakfastMeal && firstStop) {
      drawHospitalityLink(
        [breakfastMeal.place.latitude, breakfastMeal.place.longitude],
        [firstStop.latitude, firstStop.longitude],
        'meal',
        'meal:breakfast',
        `早餐衔接「${breakfastMeal.place.name}」→ 第 1 站`,
        1,
      );
    }

    // 午餐衔接日间景点
    if (lunchMeal && midStop) {
      drawHospitalityLink(
        [midStop.latitude, midStop.longitude],
        [lunchMeal.place.latitude, lunchMeal.place.longitude],
        'meal',
        'meal:lunch',
        `午餐衔接「${midStop.name}」→「${lunchMeal.place.name}」`,
        1,
      );
      if (afterMidStop) {
        drawHospitalityLink(
          [lunchMeal.place.latitude, lunchMeal.place.longitude],
          [afterMidStop.latitude, afterMidStop.longitude],
          'meal',
          'meal:lunch',
          `午后衔接「${lunchMeal.place.name}」→「${afterMidStop.name}」`,
          -1,
        );
      }
    }

    // 晚餐衔接最后一站
    if (dinnerMeal && lastStop) {
      drawHospitalityLink(
        [lastStop.latitude, lastStop.longitude],
        [dinnerMeal.place.latitude, dinnerMeal.place.longitude],
        'meal',
        'meal:dinner',
        `晚餐衔接「${lastStop.name}」→「${dinnerMeal.place.name}」`,
        1,
      );
    }

    // 2. 高德风格可点击地标图标（点击先展示完整地点详情卡，支持一键加入当日日程）
    if (showExplorePois) {
      for (const poi of discoverablePois) {
        const isInspected = inspectedPoi?.id === poi.id;
        const m = L.marker([poi.latitude, poi.longitude], {
          icon: createExplorePoiIcon(poi, isInspected),
          zIndexOffset: isInspected ? 950 : 120,
        }).addTo(overlay);
        m.on('click', (ev) => {
          L.DomEvent.stopPropagation(ev);
          onSelect(null);
          setPendingDrop(null);
          setInspectedPoi(poi);
          setShowAddConfigInCard(pickMode);
          setDropArrival(suggestNextArrival(day.stops));
          setDropStay(90);
          setDropNotes('');
          focusPoint(poi.latitude, poi.longitude, 14);
        });
      }
    }

    // 3. 酒店与三餐标记
    for (const item of markers.filter((m) => m.kind !== 'stop')) {
      const isSelected = item.key === selectedKey;
      const m = L.marker([item.latitude, item.longitude], {
        icon: createPinIcon(item, isSelected),
        zIndexOffset: isSelected ? 900 : 300,
      }).addTo(overlay);
      m.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        setInspectedPoi(null);
        setPendingDrop(null);
        onSelect(item.key);
      });
    }

    // 4. 景点序号主标记（最高层级）
    for (const item of markers.filter((m) => m.kind === 'stop')) {
      const isSelected = item.key === selectedKey;
      const isCheckedIn = Boolean(item.stop && checkIns?.[item.stop.id]);
      const m = L.marker([item.latitude, item.longitude], {
        icon: createPinIcon(item, isSelected, isCheckedIn),
        zIndexOffset: isSelected ? 1000 : 500 + (item.index ?? 0),
      }).addTo(overlay);
      m.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        setInspectedPoi(null);
        setPendingDrop(null);
        onSelect(item.key);
      });
    }
  }, [
    day,
    markers,
    selectedKey,
    showExplorePois,
    discoverablePois,
    inspectedPoi,
    pickMode,
    onSelect,
    checkIns,
  ]);

  // 渲染临时落点图钉
  useEffect(() => {
    const draftLayer = draftLayerRef.current;
    if (!draftLayer) return;
    draftLayer.clearLayers();
    if (!pendingDrop) return;
    L.marker([pendingDrop.latitude, pendingDrop.longitude], {
      icon: createDraftPinIcon(),
      zIndexOffset: 1200,
    }).addTo(draftLayer);
  }, [pendingDrop]);

  // 切换日期时平滑适配全天视野
  useEffect(() => {
    const timer = window.setTimeout(() => fitMapToDay(true), 60);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day.date, cityName]);

  // 选中特定节点时平滑飞向该点位（自动避开右侧悬浮玻璃栏）
  useEffect(() => {
    if (!selectedMarker) return;
    setInspectedPoi(null);
    focusPoint(selectedMarker.latitude, selectedMarker.longitude, 14);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMarker, rightPanelOpen]);

  const handleConfirmAddInspectedPoi = (quickAdd = false, forceDuplicate = false) => {
    if (!inspectedPoi) return;
    onAddPlaceFromMap(inspectedPoi, {
      arrivalTime: quickAdd ? suggestNextArrival(day.stops) : dropArrival.trim() || null,
      stayMinutes: quickAdd ? 90 : Math.max(15, Math.min(720, Number(dropStay) || 90)),
      notes: dropNotesTouched ? dropNotes.trim() : undefined,
      forceDuplicate,
    });
    setInspectedPoi(null);
    setShowAddConfigInCard(false);
    setShowSearchDropdown(false);
    if (pickMode) onTogglePickMode(false);
  };

  const handleConfirmAddDrop = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingDrop) return;
    const cleanName = dropName.trim();
    if (!cleanName) return;

    const place=customMapPlace(pendingDrop,cleanName,dropAddress,cityName);

    onAddPlaceFromMap(place, {
      arrivalTime: dropArrival.trim() || null,
      stayMinutes: Math.max(15, Math.min(720, Number(dropStay) || 90)),
      notes: dropNotesTouched ? dropNotes.trim() : undefined,
    });
    setPendingDrop(null);
    onTogglePickMode(false);
  };

  const inspectedDuplicate = useMemo(() => {
    if (!inspectedPoi) return null;
    return findPlaceInPlan(effectivePlanDays, {
      id: inspectedPoi.id,
      name: inspectedPoi.name,
      city: inspectedPoi.city || cityName,
      longitude: inspectedPoi.longitude,
      latitude: inspectedPoi.latitude,
    });
  }, [inspectedPoi, effectivePlanDays, cityName]);

  const pendingDropDuplicate = useMemo(() => {
    if (!pendingDrop || !dropName.trim()) return null;
    return findPlaceInPlan(effectivePlanDays, {
      id: pendingDrop.matchedPlace?.name === dropName.trim() ? pendingDrop.matchedPlace.id : null,
      name: dropName.trim(),
      city: cityName,
      longitude: pendingDrop.longitude,
      latitude: pendingDrop.latitude,
    });
  }, [pendingDrop, dropName, effectivePlanDays, cityName]);

  const hasHospitalityOnMap = Boolean(day.hotel?.place || (day.mealPlans && day.mealPlans.length > 0));

  // 计算所查看地标与当日上一站的距离（像高德地图一样直观显示距上一站多远）
  const inspectedDistanceFromLastStop = useMemo(() => {
    if (!inspectedPoi || day.stops.length === 0) return null;
    const lastStop = day.stops[day.stops.length - 1];
    return {
      stopName: lastStop.name,
      meters: Math.round(
        approxMeters(
          lastStop.latitude,
          lastStop.longitude,
          inspectedPoi.latitude,
          inspectedPoi.longitude,
        ),
      ),
    };
  }, [inspectedPoi, day.stops]);

  return (
    <div className="relative w-full h-full overflow-hidden select-none">
      {/* 全视口真实可滑动/缩放中文地图画布 */}
      <div ref={mapElRef} className="w-full h-full relative z-0 isolate" />

      {/* 左上悬浮：统一地图搜索框 + 结果下拉（含重复地点提示）+ 路线颜色图例 */}
      <div className="absolute top-[74px] left-5 z-30 w-[calc(100vw-2.5rem)] max-w-[348px] space-y-2 pointer-events-auto">
        <form
          onSubmit={handleMapSearch}
          className="spatial-glass rounded-full pl-4 pr-1.5 py-2 flex items-center gap-2"
        >
          <Search className="w-4 h-4 text-[#6E6E73] shrink-0" />
          <input
            id="trip-map-search-input"
            type="text"
            value={mapSearchInput}
            onFocus={() => {
              if (searchResults && searchResults.length > 0) setShowSearchDropdown(true);
            }}
            onChange={(e) => {selectionRequests.current.invalidate();setMapSearching(false);setMapSearchInput(e.target.value);setMapSearchError(null);}}
            placeholder={`搜索${cityName}地点`}
            className="flex-1 min-w-0 h-6 bg-transparent text-xs leading-6 text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none"
          />
          {mapSearchInput && (
            <button
              type="button"
              onClick={() => {
                selectionRequests.current.invalidate();setMapSearching(false);
                setMapSearchInput('');
                setSearchResults(null);
                setShowSearchDropdown(false);
                setRemotePois(null);
              }}
              className="p-1 rounded-full text-[#86868B] hover:text-[#1D1D1F] cursor-pointer"
              aria-label="清空地图搜索"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="submit"
            disabled={mapSearching}
            className="px-3.5 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#0071E3] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {mapSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : '搜索'}
          </button>
        </form>
        {mapSearchError&&<p role="alert" className="spatial-glass rounded-xl px-3 py-2 text-xs text-red-600">{mapSearchError}</p>}

        {/* 搜索结果下拉列表：自动标注已在行程中的地点，杜绝重复盲加 */}
        {showSearchDropdown && searchResults && (
          <div className="bg-white/95 backdrop-blur-2xl border border-black/[0.08] rounded-2xl p-1.5 max-h-60 overflow-y-auto shadow-[0_18px_48px_rgba(15,23,42,0.16)] divide-y divide-black/[0.05]">
            {searchResults.length === 0 ? (
              <div className="px-3 py-3 text-xs text-[#6E6E73] text-center">
                暂无匹配地点
              </div>
            ) : (
              searchResults.slice(0, 6).map((place) => {
                const dup = findPlaceInPlan(effectivePlanDays, {
                  id: place.id,
                  name: place.name,
                  city: place.city || cityName,
                  longitude: place.longitude,
                  latitude: place.latitude,
                });
                return (
                  <button
                    key={place.id}
                    type="button"
                    onClick={() => {
                      setShowSearchDropdown(false);
                      setPendingDrop(null);
                      {
                        onSelect(null);
                        setInspectedPoi(place);
                        setShowAddConfigInCard(false);
                        setDropArrival(suggestNextArrival(day.stops));
                        setDropStay(90);
                        setDropNotes('');
                        focusPoint(place.latitude, place.longitude, 14);
                      }
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-black/[0.04] flex items-center justify-between gap-2 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#1D1D1F] truncate">
                        {place.name}
                      </div>
                      <div className="text-[11px] text-[#6E6E73] truncate mt-0.5">
                        {place.address || place.city || cityName}
                      </div>
                    </div>
                    {dup ? (
                      <span className="shrink-0 text-[10px] font-semibold text-amber-800 bg-amber-100/90 border border-amber-200 px-2 py-0.5 rounded-full whitespace-nowrap">
                        已在第 {dup.dayNumber} 天
                      </span>
                    ) : (
                      <span className="shrink-0 text-[11px] font-medium text-[#0071E3] whitespace-nowrap">
                        查看
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        )}

        {/* 路线颜色图例：区分景点主线与餐饮/住宿衔接线（食宿不计入景点节点数） */}
        {hasHospitalityOnMap && (
          <div className="spatial-glass rounded-full px-3.5 py-1.5 inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#1D1D1F] shadow-xs">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <span className="w-4 h-[3px] rounded-full bg-[#0071E3]" />
              景点({day.stops.length}站)
            </span>
            {(day.mealPlans?.length ?? 0) > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 border-t-[2.5px] border-dashed border-[#D97706]" />
                餐饮衔接
              </span>
            )}
            {day.hotel?.place && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 border-t-[2.5px] border-dashed border-[#4F46E5]" />
                住宿衔接
              </span>
            )}
          </div>
        )}

        {/* 路线异常或待重查轻量提示 */}
        {unavailableRoutes.length > 0 && (
          <div className="spatial-glass border-red-200/80 rounded-2xl px-3.5 py-2 text-xs text-red-700 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <span>当日有 {unavailableRoutes.length} 段路线不可用</span>
          </div>
        )}
        {pendingRoutes.length > 0 && (
          <div className="spatial-glass rounded-2xl px-3.5 py-2 text-xs text-amber-800 flex items-start gap-2">
            <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>有 {pendingRoutes.length} 段路线待重查</span>
          </div>
        )}
      </div>

      {/* 地图加点模式激活时的顶部中央悬浮引导条 */}
      {pickMode && !pendingDrop && !inspectedPoi && (
        <div className="fixed top-[84px] left-1/2 -translate-x-1/2 lg:left-[calc(50%-210px)] z-30 spatial-glass-dark text-white rounded-full px-5 py-2.5 flex items-center gap-3 text-xs shadow-2xl">
          <Crosshair className="w-4 h-4 text-sky-400 shrink-0" />
          <span>地图加点中</span>
          <button
            type="button"
            onClick={() => onTogglePickMode(false)}
            className="ml-1 px-2.5 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-medium cursor-pointer"
          >
            退出
          </button>
        </div>
      )}

      {/* 左侧悬浮地图工具条（缩放、视野适配、地标显示、底图样式） */}
      <div className="absolute left-5 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-2">
        <div className="spatial-glass rounded-2xl p-1 flex flex-col gap-0.5">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            title="放大地图"
            aria-label="放大地图"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#1D1D1F] hover:bg-black/6 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <div className="h-px bg-black/8 mx-2" />
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            title="缩小地图"
            aria-label="缩小地图"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#1D1D1F] hover:bg-black/6 transition-colors cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
          <div className="h-px bg-black/8 mx-2" />
          <button
            type="button"
            onClick={() => {
              onSelect(null);
              setInspectedPoi(null);
              fitMapToDay(true);
            }}
            title="适配当日全景视野"
            aria-label="适配视野"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#1D1D1F] hover:bg-black/6 transition-colors cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>

        <div className="spatial-glass rounded-2xl p-1 flex flex-col gap-0.5 relative">
          <button
            type="button"
            onClick={() => setShowExplorePois((v) => !v)}
            title={showExplorePois ? '隐藏地图周边地标图标' : '显示地图周边地标图标'}
            aria-label="切换周边地标"
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              showExplorePois
                ? 'bg-[#0071E3] text-white'
                : 'text-[#1D1D1F] hover:bg-black/6'
            }`}
          >
            <Sparkles className="w-4 h-4" />
          </button>
          <div className="h-px bg-black/8 mx-2" />
          <button
            type="button"
            onClick={() => setShowStyleMenu((v) => !v)}
            title="切换地图样式"
            aria-label="切换地图样式"
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              showStyleMenu
                ? 'bg-[#1D1D1F] text-white'
                : 'text-[#1D1D1F] hover:bg-black/6'
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>

          {showStyleMenu && (
            <div className="absolute left-12 bottom-0 spatial-glass rounded-2xl p-1.5 w-32 space-y-1 z-30">
              {(
                [
                  { id: 'light', label: '苹果浅雅风' },
                  { id: 'standard', label: '高德标准街道' },
                  { id: 'satellite', label: '高清卫星影像' },
                ] as Array<{ id: MapStyleKind; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onChangeMapStyle(opt.id);
                    setShowStyleMenu(false);
                  }}
                  className={`w-full text-left px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                    mapStyle === opt.id
                      ? 'bg-[#0071E3] text-white'
                      : 'text-[#1D1D1F] hover:bg-black/6'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* A. 高德风格「可探索地标详情浮卡」：点击地图地标图标后先看完整详情，再与地图加点无缝配合 */}
      {inspectedPoi && !pendingDrop && (
        <div className="fixed bottom-24 left-5 lg:left-20 z-40 w-[calc(100vw-2.5rem)] max-w-[390px] spatial-glass rounded-[26px] overflow-hidden shadow-2xl">
          {/* 顶部风景封面图 + 评分与分类 */}
          <div className="relative h-36 w-full overflow-hidden bg-[#E5E7EB]">
            <SceneryImage
              src={
                inspectedPoi.imageUrls?.[0] ||
                resolveCoverImage(inspectedPoi.city || cityName, inspectedPoi.name)
              }
              alt={inspectedPoi.name}
              label={inspectedPoi.name}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/10" />

            <button
              type="button"
              onClick={() => {
                setInspectedPoi(null);
                setShowAddConfigInCard(false);
              }}
              className="absolute top-3 right-3 w-8 h-8 rounded-full spatial-glass-dark text-white flex items-center justify-center hover:bg-black/70 cursor-pointer"
              aria-label="关闭地点详情"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="absolute bottom-3 left-4 right-4 text-white">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-white/90">
                <span
                  className="px-2 py-0.5 rounded-full font-semibold"
                  style={{ backgroundColor: resolvePoiCategoryMeta(inspectedPoi.type).color }}
                >
                  {resolvePoiCategoryMeta(inspectedPoi.type).label}
                </span>
                {inspectedPoi.rating && (
                  <span className="flex items-center gap-0.5 font-semibold tabular-nums">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    {inspectedPoi.rating}
                  </span>
                )}
                {inspectedPoi.costHint !== undefined && inspectedPoi.costHint !== null && (
                  <span className="flex items-center gap-1 tabular-nums">
                    <Ticket className="w-3 h-3 opacity-80" />
                    {`供应商参考 ¥${inspectedPoi.costHint}`}
                  </span>
                )}
              </div>
              <h4 className="text-lg font-semibold tracking-tight mt-1 truncate">
                {inspectedPoi.name}
              </h4>
            </div>
          </div>

          {/* 地点详情信息区 */}
          <div className="p-4 space-y-3">
            <div className="space-y-1.5 text-xs">
              <div className="flex items-start gap-2 text-[#1D1D1F]">
                <MapPin className="w-3.5 h-3.5 text-[#6E6E73] shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  {inspectedPoi.address || `${inspectedPoi.city || cityName}地标位置`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6E6E73] pl-5 tabular-nums">
                <span>
                  GCJ-02 {inspectedPoi.longitude.toFixed(4)}°E, {inspectedPoi.latitude.toFixed(4)}°N
                </span>
                {inspectedDistanceFromLastStop && (
                  <span className="text-[#0071E3] font-medium">
                    距上一站「{inspectedDistanceFromLastStop.stopName}」约{' '}
                    {formatDistance(inspectedDistanceFromLastStop.meters)}
                  </span>
                )}
              </div>
            </div>

            {/* 展开的时间与备注自定义区（可选） */}
            {showAddConfigInCard && (
              <div className="pt-2.5 border-t border-black/8 space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-[11px] font-medium text-[#6E6E73]">
                    到达时刻
                    <input
                      type="time"
                      value={dropArrival}
                      onChange={(e) => setDropArrival(e.target.value)}
                      className="mt-1 w-full bg-white/90 border border-black/10 rounded-xl px-2.5 py-1.5 text-xs text-[#1D1D1F] tabular-nums focus:outline-none focus:border-[#0071E3]"
                    />
                  </label>
                  <label className="block text-[11px] font-medium text-[#6E6E73]">
                    停留（分钟）
                    <input
                      type="number"
                      min={15}
                      max={720}
                      step={15}
                      value={dropStay}
                      onChange={(e) => setDropStay(Number(e.target.value))}
                      className="mt-1 w-full bg-white/90 border border-black/10 rounded-xl px-2.5 py-1.5 text-xs text-[#1D1D1F] tabular-nums focus:outline-none focus:border-[#0071E3]"
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={dropNotes}
                  onChange={(e) => {setDropNotes(e.target.value);setDropNotesTouched(true);}}
                  placeholder="游玩备注（选填）"
                  className="w-full bg-white/90 border border-black/10 rounded-xl px-3 py-1.5 text-xs text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
                />
              </div>
            )}

            {/* 重复地点提醒横幅 */}
            {inspectedDuplicate && (
              <div className="rounded-xl bg-amber-50 border border-amber-200/80 px-3 py-2 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  「{inspectedDuplicate.name}」已在第 {inspectedDuplicate.dayNumber} 天行程计划内
                  {inspectedDuplicate.stopIndex ? `（第 ${inspectedDuplicate.stopIndex} 站）` : ''}。
                </span>
              </div>
            )}

            {/* 底部操作：已在计划内优先定位，未在计划内一键加入 */}
            <div className="flex items-center gap-2 pt-1">
              {inspectedDuplicate ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setInspectedPoi(null);
                      setShowAddConfigInCard(false);
                      if (onJumpToExisting) onJumpToExisting(inspectedDuplicate);
                      else onSelect(inspectedDuplicate.key);
                    }}
                    className="flex-1 py-2.5 px-4 rounded-full bg-[#1D1D1F] hover:bg-black/85 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    定位第 {inspectedDuplicate.dayNumber} 天已排节点
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConfirmAddInspectedPoi(true, true)}
                    className="py-2.5 px-3.5 rounded-full bg-black/[0.06] hover:bg-black/10 text-[#6E6E73] hover:text-[#1D1D1F] text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
                  >
                    仍要再加
                  </button>
                </>
              ) : !showAddConfigInCard ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleConfirmAddInspectedPoi(true)}
                    className="flex-1 py-2.5 px-4 rounded-full bg-[#0071E3] hover:bg-[#0077ED] text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    选择用途并添加
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddConfigInCard(true)}
                    className="py-2.5 px-3.5 rounded-full bg-black/[0.06] hover:bg-black/10 text-[#1D1D1F] text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
                  >
                    设时间再加
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setShowAddConfigInCard(false)}
                    className="py-2.5 px-3.5 rounded-full text-xs font-medium text-[#6E6E73] hover:bg-black/6 cursor-pointer"
                  >
                    收起
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConfirmAddInspectedPoi(false)}
                    className="flex-1 py-2.5 px-4 rounded-full bg-[#0071E3] hover:bg-[#0077ED] text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    选择用途并添加
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* B. 地图加点模式点击空白街道后的悬浮落点卡（自动附带附近地点一键切换） */}
      {pendingDrop && (
        <div className="fixed bottom-24 left-5 lg:left-20 z-40 w-[calc(100vw-2.5rem)] max-w-sm spatial-glass rounded-[24px] p-5 shadow-2xl">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full bg-[#0071E3] text-white flex items-center justify-center shrink-0">
                <MapPin className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-[#1D1D1F]">
                  选择附近地点或添加自定义位置
                </h4>
                <p className="text-[11px] text-[#6E6E73] tabular-nums">
                  GCJ-02 {pendingDrop.longitude.toFixed(4)}°E, {pendingDrop.latitude.toFixed(4)}°N
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPendingDrop(null)}
              className="p-1.5 rounded-full hover:bg-black/6 text-[#6E6E73] cursor-pointer"
              aria-label="取消落点"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="mt-3 text-xs text-[#6E6E73]">附近候选需要你明确选择；自定义地点保留此处坐标。</p>
          {nearbyLoading&&<p role="status" className="mt-2 text-xs text-[#0071E3]">正在查询附近地点…</p>}
          {nearbyError&&<p role="alert" className="mt-2 text-xs text-red-600">{nearbyError}；下方仅列出已加载候选，可搜索名称或添加自定义位置。</p>}
          {!nearbyLoading&&!nearbyError&&pendingDrop.nearbyPlaces.length===0&&<p className="mt-2 text-xs text-[#6E6E73]">暂无附近候选，可搜索准确名称或添加自定义位置。</p>}

          {/* 若点击位置附近有已知地标，可一键查看详情或带入 */}
          {pendingDrop.nearbyPlaces.length > 0 && (
            <div className="mt-3 pt-2.5 border-t border-black/6">
              <div className="text-[11px] font-medium text-[#6E6E73] mb-1.5">
                附近候选（点击查看详情）
              </div>
              <div className="flex flex-col gap-1.5 max-h-44 overflow-y-auto">
                {pendingDrop.nearbyPlaces.map(({ place, distanceMeters }) => (
                  <button
                    key={place.id}
                    type="button"
                    onClick={() => {
                      setPendingDrop(null);
                      setInspectedPoi(place);
                      setShowAddConfigInCard(true);
                      focusPoint(place.latitude, place.longitude, 15);
                    }}
                    className="px-2.5 py-2 rounded-xl bg-white/90 border border-black/10 hover:border-[#0071E3] text-[11px] text-[#1D1D1F] text-left cursor-pointer transition-colors"
                  >
                    <span className="font-medium">{place.name}</span>{' '}
                    <span className="text-[#86868B] tabular-nums">
                      {formatDistance(distanceMeters)}
                    </span>
                    <span className="block text-[#86868B] mt-0.5">{place.address||place.city} · {place.type||'类别未提供'}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleConfirmAddDrop} className="mt-3.5 space-y-3">
            <label className="block text-xs font-medium text-[#6E6E73]">
              自定义地点名称 *
              <input
                type="text"
                required
                autoFocus
                value={dropName}
                onChange={(e) => setDropName(e.target.value)}
                placeholder="填写此坐标处的地点名称"
                className="mt-1 w-full bg-white/90 border border-black/10 rounded-xl px-3 py-2 text-sm text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block text-xs font-medium text-[#6E6E73]">
                到达时刻
                <input
                  type="time"
                  value={dropArrival}
                  onChange={(e) => setDropArrival(e.target.value)}
                  className="mt-1 w-full bg-white/90 border border-black/10 rounded-xl px-3 py-1.5 text-xs text-[#1D1D1F] tabular-nums focus:outline-none focus:border-[#0071E3]"
                />
              </label>
              <label className="block text-xs font-medium text-[#6E6E73]">
                停留（分钟）
                <input
                  type="number"
                  min={15}
                  max={720}
                  step={15}
                  value={dropStay}
                  onChange={(e) => setDropStay(Number(e.target.value))}
                  className="mt-1 w-full bg-white/90 border border-black/10 rounded-xl px-3 py-1.5 text-xs text-[#1D1D1F] tabular-nums focus:outline-none focus:border-[#0071E3]"
                />
              </label>
            </div>

            <input
              type="text"
              value={dropNotes}
              onChange={(e) => {setDropNotes(e.target.value);setDropNotesTouched(true);}}
              placeholder="游玩备注（选填）"
              className="w-full bg-white/90 border border-black/10 rounded-xl px-3 py-2 text-xs text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
            />

            {pendingDropDuplicate && (
              <div className="rounded-xl bg-amber-50 border border-amber-200/80 px-3 py-2 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  「{pendingDropDuplicate.name}」已在第 {pendingDropDuplicate.dayNumber} 天行程内
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingDrop(null)}
                className="px-3.5 py-2 rounded-full text-xs font-medium text-[#6E6E73] hover:bg-black/6 cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-full bg-[#0071E3] hover:bg-[#0077ED] text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                选择用途并添加自定义位置
              </button>
            </div>
          </form>
        </div>
      )}

      {/* C. 已在日程中的景点/住宿/三餐点位详情卡（点击地图上的序号/宿/餐图标时展示） */}
      {selectedMarker && !pendingDrop && !inspectedPoi && (() => {
        const stopCheckIn =
          selectedMarker.kind === 'stop' && selectedMarker.stop
            ? checkIns?.[selectedMarker.stop.id] ?? null
            : null;
        const heroPhoto =
          stopCheckIn?.photos?.[0] ||
          selectedMarker.imageUrl ||
          resolveCoverImage(cityName, selectedMarker.name);

        return (
          <div className="fixed bottom-24 left-5 lg:left-20 z-30 w-[calc(100vw-2.5rem)] max-w-[380px] spatial-glass rounded-[26px] overflow-hidden shadow-2xl">
            <div className="relative h-32 w-full overflow-hidden bg-[#E5E7EB]">
              <SceneryImage
                src={heroPhoto}
                alt={selectedMarker.name}
                label={selectedMarker.name}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/10" />
              <button
                type="button"
                onClick={() => onSelect(null)}
                className="absolute top-3 right-3 w-8 h-8 rounded-full spatial-glass-dark text-white flex items-center justify-center hover:bg-black/70 cursor-pointer"
                aria-label="关闭详情"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="absolute bottom-3 left-4 right-4 text-white">
                <div className="flex items-center gap-2 text-[11px] text-white/90 flex-wrap">
                  {selectedMarker.kind === 'stop' && (
                    <span className="px-2 py-0.5 rounded-full bg-[#0071E3] font-semibold">
                      第 {dayNumber} 天 · 第 {selectedMarker.index} 站
                    </span>
                  )}
                  {stopCheckIn && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      已打卡{stopCheckIn.photos.length > 0 ? ` · ${stopCheckIn.photos.length}图` : ''}
                    </span>
                  )}
                  {selectedMarker.kind === 'hotel' && (
                    <span className="px-2 py-0.5 rounded-full bg-[#1D1D1F] font-semibold flex items-center gap-1">
                      <BedDouble className="w-3 h-3" />
                      当日住宿
                    </span>
                  )}
                  {selectedMarker.kind === 'meal' && (
                    <span className="px-2 py-0.5 rounded-full bg-[#B45309] font-semibold flex items-center gap-1">
                      <Utensils className="w-3 h-3" />
                      {selectedMarker.category}
                    </span>
                  )}
                  {selectedMarker.rating && (
                    <span className="flex items-center gap-0.5 font-semibold tabular-nums">
                      <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                      {selectedMarker.rating}
                    </span>
                  )}
                  {selectedMarker.costLabel && (
                    <span className="tabular-nums opacity-90">{selectedMarker.costLabel}</span>
                  )}
                </div>
                <h4 className="text-lg font-semibold tracking-tight mt-1 truncate">
                  {selectedMarker.name}
                </h4>
              </div>
            </div>

            <div className="p-4 space-y-3">
              <div className="space-y-1.5 text-xs">
                <div className="flex items-start gap-2 text-[#1D1D1F]">
                  <MapPin className="w-3.5 h-3.5 text-[#6E6E73] shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{selectedMarker.address}</span>
                </div>

                {selectedMarker.meta && (
                  <div className="flex items-center gap-2 text-[#1D1D1F] font-medium tabular-nums">
                    <Clock className="w-3.5 h-3.5 text-[#0071E3] shrink-0" />
                    <span>{selectedMarker.meta}</span>
                  </div>
                )}

                {selectedMarker.prevLeg && selectedMarker.prevLeg.status === 'AVAILABLE' && (
                  <div className="flex items-center gap-2 text-[11px] text-[#6E6E73] tabular-nums">
                    <Navigation className="w-3.5 h-3.5 text-[#0071E3] shrink-0" />
                    <span>
                      自上一站过来：{TRANSPORT_LABELS[selectedMarker.prevLeg.mode]} ·{' '}
                      {formatDistance(selectedMarker.prevLeg.distanceMeters)} ·{' '}
                      {formatDuration(selectedMarker.prevLeg.durationSeconds)}
                    </span>
                  </div>
                )}

                {stopCheckIn?.note && (
                  <p className="text-xs text-emerald-900 bg-emerald-50/90 border border-emerald-200/70 rounded-xl px-3 py-2 leading-relaxed">
                    打卡随记：{stopCheckIn.note}
                  </p>
                )}

                {selectedMarker.notes && (
                  <p className="text-xs text-[#6E6E73] bg-black/[0.04] rounded-xl px-3 py-2 leading-relaxed">
                    {selectedMarker.notes}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                {selectedMarker.kind === 'stop' && selectedMarker.stop && onOpenCheckIn && (
                  <button
                    type="button"
                    onClick={() => onOpenCheckIn(selectedMarker.stop!)}
                    className={`flex-1 py-2 px-3.5 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                      stopCheckIn
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'bg-[#0071E3] hover:bg-[#0077ED] text-white'
                    }`}
                  >
                    {stopCheckIn ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        查看/修改打卡
                      </>
                    ) : (
                      <>
                        <Camera className="w-3.5 h-3.5" />
                        景点打卡
                      </>
                    )}
                  </button>
                )}
                {onFocusInSheet && (
                  <button
                    type="button"
                    onClick={() => onFocusInSheet(selectedMarker.key)}
                    className="py-2 px-3.5 rounded-full bg-[#1D1D1F] hover:bg-black/85 text-white text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
                  >
                    日程定位
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onSelect(null);
                    onTogglePickMode(true);
                  }}
                  className="py-2 px-3 rounded-full bg-[#0071E3]/10 hover:bg-[#0071E3]/18 text-[#0071E3] text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                  title="在附近继续落点添加新景点"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  加点
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
