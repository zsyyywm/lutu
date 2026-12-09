import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

maplibregl.setWorkerUrl(maplibreWorkerUrl);
import {
  ArrowUpRight,
  Calendar,
  Camera,
  ChevronDown,
  ChevronUp,
  Compass,
  Layers,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Satellite,
  Star,
} from 'lucide-react';
import type { TripSummary } from '../sdk/index.js';
import { extractCitiesFromSummary, resolveCityCoord } from '../utils/chinaCities.js';
import { getTripExplicitCover, resolveCoverImage } from '../utils/format.js';
import { getTripMemoryOverview, type TripMemoryOverview } from '../utils/tripMemories.js';
import { SceneryImage } from './SceneryImage.js';

export interface GlobeCityNode {
  id: string;
  city: string;
  lon: number;
  lat: number;
  trips: TripSummary[];
  primaryTrip: TripSummary;
  memory: TripMemoryOverview;
  coverUrl: string;
}

interface TravelFootprintGlobeProps {
  trips: TripSummary[];
  memoryRevision?: number;
  onOpenTrip: (tripId: string) => void;
}

type GlobeBaseLayer = 'satellite' | 'street';

/**
 * 沿球面大圆插值生成多城航线坐标，让跨城弧线在 3D 地球表面自然舒展。
 */
function buildGreatCircleArc(
  from: [number, number],
  to: [number, number],
  steps = 40,
): Array<[number, number]> {
  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;
  const lon1 = from[0] * toRad;
  const lat1 = from[1] * toRad;
  const lon2 = to[0] * toRad;
  const lat2 = to[1] * toRad;

  const x1 = Math.cos(lat1) * Math.cos(lon1);
  const y1 = Math.cos(lat1) * Math.sin(lon1);
  const z1 = Math.sin(lat1);
  const x2 = Math.cos(lat2) * Math.cos(lon2);
  const y2 = Math.cos(lat2) * Math.sin(lon2);
  const z2 = Math.sin(lat2);

  const dot = Math.min(1, Math.max(-1, x1 * x2 + y1 * y2 + z1 * z2));
  const omega = Math.acos(dot);

  if (omega < 1e-4) return [from, to];

  const sinOmega = Math.sin(omega);
  const coords: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = Math.sin((1 - t) * omega) / sinOmega;
    const b = Math.sin(t * omega) / sinOmega;
    const x = a * x1 + b * x2;
    const y = a * y1 + b * y2;
    const z = a * z1 + b * z2;
    const lat = Math.atan2(z, Math.hypot(x, y)) * toDeg;
    const lon = Math.atan2(y, x) * toDeg;
    coords.push([lon, lat]);
  }
  return coords;
}

function getZoomScaleLabel(zoom: number): string {
  if (zoom < 2.8) return '太空全景';
  if (zoom < 5.2) return '国家与大洲';
  if (zoom < 8.5) return '省市视野';
  if (zoom < 12.2) return '城市城区';
  return '街区实景';
}

export function TravelFootprintGlobe({
  trips,
  memoryRevision = 0,
  onOpenTrip,
}: TravelFootprintGlobeProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapMountRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);

  const [hoveredInfo, setHoveredInfo] = useState<{
    node: GlobeCityNode;
    x: number;
    y: number;
  } | null>(null);
  const [focusedNode, setFocusedNode] = useState<GlobeCityNode | null>(null);
  const [baseLayer, setBaseLayer] = useState<GlobeBaseLayer>('satellite');
  const [showRoadLabels, setShowRoadLabels] = useState(true);
  const [currentZoom, setCurrentZoom] = useState(2.05);
  const [isTilted, setIsTilted] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [isExpanded, setIsExpanded] = useState(false);

  // 聚合行程涉及的所有城市与记忆概要
  const cityNodes = useMemo<GlobeCityNode[]>(() => {
    void memoryRevision;
    const byCity = new Map<string, TripSummary[]>();
    for (const trip of trips) {
      const names = extractCitiesFromSummary(trip.city, trip.title);
      for (const name of names) {
        const list = byCity.get(name) ?? [];
        if (!list.some((t) => t.id === trip.id)) list.push(trip);
        byCity.set(name, list);
      }
    }

    const nodes: GlobeCityNode[] = [];
    for (const [city, cityTrips] of byCity.entries()) {
      const [lon, lat] = resolveCityCoord(city);
      const primaryTrip = cityTrips[0];
      const memory = getTripMemoryOverview(primaryTrip.id);
      const explicitCover = getTripExplicitCover(primaryTrip);
      const coverUrl =
        memory.previewPhoto ||
        explicitCover ||
        resolveCoverImage(city, primaryTrip.title);

      nodes.push({
        id: `${city}-${primaryTrip.id}`,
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
  }, [trips, memoryRevision]);

  // 多城行程航线
  const routeArcs = useMemo<Array<{ from: GlobeCityNode; to: GlobeCityNode }>>(() => {
    const byCityName = new Map(cityNodes.map((n) => [n.city, n]));
    const arcs: Array<{ from: GlobeCityNode; to: GlobeCityNode }> = [];
    const seen = new Set<string>();
    for (const trip of trips) {
      const names = extractCitiesFromSummary(trip.city, trip.title);
      for (let i = 0; i < names.length - 1; i++) {
        const a = byCityName.get(names[i]);
        const b = byCityName.get(names[i + 1]);
        if (!a || !b || a.city === b.city) continue;
        const key = [a.city, b.city].sort().join('->');
        if (seen.has(key)) continue;
        seen.add(key);
        arcs.push({ from: a, to: b });
      }
    }
    return arcs;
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
      cityCount: cityNodes.length,
      tripCount: trips.length,
      totalCheckIns,
      totalPhotos,
    };
  }, [trips, cityNodes, memoryRevision]);

  const onOpenTripRef = useRef(onOpenTrip);
  onOpenTripRef.current = onOpenTrip;
  const cityNodesRef = useRef(cityNodes);
  cityNodesRef.current = cityNodes;
  const routeArcsRef = useRef(routeArcs);
  routeArcsRef.current = routeArcs;

  const syncFootprintLayersRef = useRef<(() => void) | null>(null);

  // 初始化 MapLibre GL 3D 真实卫星地球（按需实时流式加载从太空到街区的瓦片，零本地存储占用）
  useEffect(() => {
    const mountEl = mapMountRef.current;
    if (!mountEl) return;

    const map = new maplibregl.Map({
      container: mountEl,
      center: [107.5, 29.5], // 初始聚焦中国与东亚大陆
      zoom: 2.05,
      minZoom: 1.35,
      maxZoom: 17.5,
      pitch: 0,
      bearing: 0,
      attributionControl: false,
      dragRotate: true,
      pitchWithRotate: true,
      style: {
        version: 8,
        projection: { type: 'globe' },
        sky: {
          'sky-color': '#0A1935',
          'sky-horizon-blend': 0.55,
          'horizon-color': '#2B6CB0',
          'horizon-fog-blend': 0.35,
          'fog-color': '#102442',
          'fog-ground-blend': 0.2,
          'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.9, 5, 0.65, 9, 0],
        },
        sources: {
          'amap-satellite': {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            ],
            tileSize: 256,
            maxzoom: 18,
          },
          'amap-labels': {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
            ],
            tileSize: 256,
            maxzoom: 18,
          },
          'amap-street': {
            type: 'raster',
            tiles: [
              'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
            ],
            tileSize: 256,
            maxzoom: 18,
          },
          'footprint-points': {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          },
          'footprint-arcs': {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          },
        },
        layers: [
          {
            id: 'layer-satellite',
            type: 'raster',
            source: 'amap-satellite',
            paint: {
              'raster-fade-duration': 180,
            },
          },
          {
            id: 'layer-street',
            type: 'raster',
            source: 'amap-street',
            layout: {
              visibility: 'none',
            },
            paint: {
              'raster-fade-duration': 180,
            },
          },
          {
            id: 'layer-labels',
            type: 'raster',
            source: 'amap-labels',
            paint: {
              'raster-opacity': [
                'interpolate',
                ['linear'],
                ['zoom'],
                1.5,
                0.72,
                5.5,
                0.95,
                11,
                1.0,
              ],
              'raster-fade-duration': 150,
            },
          },
          // 多城足迹航线外晕
          {
            id: 'layer-arcs-glow',
            type: 'line',
            source: 'footprint-arcs',
            layout: {
              'line-cap': 'round',
              'line-join': 'round',
            },
            paint: {
              'line-color': '#F59E0B',
              'line-width': ['interpolate', ['linear'], ['zoom'], 1.5, 5, 8, 7, 13, 4],
              'line-blur': 4,
              'line-opacity': ['interpolate', ['linear'], ['zoom'], 1.5, 0.55, 10, 0.35, 14, 0.15],
            },
          },
          // 多城足迹航线主线
          {
            id: 'layer-arcs-core',
            type: 'line',
            source: 'footprint-arcs',
            layout: {
              'line-cap': 'round',
              'line-join': 'round',
            },
            paint: {
              'line-color': '#FDE68A',
              'line-width': ['interpolate', ['linear'], ['zoom'], 1.5, 1.8, 8, 2.4, 13, 1.8],
              'line-opacity': ['interpolate', ['linear'], ['zoom'], 1.5, 0.9, 12, 0.6, 15, 0.25],
            },
          },
          // 点亮去过的城市外层暖金光晕（远景明显点亮区域，拉近看街区时柔和收敛不挡道路）
          {
            id: 'layer-footprint-aura-outer',
            type: 'circle',
            source: 'footprint-points',
            paint: {
              'circle-radius': [
                'interpolate',
                ['linear'],
                ['zoom'],
                1.5,
                22,
                5,
                34,
                10,
                42,
                14,
                24,
              ],
              'circle-color': '#F59E0B',
              'circle-blur': 1.0,
              'circle-opacity': [
                'interpolate',
                ['linear'],
                ['zoom'],
                1.5,
                0.52,
                8,
                0.42,
                13,
                0.22,
                16,
                0.1,
              ],
            },
          },
          // 点亮城市内层暖亮核心光斑
          {
            id: 'layer-footprint-aura-inner',
            type: 'circle',
            source: 'footprint-points',
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.5, 9, 6, 13, 12, 11],
              'circle-color': '#FEF08A',
              'circle-blur': 0.65,
              'circle-opacity': ['interpolate', ['linear'], ['zoom'], 1.5, 0.85, 12, 0.55, 16, 0.2],
            },
          },
        ],
      },
    });

    mapRef.current = map;

    const rebuildFootprintDataAndMarkers = () => {
      const nodes = cityNodesRef.current;
      const arcs = routeArcsRef.current;

      const pointSource = map.getSource('footprint-points') as maplibregl.GeoJSONSource | undefined;
      if (pointSource) {
        pointSource.setData({
          type: 'FeatureCollection',
          features: nodes.map((n) => ({
            type: 'Feature',
            properties: { id: n.id, city: n.city },
            geometry: { type: 'Point', coordinates: [n.lon, n.lat] },
          })),
        });
      }

      const arcSource = map.getSource('footprint-arcs') as maplibregl.GeoJSONSource | undefined;
      if (arcSource) {
        arcSource.setData({
          type: 'FeatureCollection',
          features: arcs.map((a) => ({
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: buildGreatCircleArc([a.from.lon, a.from.lat], [a.to.lon, a.to.lat]),
            },
          })),
        });
      }

      // 清理旧的 DOM 交互标点并按当前城市足迹重建
      markersRef.current.splice(0).forEach((m) => m.remove());

      for (const node of nodes) {
        const el = document.createElement('button');
        el.type = 'button';
        el.setAttribute('aria-label', `查看 ${node.city} 行程`);
        el.className = 'group flex items-center gap-1.5 cursor-pointer focus:outline-none';
        el.style.transform = 'translate(-50%, -50%)';

        const dot = document.createElement('span');
        dot.className =
          'w-3 h-3 rounded-full bg-[#FFFBEB] border-2 border-[#F59E0B] shadow-[0_0_12px_rgba(251,191,36,0.95)] shrink-0 transition-transform duration-150 group-hover:scale-125';

        const tag = document.createElement('span');
        tag.textContent = node.city;
        tag.className =
          'px-2 py-0.5 rounded-full bg-[#091224]/90 group-hover:bg-amber-400 text-amber-100 group-hover:text-[#081224] border border-amber-300/45 text-[11px] font-semibold tracking-wide shadow-[0_4px_12px_rgba(0,0,0,0.45)] whitespace-nowrap transition-colors duration-150';

        el.appendChild(dot);
        el.appendChild(tag);

        el.addEventListener('mouseenter', () => {
          const containerRect = containerRef.current?.getBoundingClientRect();
          const elRect = el.getBoundingClientRect();
          if (!containerRect) return;
          setHoveredInfo({
            node,
            x: elRect.left - containerRect.left + elRect.width / 2,
            y: elRect.top - containerRect.top,
          });
        });

        el.addEventListener('mousemove', (ev) => {
          const containerRect = containerRef.current?.getBoundingClientRect();
          if (!containerRect) return;
          setHoveredInfo({
            node,
            x: ev.clientX - containerRect.left,
            y: ev.clientY - containerRect.top,
          });
        });

        el.addEventListener('mouseleave', () => {
          setHoveredInfo((prev) => (prev?.node.id === node.id ? null : prev));
        });

        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          setFocusedNode(node);
          map.flyTo({
            center: [node.lon, node.lat],
            zoom: Math.max(map.getZoom(), 9.5),
            pitch: 32,
            duration: 620,
            essential: true,
          });
          window.setTimeout(() => {
            onOpenTripRef.current(node.primaryTrip.id);
          }, 560);
        });

        const marker = new maplibregl.Marker({
          element: el,
          anchor: 'center',
        })
          .setLngLat([node.lon, node.lat])
          .addTo(map);

        markersRef.current.push(marker);
      }
    };

    syncFootprintLayersRef.current = rebuildFootprintDataAndMarkers;

    map.on('style.load', () => {
      map.setProjection({ type: 'globe' });
      rebuildFootprintDataAndMarkers();
    });

    map.on('zoom', () => {
      setCurrentZoom(map.getZoom());
    });

    map.on('pitch', () => {
      setIsTilted(map.getPitch() > 15);
    });

    map.on('movestart', () => {
      setHoveredInfo(null);
    });

    // 静默捕获偶发的瓦片网络抖动/取消错误，避免打断 3D 地球交互
    map.on('error', () => {
      // no-op: keep globe responsive if a single tile request aborts or times out
    });

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(mountEl);

    return () => {
      resizeObserver.disconnect();
      markersRef.current.splice(0).forEach((m) => m.remove());
      syncFootprintLayersRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // 行程或打卡/总结更新时，无闪烁刷新足迹光点与航线
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    syncFootprintLayersRef.current?.();
  }, [cityNodes, routeArcs]);

  // 切换底图（实景卫星 / 中文标准地图）与路网标注开关
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    if (map.getLayer('layer-satellite')) {
      map.setLayoutProperty(
        'layer-satellite',
        'visibility',
        baseLayer === 'satellite' ? 'visible' : 'none',
      );
    }
    if (map.getLayer('layer-street')) {
      map.setLayoutProperty(
        'layer-street',
        'visibility',
        baseLayer === 'street' ? 'visible' : 'none',
      );
    }
    if (map.getLayer('layer-labels')) {
      map.setLayoutProperty(
        'layer-labels',
        'visibility',
        baseLayer === 'satellite' && showRoadLabels ? 'visible' : 'none',
      );
    }
  }, [baseLayer, showRoadLabels]);

  // 全屏展开切换后及时同步画布尺寸
  useEffect(() => {
    const timer = window.setTimeout(() => {
      mapRef.current?.resize();
    }, 260);
    return () => window.clearTimeout(timer);
  }, [isExpanded]);

  const handleFlyToCityStreet = (node: GlobeCityNode) => {
    const map = mapRef.current;
    if (!map) return;
    setFocusedNode(node);
    map.flyTo({
      center: [node.lon, node.lat],
      zoom: 12.6, // 直接拉近到真实城市城区与街区实景
      pitch: 36,
      bearing: 0,
      duration: 1350,
      essential: true,
    });
  };

  const handleResetGlobe = () => {
    const map = mapRef.current;
    if (!map) return;
    setFocusedNode(null);
    map.flyTo({
      center: [107.5, 29.5],
      zoom: 2.05,
      pitch: 0,
      bearing: 0,
      duration: 1100,
      essential: true,
    });
  };

  const handleToggleTilt = () => {
    const map = mapRef.current;
    if (!map) return;
    const nextPitch = map.getPitch() > 15 ? 0 : 45;
    map.easeTo({ pitch: nextPitch, duration: 500 });
  };

  // 悬停概要浮卡防溢出定位
  const tooltipStyle = useMemo(() => {
    if (!hoveredInfo || !containerRef.current) return null;
    const rect = containerRef.current.getBoundingClientRect();
    const cardW = 312;
    const cardH = 264;
    const preferLeft = hoveredInfo.x + 22;
    const left =
      preferLeft + cardW > rect.width - 16
        ? Math.max(16, hoveredInfo.x - cardW - 22)
        : Math.max(16, preferLeft);
    const top = Math.min(Math.max(16, hoveredInfo.y - 42), Math.max(16, rect.height - cardH - 86));
    return { left, top };
  }, [hoveredInfo]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full overflow-hidden rounded-[28px] border border-white/10 shadow-[0_24px_70px_rgba(4,9,20,0.28)] select-none transition-all duration-300 ${
        isExpanded
          ? 'fixed inset-4 z-50 h-[calc(100vh-2rem)]'
          : 'h-[480px] sm:h-[540px]'
      }`}
      style={{
        background:
          'radial-gradient(ellipse at 50% 44%, #0B1933 0%, #050B18 60%, #02050B 100%)',
      }}
    >
      {/* 独立 MapLibre 3D WebGL 挂载容器 */}
      <div ref={mapMountRef} className="absolute inset-0 w-full h-full" />

      {/* 顶部极简标题徽章（左上角，零遮挡中央地球视口） */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 rounded-2xl bg-[#081224]/88 border border-white/12 px-3.5 py-2.5 flex flex-col gap-0.5 shadow-lg">
        <div className="inline-flex items-center gap-2 text-white">
          <Compass className="w-4 h-4 text-amber-300 shrink-0" />
          <span className="text-sm font-semibold tracking-tight">我的旅行足迹地球</span>
          <span className="text-[11px] font-medium text-sky-300 tabular-nums">
            · {getZoomScaleLabel(currentZoom)}
          </span>
        </div>
        <div className="text-[11px] text-slate-300/90 tabular-nums">
          {stats.cityCount > 0 ? (
            <>
              已点亮 {stats.cityCount} 座城市 · {stats.tripCount} 份行程
              {stats.totalCheckIns > 0 ? ` · ${stats.totalCheckIns} 处打卡` : ''}
              {stats.totalPhotos > 0 ? ` · ${stats.totalPhotos} 张回忆照` : ''}
            </>
          ) : (
            '暂无足迹'
          )}
        </div>
      </div>

      {/* 悬停足迹城市概要浮卡（纯深色高对比面板，无 backdrop-filter） */}
      {hoveredInfo && tooltipStyle && (
        <div
          style={{ left: tooltipStyle.left, top: tooltipStyle.top }}
          className="pointer-events-none absolute z-20 w-[312px] rounded-2xl bg-[#0B1324]/96 border border-white/15 shadow-[0_18px_48px_rgba(0,0,0,0.55)] overflow-hidden text-white"
        >
          <div className="relative h-28 w-full overflow-hidden bg-slate-900">
            <SceneryImage
              src={hoveredInfo.node.coverUrl}
              alt={hoveredInfo.node.city}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B1324] via-[#0B1324]/30 to-transparent" />
            <div className="absolute bottom-2.5 left-3.5 right-3.5 flex items-end justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-amber-300 font-medium flex items-center gap-1.5">
                  <span>{hoveredInfo.node.city}</span>
                  {hoveredInfo.node.memory.mood && <span>· {hoveredInfo.node.memory.mood}</span>}
                  {hoveredInfo.node.memory.rating ? (
                    <span className="inline-flex items-center gap-0.5">
                      <Star className="w-3 h-3 fill-amber-300 text-amber-300" />
                      {hoveredInfo.node.memory.rating}
                    </span>
                  ) : null}
                </div>
                <div className="text-sm font-semibold truncate mt-0.5">
                  {hoveredInfo.node.primaryTrip.title}
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-white/80 shrink-0" />
            </div>
          </div>

          <div className="p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-300 tabular-nums">
              <span className="flex items-center gap-1">
                <Calendar className="w-3 h-3 text-sky-300" />
                {hoveredInfo.node.primaryTrip.startDate} – {hoveredInfo.node.primaryTrip.endDate}
              </span>
              <span className="flex items-center gap-1 text-emerald-300">
                <Camera className="w-3 h-3" />
                {hoveredInfo.node.memory.checkedInCount} 打卡 · {hoveredInfo.node.memory.photoCount} 图
              </span>
            </div>

            {hoveredInfo.node.memory.summaryText && (
              <p className="text-xs text-slate-200/95 leading-relaxed line-clamp-3">
                “{hoveredInfo.node.memory.summaryText}”
              </p>
            )}
            {hoveredInfo.node.trips.length > 1 && (
              <div className="text-[11px] text-slate-400">共 {hoveredInfo.node.trips.length} 份行程</div>
            )}
          </div>
        </div>
      )}

      {/* 底部可折叠统一控制栏（支持一键飞入城市街区、底图切换、缩放、倾斜与重置地球） */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[95%]">
        {/* 当从底部栏飞入某座城市街区时，提供一键进入行程的轻量提示条 */}
        {focusedNode && currentZoom > 7.5 && (
          <div className="mb-2 px-3.5 py-1.5 rounded-full bg-[#0B1324]/95 border border-amber-300/35 text-xs text-white flex items-center gap-2.5 shadow-lg">
            <span className="text-amber-300 font-medium">{focusedNode.city}街区实景</span>
            <span className="text-slate-300 truncate max-w-[180px] hidden sm:inline">
              {focusedNode.primaryTrip.title}
            </span>
            <button
              type="button"
              onClick={() => onOpenTrip(focusedNode.primaryTrip.id)}
              className="px-2.5 py-0.5 rounded-full bg-amber-400 hover:bg-amber-300 text-[#081224] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
            >
              进入行程
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="mb-1.5 px-3 py-1 rounded-full bg-[#0B1324]/92 hover:bg-[#13203B] border border-white/15 text-[11px] font-medium text-slate-200 flex items-center gap-1 cursor-pointer transition-colors"
        >
          {dockOpen ? (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              收起控制栏
            </>
          ) : (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              展开地球控制
            </>
          )}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-2 rounded-2xl bg-[#0B1324]/94 border border-white/15 shadow-[0_14px_38px_rgba(0,0,0,0.48)]">
            {/* 点击城市快速飞入该城市的真实街区视图 */}
            {cityNodes.length > 0 && (
              <div className="flex items-center gap-1 max-w-[300px] sm:max-w-[380px] overflow-x-auto pr-1">
                {cityNodes.map((node) => {
                  const isActive = focusedNode?.id === node.id;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => handleFlyToCityStreet(node)}
                      onDoubleClick={() => onOpenTrip(node.primaryTrip.id)}
                      title={`查看 ${node.city} 街区`}
                      className={`px-2.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-amber-400 text-[#081224]'
                          : 'bg-white/8 hover:bg-white/16 text-slate-100'
                      }`}
                    >
                      {node.city}
                    </button>
                  );
                })}
              </div>
            )}

            {cityNodes.length > 0 && <div className="h-5 w-px bg-white/12 mx-0.5 hidden sm:block" />}

            {/* 实景卫星 / 中文地图 / 路网开关 */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setBaseLayer((prev) => (prev === 'satellite' ? 'street' : 'satellite'))
                }
                title={baseLayer === 'satellite' ? '切换为标准中文地图' : '切换为真实卫星影像'}
                className="px-2.5 py-1.5 rounded-xl bg-white/8 hover:bg-white/16 text-slate-100 text-xs font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
              >
                {baseLayer === 'satellite' ? (
                  <>
                    <Satellite className="w-3.5 h-3.5 text-sky-300" />
                    卫星
                  </>
                ) : (
                  <>
                    <MapIcon className="w-3.5 h-3.5 text-emerald-300" />
                    地图
                  </>
                )}
              </button>

              {baseLayer === 'satellite' && (
                <button
                  type="button"
                  onClick={() => setShowRoadLabels((v) => !v)}
                  title="显示或隐藏中文地名与路网标注"
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                    showRoadLabels
                      ? 'bg-sky-500/25 text-sky-200 border border-sky-400/30'
                      : 'bg-white/8 hover:bg-white/16 text-slate-300'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  路网
                </button>
              )}
            </div>

            <div className="h-5 w-px bg-white/12 mx-0.5 hidden sm:block" />

            {/* 放大、缩小、3D倾斜、回到太空全景、全屏 */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => mapRef.current?.zoomIn({ duration: 360 })}
                title="放大查看城市与街区"
                className="p-2 rounded-xl bg-white/8 hover:bg-white/16 text-slate-100 cursor-pointer transition-colors"
                aria-label="放大"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => mapRef.current?.zoomOut({ duration: 360 })}
                title="缩小回到地球全景"
                className="p-2 rounded-xl bg-white/8 hover:bg-white/16 text-slate-100 cursor-pointer transition-colors"
                aria-label="缩小"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleToggleTilt}
                title={isTilted ? '切换为垂直俯视' : '切换为 3D 倾斜视角'}
                className={`px-2 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer transition-colors ${
                  isTilted
                    ? 'bg-amber-400 text-[#081224]'
                    : 'bg-white/8 hover:bg-white/16 text-slate-100'
                }`}
              >
                3D
              </button>
              <button
                type="button"
                onClick={handleResetGlobe}
                title="回到太空地球全景"
                className="p-2 rounded-xl bg-white/8 hover:bg-white/16 text-slate-100 cursor-pointer transition-colors"
                aria-label="回到地球全景"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setIsExpanded((v) => !v)}
                title={isExpanded ? '退出全屏' : '全屏探索地球'}
                className="p-2 rounded-xl bg-white/8 hover:bg-white/16 text-slate-100 cursor-pointer transition-colors"
                aria-label={isExpanded ? '退出全屏' : '全屏探索地球'}
              >
                {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
