import type { Place } from '../sdk/index.js';
import type { AmapClientConfig } from '../config/env.js';

/**
 * 高德地图 JS API 2.0 精简类型声明（仅覆盖本项目使用的矢量底图、热点点击、检索、标记与折线能力）
 */
export interface AMapLngLat {
  getLng(): number;
  getLat(): number;
  lng: number;
  lat: number;
}

export interface AMapPixel {
  getX(): number;
  getY(): number;
  x: number;
  y: number;
}

export interface AMapHotspotEvent {
  id: string;
  name: string;
  lnglat: AMapLngLat;
}

export interface AMapClickEvent {
  lnglat: AMapLngLat;
}

export interface AMapOverlay {
  setMap?(map: AMapMapInstance | null): void;
  on?(event: string, handler: (ev: unknown) => void): void;
}

export interface AMapMapInstance {
  destroy(): void;
  getZoom(): number;
  setZoom(zoom: number, immediately?: boolean): void;
  zoomIn(): void;
  zoomOut(): void;
  setCenter(center: [number, number], immediately?: boolean): void;
  setZoomAndCenter(zoom: number, center: [number, number], immediately?: boolean, duration?: number): void;
  setMapStyle(style: string): void;
  setFitView(
    overlays?: AMapOverlay[] | null,
    immediately?: boolean,
    avoid?: [number, number, number, number],
    maxZoom?: number,
  ): void;
  add(overlays: AMapOverlay | AMapOverlay[]): void;
  remove(overlays: AMapOverlay | AMapOverlay[]): void;
  clearMap(): void;
  lngLatToContainer(lnglat: [number, number]): AMapPixel;
  containerToLngLat(pixel: AMapPixel): AMapLngLat;
  resize?(): void;
  on(event: 'hotspotclick', handler: (ev: AMapHotspotEvent) => void): void;
  on(event: 'click', handler: (ev: AMapClickEvent) => void): void;
  on(event: string, handler: (...args: any[]) => void): void;
  off(event: string, handler: (...args: any[]) => void): void;
  getContainer(): HTMLElement;
  setDefaultCursor(cursor: string): void;
}

export interface AMapPoiRaw {
  id?: string;
  name?: string;
  address?: string;
  type?: string;
  cityname?: string;
  adname?: string;
  adcode?: string;
  location?: AMapLngLat | { lng: number; lat: number };
  photos?: Array<{ url?: string }>;
  deep_info?: {
    rating?: string;
    cost?: string;
    opentime?: string;
  };
  biz_ext?: {
    rating?: string | string[];
    cost?: string | string[];
  };
}

export interface AMapNamespace {
  Map: new (container: HTMLElement, opts: Record<string, unknown>) => AMapMapInstance;
  Marker: new (opts: Record<string, unknown>) => AMapOverlay;
  Polyline: new (opts: Record<string, unknown>) => AMapOverlay;
  Pixel: new (x: number, y: number) => AMapPixel;
  TileLayer: {
    Satellite: new (opts?: Record<string, unknown>) => AMapOverlay;
    RoadNet: new (opts?: Record<string, unknown>) => AMapOverlay;
  };
  PlaceSearch: new (opts?: Record<string, unknown>) => {
    search: (
      keyword: string,
      callback: (status: string, result: { poiList?: { pois?: AMapPoiRaw[] } }) => void,
    ) => void;
    getDetails: (
      poiId: string,
      callback: (status: string, result: { poiList?: { pois?: AMapPoiRaw[] } }) => void,
    ) => void;
  };
  Geocoder: new (opts?: Record<string, unknown>) => {
    getAddress: (
      lnglat: [number, number],
      callback: (
        status: string,
        result: {
          regeocode?: {
            formattedAddress?: string;
            aois?: Array<{ name?: string }>;
            pois?: Array<{ name?: string; address?: string; type?: string }>;
            addressComponent?: {
              city?: string;
              province?: string;
              district?: string;
              township?: string;
              street?: string;
              streetNumber?: string;
            };
          };
        },
      ) => void,
    ) => void;
  };
}

declare global {
  interface Window {
    AMap?: AMapNamespace;
    _AMapSecurityConfig?: {
      securityJsCode?: string;
      serviceHost?: string;
    };
  }
}

let cachedPromise: Promise<AMapNamespace> | null = null;
let loadedKeySignature = '';

const AMAP_PLUGINS = [
  'AMap.PlaceSearch',
  'AMap.Geocoder',
  'AMap.AutoComplete',
].join(',');

/**
 * 动态加载高德地图 JS API 2.0（自动注入安全密钥配置，失败后允许重试）。
 */
export function loadAMapJsApi(config: AmapClientConfig): Promise<AMapNamespace> {
  if (!config.configured) {
    return Promise.reject(new Error('高德 JS API 未配置'));
  }

  const signature = `${config.jsKey}|${config.securityJsCode}|${config.serviceHost}`;
  if (typeof window !== 'undefined' && window.AMap && loadedKeySignature === signature) {
    return Promise.resolve(window.AMap);
  }
  if (cachedPromise && loadedKeySignature === signature) {
    return cachedPromise;
  }

  loadedKeySignature = signature;
  cachedPromise = new Promise<AMapNamespace>((resolve, reject) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      reject(new Error('仅支持在浏览器环境加载高德 JS API'));
      return;
    }

    // 必须在加载高德脚本前注入安全密钥或代理地址
    window._AMapSecurityConfig = config.serviceHost
      ? { serviceHost: config.serviceHost }
      : { securityJsCode: config.securityJsCode };

    const existing = document.getElementById('lvtu-amap-js-sdk') as HTMLScriptElement | null;
    if (existing) {
      existing.remove();
    }

    const script = document.createElement('script');
    script.id = 'lvtu-amap-js-sdk';
    script.type = 'text/javascript';
    script.async = true;
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(config.jsKey)}&plugin=${encodeURIComponent(AMAP_PLUGINS)}`;

    const timeoutId = window.setTimeout(() => {
      cachedPromise = null;
      reject(new Error('高德 JS API 2.0 加载超时'));
    }, 10000);

    script.onload = () => {
      window.clearTimeout(timeoutId);
      if (window.AMap) {
        resolve(window.AMap);
      } else {
        cachedPromise = null;
        reject(new Error('高德 JS API 脚本已加载但未暴露 window.AMap'));
      }
    };

    script.onerror = () => {
      window.clearTimeout(timeoutId);
      cachedPromise = null;
      reject(new Error('高德 JS API 2.0 脚本加载失败'));
    };

    document.head.appendChild(script);
  });

  return cachedPromise;
}

function readLngLat(loc: AMapPoiRaw['location'], fallbackLng: number, fallbackLat: number): [number, number] {
  if (!loc) return [fallbackLng, fallbackLat];
  const lng = typeof (loc as AMapLngLat).getLng === 'function' ? (loc as AMapLngLat).getLng() : loc.lng;
  const lat = typeof (loc as AMapLngLat).getLat === 'function' ? (loc as AMapLngLat).getLat() : loc.lat;
  return [
    Number.isFinite(lng) ? Number(lng.toFixed(6)) : fallbackLng,
    Number.isFinite(lat) ? Number(lat.toFixed(6)) : fallbackLat,
  ];
}

function normalizeScalar(val: string | string[] | undefined): string | null {
  if (!val) return null;
  const s = Array.isArray(val) ? val[0] : val;
  if (!s || s === '[]') return null;
  return String(s).trim() || null;
}

function mapRawPoiToPlace(
  raw: AMapPoiRaw,
  fallbackName: string,
  fallbackLng: number,
  fallbackLat: number,
  fallbackCity: string,
): Place {
  const [lng, lat] = readLngLat(raw.location, fallbackLng, fallbackLat);
  const photos = (raw.photos ?? [])
    .map((p) => p.url)
    .filter((u): u is string => Boolean(u && u.startsWith('http')));
  const rating = normalizeScalar(raw.deep_info?.rating ?? raw.biz_ext?.rating);
  const costRaw = normalizeScalar(raw.deep_info?.cost ?? raw.biz_ext?.cost);
  const costHint = costRaw ? (costRaw.includes('¥') || costRaw.includes('元') ? costRaw : `约 ¥${costRaw}`) : null;
  const addressParts = [raw.cityname, raw.adname, raw.address].filter(Boolean);
  const fullAddress =
    raw.address && (raw.cityname || raw.adname)
      ? `${raw.cityname ?? ''}${raw.adname ?? ''}${raw.address}`
      : addressParts.join('') || `${fallbackCity}地图地标`;

  return {
    id: raw.id || `AMAP_${Math.round(lng * 1e5)}_${Math.round(lat * 1e5)}`,
    name: raw.name?.trim() || fallbackName,
    address: fullAddress,
    longitude: lng,
    latitude: lat,
    city: raw.cityname || fallbackCity,
    adcode: raw.adcode || null,
    type: raw.type || '地图地标',
    imageUrls: photos,
    source: 'AMAP_JS_2',
    rating,
    costHint,
  };
}

/**
 * 根据高德地图热点点击返回的 poiId 查询完整 POI 详情（名称、地址、分类、评分、照片、坐标）。
 */
export function amapGetPoiDetails(
  AMap: AMapNamespace,
  poiId: string,
  fallbackName: string,
  fallbackLng: number,
  fallbackLat: number,
  cityName: string,
): Promise<Place> {
  return new Promise<Place>((resolve) => {
    const fallbackPlace: Place = {
      id: poiId || `AMAP_HOTSPOT_${Date.now().toString(36)}`,
      name: fallbackName,
      address: `${cityName}地图热点位置`,
      longitude: Number(fallbackLng.toFixed(6)),
      latitude: Number(fallbackLat.toFixed(6)),
      city: cityName,
      adcode: null,
      type: '地图地标',
      imageUrls: [],
      source: 'AMAP_JS_2',
    };

    try {
      const placeSearch = new AMap.PlaceSearch({
        city: cityName || '全国',
        extensions: 'all',
      });
      placeSearch.getDetails(poiId, (status, result) => {
        const first = result?.poiList?.pois?.[0];
        if (status === 'complete' && first) {
          resolve(mapRawPoiToPlace(first, fallbackName, fallbackLng, fallbackLat, cityName));
        } else {
          resolve(fallbackPlace);
        }
      });
    } catch {
      resolve(fallbackPlace);
    }
  });
}

/**
 * 使用高德 JS API 2.0 原生 PlaceSearch 检索真实地点（含地铁站、高校、商场、餐厅、景点）。
 */
export function amapSearchPlaces(
  AMap: AMapNamespace,
  keyword: string,
  cityName: string,
  pageSize = 12,
): Promise<Place[]> {
  return new Promise<Place[]>((resolve) => {
    try {
      const placeSearch = new AMap.PlaceSearch({
        city: cityName || '全国',
        citylimit: false,
        pageSize,
        extensions: 'all',
      });
      placeSearch.search(keyword, (status, result) => {
        const pois = result?.poiList?.pois ?? [];
        if (status === 'complete' && pois.length > 0) {
          resolve(
            pois.map((raw) =>
              mapRawPoiToPlace(raw, raw.name || keyword, 0, 0, cityName),
            ),
          );
        } else {
          resolve([]);
        }
      });
    } catch {
      resolve([]);
    }
  });
}

/**
 * 使用高德 JS API 2.0 原生 Geocoder 反向解析点击坐标的真实中文地名与门牌地址。
 */
export function amapReverseGeocode(
  AMap: AMapNamespace,
  lng: number,
  lat: number,
  cityName: string,
): Promise<{ name: string; address: string; type: string } | null> {
  return new Promise((resolve) => {
    try {
      const geocoder = new AMap.Geocoder({
        city: cityName || '全国',
        radius: 150,
        extensions: 'all',
      });
      geocoder.getAddress([lng, lat], (status, result) => {
        const regeo = result?.regeocode;
        if (status === 'complete' && regeo) {
          const topPoi = regeo.pois?.[0];
          const topAoi = regeo.aois?.[0];
          const name =
            topPoi?.name ||
            topAoi?.name ||
            regeo.addressComponent?.street ||
            regeo.formattedAddress ||
            `${cityName}地图位置`;
          resolve({
            name,
            address: regeo.formattedAddress || topPoi?.address || `${cityName}地图位置`,
            type: topPoi?.type || '地图地标',
          });
        } else {
          resolve(null);
        }
      });
    } catch {
      resolve(null);
    }
  });
}
