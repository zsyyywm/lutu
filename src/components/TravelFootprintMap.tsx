import { useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
  Calendar,
  Camera,
  ChevronDown,
  ChevronUp,
  Compass,
  Layers,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Star,
  AlertCircle,
} from 'lucide-react';
import type { TripSummary } from '../sdk/index.js';
import { getFootprintCities, getFootprintCityCoord } from '../utils/footprintCities.js';
import { getTripExplicitCover, resolveCoverImage } from '../utils/format.js';
import { getTripMemoryOverview, type TripMemoryOverview } from '../utils/tripMemories.js';
import { SceneryImage } from './SceneryImage.js';
import { loadAMapJsApi, type AMapNamespace, type AMapMapInstance, type AMapOverlay } from '../utils/amapLoader.js';
import { getAmapConfig, setAmapConfigOverride } from '../config/env.js';
import {aggregateFootprintCities} from '../utils/footprintAggregation.js';
import {TripCompletionButton,type TripCompletionFeedback} from './TripCompletionButton.js';

export interface MapCityNode {
  id: string;
  city: string;
  lon: number;
  lat: number;
  trips: TripSummary[];
  primaryTrip: TripSummary;
  memory: TripMemoryOverview;
  coverUrl: string;
}

interface TravelFootprintMapProps extends TripCompletionFeedback {
  trips: TripSummary[];
  memoryRevision?: number;
  onOpenTrip: (tripId: string) => void;
}

type MapStyleTheme = 'macaron' | 'light' | 'whitesmoke';

const THEME_STYLES: Record<MapStyleTheme, { name: string; styleUrl: string }> = {
  macaron: { name: '马卡龙', styleUrl: 'amap://styles/macaron' },
  light: { name: '月光银', styleUrl: 'amap://styles/light' },
  whitesmoke: { name: '远山黛', styleUrl: 'amap://styles/whitesmoke' },
};

export function TravelFootprintMap({
  trips,
  memoryRevision = 0,
  onOpenTrip,
  onMemoryUpdated,
  onNotify,
}: TravelFootprintMapProps) {
  const inlineMountRef = useRef<HTMLDivElement | null>(null);
  const [portalHost] = useState(() => typeof document === 'undefined' ? null : document.createElement('div'));
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<AMapMapInstance | null>(null);
  const aMapNamespaceRef = useRef<AMapNamespace | null>(null);
  const overlaysRef = useRef<AMapOverlay[]>([]);

  const [amapConfig] = useState(() => getAmapConfig());
  const [loadingState, setLoadingState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadErrorMsg, setLoadErrorMsg] = useState<string | null>(null);

  const [inputJsKey, setInputJsKey] = useState('');
  const [inputSecurityCode, setInputSecurityCode] = useState('');
  const [configSaveError, setConfigSaveError] = useState<string | null>(null);

  const [selectedCity, setSelectedCity] = useState<string | null>(null);
  const [hoveredCity, setHoveredCity] = useState<string | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);

  const [currentTheme, setCurrentTheme] = useState<MapStyleTheme>('macaron');
  const [showPolyline, setShowPolyline] = useState(true);
  const [dockOpen, setDockOpen] = useState(true);
  const [isExpanded, setIsExpanded] = useState(false);
  const [localMemoryRevision,setLocalMemoryRevision]=useState(0);
  const handleMemoryUpdated=()=>{setLocalMemoryRevision(value=>value+1);onMemoryUpdated?.();};

  // 聚合行程城市与记忆概要
  const cityFootprints=useMemo(()=>{void memoryRevision;void localMemoryRevision;return aggregateFootprintCities(trips);},[trips,memoryRevision,localMemoryRevision]);
  const cityNodes = useMemo<MapCityNode[]>(() => {
    const nodes: MapCityNode[] = [];
    for (const {city,coordinate,trips:cityTrips,primaryTrip,memory} of cityFootprints) {
      if (!coordinate) continue;
      const [lon, lat] = coordinate;
      const explicitCover = getTripExplicitCover(primaryTrip);
      const coverUrl =
        memory.previewPhoto ||
        explicitCover ||
        resolveCoverImage(city, primaryTrip.title);

      nodes.push({
        id: city,
        city,
        lon,
        lat,
        trips: cityTrips,
        primaryTrip,
        memory,
        coverUrl,
      });
    }
    return nodes;
  }, [cityFootprints]);

  const unlocatedCities = useMemo(() => [...new Set(trips.flatMap(getFootprintCities))]
    .filter((city) => !getFootprintCityCoord(city)), [trips]);
  const selectedNode = cityNodes.find((node) => node.city === selectedCity) ?? null;
  const hoveredNode = cityNodes.find((node) => node.city === hoveredCity) ?? null;

  useEffect(() => {
    setSelectedCity((city) => cityNodes.some((node) => node.city === city) ? city : null);
    setHoveredCity(null);
    setHoverPos(null);
  }, [cityNodes]);

  // 行程连接线（城市旅行关系示意）
  const routePairs = useMemo<Array<[MapCityNode, MapCityNode]>>(() => {
    const byCityName = new Map(cityNodes.map((n) => [n.city, n]));
    const pairs: Array<[MapCityNode, MapCityNode]> = [];
    const seen = new Set<string>();
    for (const trip of trips) {
      const names = getFootprintCities(trip);
      for (let i = 0; i < names.length - 1; i++) {
        const a = byCityName.get(names[i]);
        const b = byCityName.get(names[i + 1]);
        if (!a || !b || a.city === b.city) continue;
        const key = [a.city, b.city].sort().join('->');
        if (seen.has(key)) continue;
        seen.add(key);
        pairs.push([a, b]);
      }
    }
    return pairs;
  }, [trips, cityNodes]);

  const stats = useMemo(() => {
    let totalCheckIns = 0;
    let totalPhotos = 0;
    for (const t of trips) {
      const ov = getTripMemoryOverview(t.id);
      totalCheckIns += ov.checkedInCount;
      totalPhotos += ov.photoCount;
    }
    return {
      cityCount: cityFootprints.filter(node=>node.memory.completed).length,
      plannedCityCount:cityFootprints.filter(node=>!node.memory.completed).length,
      completedTripCount:trips.filter(trip=>getTripMemoryOverview(trip.id).completed).length,
      tripCount: trips.length,
      totalCheckIns,
      totalPhotos,
    };
  }, [trips, cityFootprints, memoryRevision,localMemoryRevision]);

  // 引用最新函数与数据
  const cityNodesRef = useRef(cityNodes);
  cityNodesRef.current = cityNodes;
  const routePairsRef = useRef(routePairs);
  routePairsRef.current = routePairs;

  const handleSaveApiKey = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputJsKey.trim()) {
      setConfigSaveError('请填写高德 JS API Key');
      return;
    }
    if (!inputSecurityCode.trim() && !amapConfig.serviceHost) {
      setConfigSaveError('未配置安全代理时，需要填写与该 Key 配套的 Security JS Code。');
      return;
    }
    setAmapConfigOverride(inputJsKey, inputSecurityCode);
    window.location.reload();
  };

  // Portal 容器身份保持不变，展开只移动容器，不重建高德地图 DOM。
  useLayoutEffect(() => {
    const target = isExpanded ? document.body : inlineMountRef.current;
    if (!portalHost || !target) return;
    portalHost.className = isExpanded ? 'fixed inset-4 z-[100] h-[calc(100dvh-2rem)]' : 'h-full w-full';
    target.appendChild(portalHost);
    return () => portalHost.remove();
  }, [portalHost, isExpanded]);

  useEffect(() => {
    if (!isExpanded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setIsExpanded(false); };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isExpanded]);

  // 初始化高德 JS API 2.0 地图
  useEffect(() => {
    if (!amapConfig.configured) {
      setLoadingState('error');
      setLoadErrorMsg('未配置高德地图 JS API。请填写 Web 端 Key 与配套安全码，或使用已配置的安全代理。');
      return;
    }

    let isCancelled = false;
    loadAMapJsApi(amapConfig)
      .then((AMap) => {
        if (isCancelled || !mapContainerRef.current) return;
        aMapNamespaceRef.current = AMap;

        const map = new AMap.Map(mapContainerRef.current, {
          viewMode: '2D',
          mapStyle: THEME_STYLES[currentTheme].styleUrl,
          center: [104, 35],
          zoom: 4,
          resizeEnable: true,
        });

        mapInstanceRef.current = map;

        map.on('click', () => {
          setSelectedCity(null);
        });

        setLoadingState('ready');
        renderMapElements();
      })
      .catch((err: unknown) => {
        if (isCancelled) return;
        setLoadingState('error');
        setLoadErrorMsg(err instanceof Error ? err.message : '加载高德地图 JS API 失败');
      });

    return () => {
      isCancelled = true;
      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.destroy();
        } catch {
          // ignore
        }
        mapInstanceRef.current = null;
      }
      overlaysRef.current = [];
      aMapNamespaceRef.current = null;
    };
  }, [amapConfig]);

  // 渲染/刷新地图覆盖物（标记与连线）
  const renderMapElements = () => {
    const map = mapInstanceRef.current;
    const AMap = aMapNamespaceRef.current;
    if (!map || !AMap) return;

    // 清理旧覆盖物
    if (overlaysRef.current.length > 0) {
      try {
        map.remove(overlaysRef.current);
      } catch {
        // ignore
      }
      overlaysRef.current = [];
    }

    const newOverlays: AMapOverlay[] = [];
    const nodes = cityNodesRef.current;
    const pairs = routePairsRef.current;

    // 1. 绘制旅行连线（关系示意）
    if (showPolyline && pairs.length > 0) {
      for (const [a, b] of pairs) {
        try {
          const polyline = new AMap.Polyline({
            path: [
              [a.lon, a.lat],
              [b.lon, b.lat],
            ],
            strokeColor: a.memory.completed&&b.memory.completed?'#0071E3':'#94A3B8',
            strokeWeight: 3,
            strokeOpacity: 0.6,
            strokeStyle: 'dashed',
            strokeDasharray: [6, 6],
          });
          map.add(polyline);
          newOverlays.push(polyline);
        } catch {
          // ignore
        }
      }
    }

    // 2. 绘制城市标记
    const markersForFit: AMapOverlay[] = [];
    for (const node of nodes) {
      const el = document.createElement('div');
      el.className = 'group relative flex items-center gap-1.5 cursor-pointer select-none';

      const dot = document.createElement('div');
      dot.className = `w-7 h-7 rounded-full bg-white border-2 flex items-center justify-center overflow-hidden transition-transform group-hover:scale-125 ${node.memory.completed?'border-[#0071E3] shadow-[0_4px_14px_rgba(0,113,227,0.35)]':'border-slate-400 border-dashed grayscale opacity-70'}`;

      if (node.coverUrl) {
        const img = document.createElement('img');
        img.src = node.coverUrl;
        img.alt = node.city;
        img.className = 'w-full h-full object-cover';
        dot.appendChild(img);
      } else {
        const inner = document.createElement('div');
        inner.className = `w-2 h-2 rounded-full ${node.memory.completed?'bg-[#0071E3]':'bg-slate-400'}`;
        dot.appendChild(inner);
      }

      const label = document.createElement('div');
      label.className =
        'px-2.5 py-1 rounded-full bg-white/95 text-[#1D1D1F] border border-black/10 text-xs font-semibold shadow-[0_4px_12px_rgba(0,0,0,0.15)] whitespace-nowrap group-hover:bg-[#0071E3] group-hover:text-white transition-colors';
      label.textContent = `${node.city} · ${node.memory.completed?'已打卡':'计划'}`;

      el.appendChild(dot);
      el.appendChild(label);

      el.addEventListener('mouseenter', () => {
        const containerRect = containerRef.current?.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        if (!containerRect) return;
        setHoveredCity(node.city);
        setHoverPos({
          x: elRect.left - containerRect.left + elRect.width / 2,
          y: elRect.top - containerRect.top,
        });
      });

      el.addEventListener('mouseleave', () => {
        setHoveredCity(null);
        setHoverPos(null);
      });

      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setSelectedCity(node.city);
        map.setZoomAndCenter(9.5, [node.lon, node.lat]);
      });

      try {
        const marker = new AMap.Marker({
          position: [node.lon, node.lat],
          content: el,
          anchor: 'center',
        });
        map.add(marker);
        newOverlays.push(marker);
        markersForFit.push(marker);
      } catch {
        // ignore
      }
    }

    overlaysRef.current = newOverlays;

    // 自动适配视野
    if (nodes.length > 0) {
      try {
        map.setFitView(markersForFit, false, [80, 100, 110, 100], 11);
      } catch {
        // fallback
      }
    }
  };

  // 当城市节点、连线或底图样式变化时刷新
  useEffect(() => {
    if (loadingState === 'ready') {
      renderMapElements();
    }
  }, [cityNodes, routePairs, showPolyline, loadingState]);

  // 切换底图样式
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    try {
      map.setMapStyle(THEME_STYLES[currentTheme].styleUrl);
    } catch {
      // ignore
    }
  }, [currentTheme, loadingState]);

  // 全屏展开后调整地图大小
  useEffect(() => {
    const timer = window.setTimeout(() => {
      mapInstanceRef.current?.resize?.();
    }, 280);
    return () => window.clearTimeout(timer);
  }, [isExpanded]);

  const handleResetView = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    setSelectedCity(null);
    if (overlaysRef.current.length > 0) {
      try {
        map.setFitView(null, false, [80, 100, 110, 100], 11);
        return;
      } catch {
        // ignore
      }
    }
    map.setZoomAndCenter(4, [104, 35]);
  };

  const mapContent = (
    <div
      ref={containerRef}
      role={isExpanded ? 'dialog' : undefined}
      aria-modal={isExpanded || undefined}
      aria-label={isExpanded ? '旅行足迹地图' : undefined}
      className="relative h-full w-full overflow-hidden rounded-[28px] border border-black/10 shadow-[0_18px_50px_rgba(0,0,0,0.12)] select-none transition-all duration-300 bg-white"
    >
      {/* 高德地图 DOM 挂载容器 */}
      <div ref={mapContainerRef} className="absolute inset-0 w-full h-full bg-[#F5F5F7]" />

      {/* 未配置或加载失败时的友好提示层（含内联 Key 录入表单，填入后立即渲染地图） */}
      {loadingState === 'error' && (
        <div className="absolute inset-0 z-35 bg-white/98 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center overflow-y-auto">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mb-3 shrink-0">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h3 className="text-base font-semibold text-[#1D1D1F]">配置高德地图 JS API 密钥</h3>
          <p className="text-xs text-[#6E6E73] max-w-md mt-1 mb-4 leading-relaxed">
            {loadErrorMsg || '地图加载失败'}
          </p>
          {amapConfig.fromLocalFile?<div className="w-full max-w-sm space-y-3 text-left text-xs text-[#6E6E73]">
            <p>请在项目的 <code>config/local.properties</code> 中填写：</p>
            <pre className="whitespace-pre-wrap rounded-xl bg-black/5 p-3">{'lutu.amap.js-key=你的浏览器地图Key\nlutu.amap.security-js-code=配套安全码'}</pre>
            <p>这是高德 Web 端（JS API）的 Key，与后端 Web 服务 Key 不同。修改后刷新页面即可，无需重新编译。</p>
            <button type="button" onClick={()=>window.location.reload()} className="rounded-xl bg-[#0071E3] px-4 py-2 text-white">刷新读取配置</button>
          </div>:<form onSubmit={handleSaveApiKey} className="w-full max-w-sm space-y-3 text-left">
            <div>
              <label className="block text-xs font-medium text-[#6E6E73] mb-1">
                高德 JS API Key (VITE_AMAP_JS_KEY) *
              </label>
              <input
                type="text"
                required
                value={inputJsKey}
                onChange={(e) => setInputJsKey(e.target.value)}
                placeholder="JS API Key"
                className="w-full rounded-xl border border-black/15 bg-white px-3.5 py-2.5 text-xs text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6E6E73] mb-1">
                安全密钥 / Security JS Code {amapConfig.serviceHost ? '（已配置安全代理，可不填）' : '*'}
              </label>
              <input
                type="password"
                required={!amapConfig.serviceHost}
                value={inputSecurityCode}
                onChange={(e) => setInputSecurityCode(e.target.value)}
                placeholder="Security JS Code"
                className="w-full rounded-xl border border-black/15 bg-white px-3.5 py-2.5 text-xs text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
              />
            </div>
            {configSaveError && <p role="alert" className="text-xs text-red-600">{configSaveError}</p>}
            <div className="pt-2 flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] text-white text-xs font-semibold cursor-pointer transition-colors shadow-sm"
              >
                保存并加载地图
              </button>
              <a
                href="https://lbs.amap.com/api/javascript-api-v2/guide/abc/load"
                target="_blank"
                rel="noreferrer"
                className="px-3.5 py-2.5 rounded-xl border border-black/12 hover:bg-black/5 text-xs font-medium text-[#1D1D1F] whitespace-nowrap"
              >
                申请指南
              </a>
            </div>
          </form>}
        </div>
      )}

      {/* 顶部左上角标题与统计徽章 */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 rounded-2xl bg-white/90 backdrop-blur-md border border-black/10 px-3.5 py-2.5 flex flex-col gap-0.5 shadow-md">
        <div className="inline-flex items-center gap-2 text-[#1D1D1F]">
          <Compass className="w-4 h-4 text-[#0071E3] shrink-0" />
          <span className="text-sm font-semibold tracking-tight">我的旅行足迹地图</span>
        </div>
        <div className="text-[11px] text-[#6E6E73] tabular-nums">
          {cityFootprints.length > 0 ? (
            <>
              已点亮 {stats.cityCount} 座城市 · 计划 {stats.plannedCityCount} 座 · {stats.completedTripCount}/{stats.tripCount} 份行程已打卡
              {stats.totalCheckIns > 0 ? ` · ${stats.totalCheckIns} 处景点打卡` : ''}
              {stats.totalPhotos > 0 ? ` · ${stats.totalPhotos} 张回忆照` : ''}
            </>
          ) : (
            trips.length ? `已保存 ${trips.length} 份行程 · 城市位置待补充` : '暂无足迹'
          )}
        </div>
        {unlocatedCities.length > 0 && (
          <div title={`暂未定位：${unlocatedCities.join('、')}`} className="text-[11px] text-amber-700">
            {unlocatedCities.length} 个城市暂未定位
          </div>
        )}
      </div>

      {/* 悬停城市快速预览小浮卡 */}
      {hoveredNode && !selectedNode && hoverPos && (
        <div
          style={{
            left: Math.max(16, Math.min(hoverPos.x - 140, (containerRef.current?.clientWidth || 400) - 296)),
            top: Math.max(16, hoverPos.y - 120),
          }}
          className="pointer-events-none absolute z-20 max-w-[calc(100%-2rem)] w-[280px] rounded-2xl bg-white/96 backdrop-blur-xl border border-black/12 shadow-[0_14px_38px_rgba(0,0,0,0.18)] p-3 space-y-1.5 text-[#1D1D1F]"
        >
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-[#0071E3]">{hoveredNode.city}</span>
            <span className="text-[11px] text-[#6E6E73]">{hoveredNode.memory.completed?'已打卡':'计划'} · {hoveredNode.trips.length} 份行程</span>
          </div>
          <div className="text-xs font-medium truncate">{hoveredNode.primaryTrip.title}</div>
          <div className="text-[11px] text-[#6E6E73] flex items-center gap-2">
            <Calendar className="w-3 h-3 text-[#0071E3]" />
            <span>{hoveredNode.primaryTrip.startDate}</span>
          </div>
        </div>
      )}

      {/* 点击标记弹出的详细旅行回忆卡片 */}
      {selectedNode && (
        <div style={{ width: 'min(320px, calc(100% - 2rem))' }} className="absolute top-16 right-4 sm:top-20 sm:right-6 z-30 rounded-2xl bg-white/96 backdrop-blur-2xl border border-black/15 shadow-[0_20px_50px_rgba(0,0,0,0.22)] overflow-hidden text-[#1D1D1F] animate-in fade-in zoom-in-95 duration-200">
          <div className="relative h-32 w-full bg-slate-100 overflow-hidden">
            <SceneryImage
              src={selectedNode.coverUrl}
              alt={selectedNode.city}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
            <button
              type="button"
              onClick={() => setSelectedCity(null)}
              className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-black/50 text-white flex items-center justify-center hover:bg-black/70 text-xs cursor-pointer"
            >
              ×
            </button>
            <div className="absolute bottom-3 left-3.5 right-3.5 text-white flex items-end justify-between">
              <div>
                <div className="text-xs text-amber-300 font-semibold flex items-center gap-1.5">
                  <span>{selectedNode.city} · {selectedNode.memory.completed?'已打卡':'计划'}</span>
                  {selectedNode.memory.mood && <span>· {selectedNode.memory.mood}</span>}
                  {selectedNode.memory.rating && (
                    <span className="inline-flex items-center gap-0.5">
                      <Star className="w-3 h-3 fill-amber-300 text-amber-300" />
                      {selectedNode.memory.rating}
                    </span>
                  )}
                </div>
                <div className="text-sm font-semibold truncate mt-0.5 max-w-[220px]">
                  {selectedNode.primaryTrip.title}
                </div>
              </div>
            </div>
          </div>

          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between text-xs text-[#6E6E73] tabular-nums">
              <span className="flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-[#0071E3]" />
                {selectedNode.primaryTrip.startDate} 至 {selectedNode.primaryTrip.endDate}
              </span>
              <span className="flex items-center gap-1 text-emerald-600 font-medium">
                <Camera className="w-3.5 h-3.5" />
                {selectedNode.memory.checkedInCount}景点打卡 · {selectedNode.memory.photoCount}图
              </span>
            </div>

            {selectedNode.memory.summaryText && (
              <p className="text-xs text-[#1D1D1F]/90 leading-relaxed line-clamp-3">
                “{selectedNode.memory.summaryText}”
              </p>
            )}

            {/* 同城多份行程选择 */}
            {selectedNode.trips.length > 0 && (
              <div className="pt-2 border-t border-black/8 space-y-1">
                <div className="text-[11px] text-[#6E6E73]">该城市共有 {selectedNode.trips.length} 份行程：</div>
                <div className="max-h-40 overflow-y-auto space-y-2">
                  {selectedNode.trips.map((t) => (
                    <div key={t.id} className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenTrip(t.id)}
                      className="w-full text-left px-2.5 py-1 rounded-xl hover:bg-[#0071E3]/8 text-xs font-medium text-[#1D1D1F] flex items-center justify-between truncate cursor-pointer"
                    >
                      <span className="truncate">{t.title}</span>
                      <ArrowUpRight className="w-3 h-3 text-[#0071E3] shrink-0" />
                    </button>
                    <TripCompletionButton tripId={t.id} title={t.title} onMemoryUpdated={handleMemoryUpdated} onNotify={onNotify} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => onOpenTrip(selectedNode.primaryTrip.id)}
              className="w-full mt-2 py-2.5 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-sm"
            >
              进入行程详情
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 底部控制工具栏 */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[95%]">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="mb-1.5 px-3 py-1 rounded-full bg-white/90 hover:bg-white backdrop-blur-md border border-black/10 text-[11px] font-medium text-[#1D1D1F] flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
        >
          {dockOpen ? (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              收起地图控制
            </>
          ) : (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              展开地图控制
            </>
          )}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 px-3 py-2 rounded-2xl bg-white/94 backdrop-blur-xl border border-black/12 shadow-[0_14px_38px_rgba(0,0,0,0.15)]">
            {/* 底图样式切换 */}
            <div className="flex items-center gap-1">
              {(Object.keys(THEME_STYLES) as MapStyleTheme[]).map((themeKey) => {
                const item = THEME_STYLES[themeKey];
                const isActive = currentTheme === themeKey;
                return (
                  <button
                    key={themeKey}
                    type="button"
                    onClick={() => setCurrentTheme(themeKey)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-[#0071E3] text-white shadow-xs'
                        : 'bg-black/5 hover:bg-black/10 text-[#1D1D1F]'
                    }`}
                  >
                    {item.name}
                  </button>
                );
              })}
            </div>

            <div className="h-5 w-px bg-black/10 mx-1 hidden sm:block" />

            {/* 连线与缩放控制 */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowPolyline((v) => !v)}
                title="显示或隐藏城市旅行关系连线"
                className={`px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                  showPolyline
                    ? 'bg-[#0071E3]/12 text-[#0071E3] border border-[#0071E3]/30'
                    : 'bg-black/5 hover:bg-black/10 text-[#6E6E73]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                连线
              </button>

              <button
                type="button"
                onClick={() => {
                  const map = mapInstanceRef.current;
                  if (map) map.setZoom(map.getZoom() + 1);
                }}
                title="放大地图"
                className="p-2 rounded-xl bg-black/5 hover:bg-black/10 text-[#1D1D1F] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const map = mapInstanceRef.current;
                  if (map) map.setZoom(map.getZoom() - 1);
                }}
                title="缩小地图"
                className="p-2 rounded-xl bg-black/5 hover:bg-black/10 text-[#1D1D1F] cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={handleResetView}
                title="自适应全部足迹视野"
                className="p-2 rounded-xl bg-black/5 hover:bg-black/10 text-[#1D1D1F] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setIsExpanded((v) => !v)}
                title={isExpanded ? '退出全屏' : '全屏浏览足迹'}
                className="p-2 rounded-xl bg-black/5 hover:bg-black/10 text-[#1D1D1F] cursor-pointer"
              >
                {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div ref={inlineMountRef} className="h-[480px] w-full sm:h-[540px]">
      {portalHost ? createPortal(mapContent, portalHost) : mapContent}
    </div>
  );
}
