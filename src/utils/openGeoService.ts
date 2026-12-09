import type { Place, Route, TransportMode } from '../sdk/index.js';
import { resolveCityCoord } from './chinaCities.js';

const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;

function outOfChina(lng: number, lat: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret =
    -100.0 +
    2.0 * x +
    3.0 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320.0 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret =
    300.0 +
    x +
    2.0 * y +
    0.1 * x * x +
    0.1 * x * y +
    0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

/**
 * 标准 WGS-84（OSM / OSRM）转 GCJ-02（高德底图坐标系）。
 * 中国大陆以外坐标自动保持原样。
 */
export function wgs84ToGcj02(lng: number, lat: number): [number, number] {
  if (outOfChina(lng, lat)) return [lng, lat];
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return [Number((lng + dLng).toFixed(6)), Number((lat + dLat).toFixed(6))];
}

/**
 * 标准 GCJ-02（高德底图坐标系）转 WGS-84（OSM / OSRM 查询坐标系）。
 */
export function gcj02ToWgs84(lng: number, lat: number): [number, number] {
  if (outOfChina(lng, lat)) return [lng, lat];
  const [gLng, gLat] = wgs84ToGcj02(lng, lat);
  return [
    Number((lng * 2 - gLng).toFixed(6)),
    Number((lat * 2 - gLat).toFixed(6)),
  ];
}

function approxMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dx = (lng2 - lng1) * 111000 * Math.cos(((lat1 + lat2) * Math.PI) / 360);
  const dy = (lat2 - lat1) * 111000;
  return Math.hypot(dx, dy);
}

interface NominatimAddress {
  road?: string;
  pedestrian?: string;
  house_number?: string;
  neighbourhood?: string;
  suburb?: string;
  borough?: string;
  city_district?: string;
  district?: string;
  county?: string;
  city?: string;
  town?: string;
  state?: string;
  country?: string;
}

interface NominatimItem {
  place_id: number;
  osm_type?: string;
  osm_id?: number;
  lat: string;
  lon: string;
  category?: string;
  type?: string;
  addresstype?: string;
  name?: string;
  display_name?: string;
  importance?: number;
  address?: NominatimAddress;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    osm_type?: string;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    locality?: string;
    city?: string;
    county?: string;
    state?: string;
  };
}

function translateOsmType(category?: string, type?: string): { label: string; rankBonus: number } {
  const cat = (category || '').toLowerCase();
  const tp = (type || '').toLowerCase();

  if (tp === 'university' || tp === 'college') return { label: '科教文化服务;高校校园', rankBonus: 35 };
  if (tp === 'school') return { label: '科教文化服务;学校', rankBonus: 20 };
  if (tp === 'museum' || tp === 'gallery') return { label: '科教文化服务;博物馆', rankBonus: 32 };
  if (cat === 'tourism' || tp === 'attraction' || tp === 'viewpoint') {
    return { label: '风景名胜;热门景点', rankBonus: 34 };
  }
  if (tp === 'park' || tp === 'garden' || tp === 'nature_reserve') {
    return { label: '风景名胜;公园绿地', rankBonus: 28 };
  }
  if (tp === 'hotel' || tp === 'motel' || tp === 'hostel' || tp === 'guest_house') {
    return { label: '住宿服务;酒店民宿', rankBonus: 26 };
  }
  if (tp === 'restaurant' || tp === 'cafe' || tp === 'fast_food' || tp === 'food_court') {
    return { label: '餐饮服务;餐厅美食', rankBonus: 25 };
  }
  if (tp === 'mall' || tp === 'department_store' || cat === 'shop') {
    return { label: '购物服务;商业地标', rankBonus: 20 };
  }
  if (cat === 'historic' || tp === 'monument' || tp === 'memorial' || tp === 'temple') {
    return { label: '风景名胜;历史遗迹', rankBonus: 30 };
  }
  if (cat === 'railway' || tp === 'station' || tp === 'subway_entrance') {
    return { label: '交通设施服务;地铁/车站', rankBonus: 8 };
  }
  if (tp === 'bus_stop') {
    return { label: '交通设施服务;公交站', rankBonus: -10 };
  }
  if (cat === 'building' || cat === 'amenity' || cat === 'leisure') {
    return { label: '城市地标;公共场所', rankBonus: 18 };
  }
  return { label: '城市地标;地点', rankBonus: 10 };
}

function buildChineseAddress(addr?: NominatimAddress, displayName?: string, fallbackCity?: string): string {
  if (addr) {
    const parts: string[] = [];
    const city = addr.city || addr.town || fallbackCity || '';
    const district = addr.city_district || addr.district || addr.county || addr.borough || '';
    const suburb = addr.suburb || addr.neighbourhood || '';
    const road = addr.road || addr.pedestrian || '';
    const num = addr.house_number || '';

    for (const seg of [city, district, suburb, `${road}${num}`]) {
      const clean = seg.trim();
      if (clean && !parts.some((p) => p.includes(clean) || clean.includes(p))) {
        parts.push(clean);
      }
    }
    if (parts.length > 0) return parts.join('');
  }
  if (displayName) {
    const tokens = displayName
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && s !== '中国' && !/^\d{5,6}$/.test(s));
    if (tokens.length > 1) {
      return tokens.slice(1).reverse().slice(-4).join('');
    }
    return tokens[0] || fallbackCity || '';
  }
  return fallbackCity || '';
}

function formatPoiName(rawName: string, category?: string, type?: string): string {
  const clean = rawName.trim();
  if (!clean) return clean;
  const cat = (category || '').toLowerCase();
  const tp = (type || '').toLowerCase();
  if (cat === 'railway' && (tp === 'station' || tp === 'subway') && !clean.includes('站')) {
    return `${clean}（地铁站）`;
  }
  if (tp === 'bus_stop' && !clean.includes('站')) {
    return `${clean}（公交站）`;
  }
  return clean;
}

const searchCache = new Map<string, { ts: number; places: Place[] }>();
const CACHE_TTL_MS = 1000 * 60 * 10;

async function queryNominatim(
  query: string,
  viewbox?: string,
  limit = 10,
): Promise<NominatimItem[]> {
  const params = new URLSearchParams({
    format: 'jsonv2',
    addressdetails: '1',
    limit: String(limit),
    q: query,
    'accept-language': 'zh-CN,zh',
  });
  if (viewbox) {
    params.set('viewbox', viewbox);
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as unknown;
    return Array.isArray(data) ? (data as NominatimItem[]) : [];
  } catch {
    return [];
  } finally {
    window.clearTimeout(timer);
  }
}

async function queryPhoton(
  query: string,
  biasWgs?: [number, number],
  limit = 10,
): Promise<PhotonFeature[]> {
  const params = new URLSearchParams({
    q: query,
    limit: String(limit),
  });
  if (biasWgs) {
    params.set('lon', biasWgs[0].toFixed(4));
    params.set('lat', biasWgs[1].toFixed(4));
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { features?: PhotonFeature[] };
    return Array.isArray(data?.features) ? data.features : [];
  } catch {
    return [];
  } finally {
    window.clearTimeout(timer);
  }
}

function dedupeAndRankPlaces(
  candidates: Array<{ place: Place; score: number }>,
  centerGcj?: [number, number],
): Place[] {
  // 按得分降序排列（优先真实校园/景点/酒店/餐厅，而非公交站）
  const sorted = [...candidates].sort((a, b) => {
    const distBonusA = centerGcj
      ? approxMeters(a.place.latitude, a.place.longitude, centerGcj[1], centerGcj[0]) < 60_000
        ? 25
        : -25
      : 0;
    const distBonusB = centerGcj
      ? approxMeters(b.place.latitude, b.place.longitude, centerGcj[1], centerGcj[0]) < 60_000
        ? 25
        : -25
      : 0;
    return b.score + distBonusB - (a.score + distBonusA);
  });

  const accepted: Place[] = [];
  for (const item of sorted) {
    const normName = item.place.name.replace(/（.*?）|\(.*?\)/g, '').trim().toLowerCase();
    const isDuplicate = accepted.some((existing) => {
      const exNorm = existing.name.replace(/（.*?）|\(.*?\)/g, '').trim().toLowerCase();
      const dist = approxMeters(
        existing.latitude,
        existing.longitude,
        item.place.latitude,
        item.place.longitude,
      );
      return (existing.name === item.place.name && dist < 300) || (normName === exNorm && dist < 120);
    });
    if (!isDuplicate) {
      accepted.push(item.place);
    }
    if (accepted.length >= 8) break;
  }
  return accepted;
}

/**
 * 免费真实地理地点检索（OpenStreetMap Nominatim + Photon 双通道）
 * 自动将 WGS-84 坐标纠偏为 GCJ-02，确保在国内底图上落点精准。
 */
export async function searchRealPlaces(
  city: string,
  keyword: string,
  options?: { category?: string; nearGcj?: [number, number] },
): Promise<Place[]> {
  const cleanKw = keyword.trim();
  const cleanCity = city.trim();
  if (!cleanKw) return [];

  const cacheKey = `${cleanCity}|${cleanKw}|${options?.category ?? ''}|${options?.nearGcj?.join(',') ?? ''}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.places;
  }

  const cityCenterGcj = options?.nearGcj ?? (cleanCity ? resolveCityCoord(cleanCity) : undefined);
  const cityCenterWgs = cityCenterGcj ? gcj02ToWgs84(cityCenterGcj[0], cityCenterGcj[1]) : undefined;
  const viewbox = cityCenterWgs
    ? `${(cityCenterWgs[0] - 0.65).toFixed(4)},${(cityCenterWgs[1] + 0.55).toFixed(4)},${(cityCenterWgs[0] + 0.65).toFixed(4)},${(cityCenterWgs[1] - 0.55).toFixed(4)}`
    : undefined;

  const queryWithCity =
    cleanCity && !cleanKw.includes(cleanCity) ? `${cleanCity} ${cleanKw}` : cleanKw;

  let rawNominatim = await queryNominatim(queryWithCity, viewbox, 10);
  if (rawNominatim.length === 0 && queryWithCity !== cleanKw) {
    rawNominatim = await queryNominatim(cleanKw, viewbox, 10);
  }

  const candidates: Array<{ place: Place; score: number }> = [];

  for (const item of rawNominatim) {
    const wgsLat = Number(item.lat);
    const wgsLng = Number(item.lon);
    if (!Number.isFinite(wgsLat) || !Number.isFinite(wgsLng)) continue;
    const [gcjLng, gcjLat] = wgs84ToGcj02(wgsLng, wgsLat);
    const rawName = item.name || item.display_name?.split(',')[0]?.trim() || cleanKw;
    const name = formatPoiName(rawName, item.category, item.type);
    const typeMeta = translateOsmType(item.category, item.type);
    const address = buildChineseAddress(item.address, item.display_name, cleanCity);
    const resolvedCity = item.address?.city || item.address?.town || cleanCity || null;

    const place: Place = {
      id: `OSM_${item.osm_type ?? 'N'}_${item.osm_id ?? item.place_id}`,
      name,
      address: address || resolvedCity || null,
      longitude: gcjLng,
      latitude: gcjLat,
      city: resolvedCity,
      adcode: null,
      type: typeMeta.label,
      imageUrls: [],
      source: 'OSM_REAL',
      rating: null,
      costHint: null,
    };

    const exactBonus = rawName.includes(cleanKw) ? 20 : 0;
    const score = typeMeta.rankBonus + exactBonus + Math.round((item.importance ?? 0) * 20);
    candidates.push({ place, score });
  }

  // 若 Nominatim 结果较少或被限流，补充 Photon 检索提升高校/园区/主建筑命中率
  if (candidates.length < 3) {
    const photonFeatures = await queryPhoton(queryWithCity, cityCenterWgs, 8);
    for (const feat of photonFeatures) {
      const coords = feat.geometry?.coordinates;
      const props = feat.properties;
      if (!coords || coords.length < 2 || !props?.name) continue;
      const [wgsLng, wgsLat] = coords;
      if (!Number.isFinite(wgsLng) || !Number.isFinite(wgsLat)) continue;
      const [gcjLng, gcjLat] = wgs84ToGcj02(wgsLng, wgsLat);
      const name = formatPoiName(props.name, props.osm_key, props.osm_value);
      const typeMeta = translateOsmType(props.osm_key, props.osm_value);
      const addressParts = [
        props.city || cleanCity,
        props.county || props.district,
        props.locality,
        `${props.street ?? ''}${props.housenumber ?? ''}`,
      ].filter((s): s is string => Boolean(s && s.trim()));
      const address = Array.from(new Set(addressParts)).join('');

      const place: Place = {
        id: `PHOTON_${props.osm_type ?? 'N'}_${props.osm_id ?? Math.round(gcjLng * 1e5)}`,
        name,
        address: address || cleanCity || null,
        longitude: gcjLng,
        latitude: gcjLat,
        city: props.city || cleanCity || null,
        adcode: null,
        type: typeMeta.label,
        imageUrls: [],
        source: 'OSM_REAL',
        rating: null,
        costHint: null,
      };
      const exactBonus = props.name.includes(cleanKw) ? 18 : 0;
      candidates.push({ place, score: typeMeta.rankBonus + exactBonus });
    }
  }

  const ranked = dedupeAndRankPlaces(candidates, cityCenterGcj);
  if (ranked.length > 0) {
    searchCache.set(cacheKey, { ts: Date.now(), places: ranked });
  }
  return ranked;
}

/**
 * 反向地理编码：在「地图加点」模式下点击任意街道/建筑时自动识别真实名称与地址。
 */
export async function reverseGeocodeReal(
  gcjLng: number,
  gcjLat: number,
  fallbackCity: string,
): Promise<{ name: string; address: string; type: string } | null> {
  const [wgsLng, wgsLat] = gcj02ToWgs84(gcjLng, gcjLat);
  const params = new URLSearchParams({
    format: 'jsonv2',
    lat: String(wgsLat),
    lon: String(wgsLng),
    zoom: '18',
    addressdetails: '1',
    'accept-language': 'zh-CN,zh',
  });
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const item = (await res.json()) as NominatimItem;
    if (!item || !item.display_name) return null;
    const rawName =
      item.name ||
      item.address?.road ||
      item.address?.neighbourhood ||
      item.display_name.split(',')[0]?.trim() ||
      '';
    const address = buildChineseAddress(item.address, item.display_name, fallbackCity);
    const typeMeta = translateOsmType(item.category, item.type);
    return {
      name: formatPoiName(rawName, item.category, item.type),
      address: address || `${fallbackCity}地图选点`,
      type: typeMeta.label,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

interface OverpassElement {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/**
 * 免 Key 降级模式下点击地图任意位置时，通过 Overpass API 实时查找点击点周围 95 米内
 * 最近的真实有名地点（地铁站、公园、商场、学校、餐厅、医院等），再以 Nominatim 兜底。
 */
export async function identifyNearbyRealPlace(
  gcjLng: number,
  gcjLat: number,
  fallbackCity: string,
): Promise<Place | null> {
  const [wgsLng, wgsLat] = gcj02ToWgs84(gcjLng, gcjLat);

  const query = `[out:json][timeout:4];(nwr(around:95,${wgsLat.toFixed(6)},${wgsLng.toFixed(6)})["name"]["railway"];nwr(around:95,${wgsLat.toFixed(6)},${wgsLng.toFixed(6)})["name"]["public_transport"];nwr(around:95,${wgsLat.toFixed(6)},${wgsLng.toFixed(6)})["name"]["tourism"];nwr(around:95,${wgsLat.toFixed(6)},${wgsLng.toFixed(6)})["name"]["amenity"];nwr(around:95,${wgsLat.toFixed(6)},${wgsLng.toFixed(6)})["name"]["shop"];nwr(around:95,${wgsLat.toFixed(6)},${wgsLng.toFixed(6)})["name"]["leisure"];nwr(around:95,${wgsLat.toFixed(6)},${wgsLng.toFixed(6)})["name"]["historic"];nwr(around:95,${wgsLat.toFixed(6)},${wgsLng.toFixed(6)})["name"]["building"];);out center 12;`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    if (res.ok) {
      const json = (await res.json()) as { elements?: OverpassElement[] };
      const elements = json.elements ?? [];
      let best: { el: OverpassElement; score: number; lat: number; lon: number } | null = null;

      for (const el of elements) {
        const tags = el.tags;
        const name = tags?.['name:zh'] || tags?.name;
        const elLat = el.lat ?? el.center?.lat;
        const elLon = el.lon ?? el.center?.lon;
        if (!name || typeof elLat !== 'number' || typeof elLon !== 'number') continue;

        const dist = approxMeters(wgsLat, wgsLng, elLat, elLon);
        // 优先命中地铁站/景区/公共地标，其次按距离最近排序
        let priority = 0;
        if (tags.station === 'subway' || tags.railway === 'station' || tags.railway === 'subway_entrance') {
          priority = 45;
        } else if (tags.tourism || tags.historic || tags.leisure === 'park') {
          priority = 40;
        } else if (tags.amenity || tags.shop) {
          priority = 30;
        } else {
          priority = 15;
        }
        const score = priority - dist * 0.45;
        if (!best || score > best.score) {
          best = { el, score, lat: elLat, lon: elLon };
        }
      }

      if (best?.el.tags) {
        const tags = best.el.tags;
        const rawName = tags['name:zh'] || tags.name || '';
        const category =
          tags.railway
            ? 'railway'
            : tags.tourism
              ? 'tourism'
              : tags.leisure
                ? 'leisure'
                : tags.amenity
                  ? 'amenity'
                  : tags.shop
                    ? 'shop'
                    : tags.historic
                      ? 'historic'
                      : 'building';
        const subType =
          tags.station === 'subway' || tags.railway === 'station'
            ? 'station'
            : tags.railway ||
              tags.tourism ||
              tags.leisure ||
              tags.amenity ||
              tags.shop ||
              tags.historic ||
              'yes';
        const typeMeta = translateOsmType(category, subType);
        const [pGcjLng, pGcjLat] = wgs84ToGcj02(best.lon, best.lat);
        const addrLine = [tags['addr:city'] || fallbackCity, tags['addr:district'], tags['addr:street'], tags['addr:housenumber']]
          .filter(Boolean)
          .join('');
        return {
          id: `OSM_CLICK_${best.el.type ?? 'n'}_${best.el.id ?? Date.now().toString(36)}`,
          name: formatPoiName(rawName, category, subType),
          address: addrLine || `${fallbackCity}${rawName}`,
          longitude: pGcjLng,
          latitude: pGcjLat,
          city: fallbackCity,
          adcode: null,
          type: typeMeta.label,
          imageUrls: [],
          source: 'OSM_REAL',
        };
      }
    }
  } catch {
    // 静默降级至 Nominatim 反向解析
  } finally {
    window.clearTimeout(timer);
  }

  const rev = await reverseGeocodeReal(gcjLng, gcjLat, fallbackCity);
  if (!rev || !rev.name) return null;
  return {
    id: `OSM_REV_${Math.round(gcjLng * 1e5)}_${Math.round(gcjLat * 1e5)}`,
    name: rev.name,
    address: rev.address,
    longitude: Number(gcjLng.toFixed(6)),
    latitude: Number(gcjLat.toFixed(6)),
    city: fallbackCity,
    adcode: null,
    type: rev.type,
    imageUrls: [],
    source: 'OSM_REAL',
  };
}

/**
 * 真实道路路径规划（OSRM 公开路网服务），返回沿真实道路弯曲的 GCJ-02 轨迹与里程时长。
 */
export async function fetchRealRoute(
  originGcj: string,
  destinationGcj: string,
  mode: TransportMode = 'DRIVING',
): Promise<Route | null> {
  const [oLng, oLat] = originGcj.split(',').map(Number);
  const [dLng, dLat] = destinationGcj.split(',').map(Number);
  if (![oLng, oLat, dLng, dLat].every(Number.isFinite)) return null;

  const [wgsOLng, wgsOLat] = gcj02ToWgs84(oLng, oLat);
  const [wgsDLng, wgsDLat] = gcj02ToWgs84(dLng, dLat);

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 6500);
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${wgsOLng},${wgsOLat};${wgsDLng},${wgsDLat}?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      code?: string;
      routes?: Array<{
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: Array<[number, number]> };
      }>;
    };
    const first = data.routes?.[0];
    const coords = first?.geometry?.coordinates;
    if (data.code !== 'Ok' || !first || !coords || coords.length < 2) return null;

    // 抽稀过多顶点（控制在最多 120 个点以保持轻量流畅），并逐点转回 GCJ-02
    const stride = Math.max(1, Math.floor(coords.length / 120));
    const gcjPoints: string[] = [];
    for (let i = 0; i < coords.length; i += stride) {
      const [lng, lat] = wgs84ToGcj02(coords[i][0], coords[i][1]);
      gcjPoints.push(`${lng.toFixed(5)},${lat.toFixed(5)}`);
    }
    const last = coords[coords.length - 1];
    const [lastLng, lastLat] = wgs84ToGcj02(last[0], last[1]);
    const lastStr = `${lastLng.toFixed(5)},${lastLat.toFixed(5)}`;
    if (gcjPoints[gcjPoints.length - 1] !== lastStr) {
      gcjPoints.push(lastStr);
    }

    const distanceMeters = Math.max(50, Math.round(first.distance ?? 0));
    let durationSeconds = Math.max(60, Math.round(first.duration ?? 0));
    if (mode === 'WALKING') {
      durationSeconds = Math.max(60, Math.round(distanceMeters / 1.28));
    } else if (mode === 'BICYCLING') {
      durationSeconds = Math.max(60, Math.round(distanceMeters / 3.9));
    } else if (mode === 'TRANSIT') {
      durationSeconds = Math.max(180, Math.round(durationSeconds * 1.45 + 300));
    }

    return {
      mode,
      distanceMeters,
      durationSeconds,
      polylines: [gcjPoints.join(';')],
      source: 'OSRM_REAL',
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
