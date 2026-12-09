import type { BudgetCategory, Plan, TransportMode, Trip, TripSummary } from '../sdk/index.js';
import {
  clearTripMemoryCache, getRemoteAutoCover, readRemoteTripMemory,
  rememberRemoteAutoCover, saveRemoteTripCover, usesRemoteTripMemory,
} from '../services/tripMemoryStore.js';

export const EXTRA_SCENERY_IMAGES = {
  kunmingDianchi: '/src/assets/images/kunming_dianchi_cover_1796605677684.jpg',
  daliErhai: '/src/assets/images/dali_erhai_cover_1796605680787.jpg',
  daliTown: '/src/assets/images/dali_ancient_town_1796605681730.jpg',
  hangzhouWestLake: '/src/assets/images/hangzhou_westlake_cover_1796605678439.jpg',
  hangzhouTea: '/src/assets/images/hangzhou_jiangnan_tea_1796605682743.jpg',
  modernWaterfront: '/src/assets/images/china_modern_waterfront_1796610585180.jpg',
  heritagePavilion: '/src/assets/images/china_heritage_pavilion_1796610589643.jpg',
  coastalIsland: '/src/assets/images/china_coastal_island_1796610586312.jpg',
};

const ALL_FALLBACK_COVERS = [
  EXTRA_SCENERY_IMAGES.modernWaterfront,
  EXTRA_SCENERY_IMAGES.heritagePavilion,
  EXTRA_SCENERY_IMAGES.coastalIsland,
  EXTRA_SCENERY_IMAGES.hangzhouWestLake,
  EXTRA_SCENERY_IMAGES.daliErhai,
  EXTRA_SCENERY_IMAGES.kunmingDianchi,
  EXTRA_SCENERY_IMAGES.hangzhouTea,
  EXTRA_SCENERY_IMAGES.daliTown,
];

const REGIONAL_COVER_RULES: Array<{ keywords: string[]; url: string }> = [
  { keywords: ['昆明', '滇池', '桂林', '阳朔', '西双版纳', '腾冲', '弥勒'], url: EXTRA_SCENERY_IMAGES.kunmingDianchi },
  { keywords: ['大理', '洱海', '香格里拉', '拉萨', '林芝', '青海', '敦煌', '伊犁', '新疆', '阿勒泰', '乌鲁木齐'], url: EXTRA_SCENERY_IMAGES.daliErhai },
  { keywords: ['丽江', '乌镇', '凤凰', '平遥', '建水', '古镇', '古城'], url: EXTRA_SCENERY_IMAGES.daliTown },
  { keywords: ['杭州', '西湖', '苏州', '扬州', '绍兴', '无锡', '嘉兴', '湖州', '镇江', '江南'], url: EXTRA_SCENERY_IMAGES.hangzhouWestLake },
  { keywords: ['黄山', '张家界', '九寨沟', '武夷山', '婺源', '峨眉山', '茶', '龙井', '长白山', '恩施'], url: EXTRA_SCENERY_IMAGES.hangzhouTea },
  {
    keywords: [
      '郑州', '上海', '深圳', '广州', '武汉', '重庆', '成都', '长沙', '天津',
      '合肥', '济南', '沈阳', '长春', '哈尔滨', '宁波', '常州', '佛山', '东莞', '南昌', '贵阳', '南宁', '兰州', '银川', '呼和浩特',
    ],
    url: EXTRA_SCENERY_IMAGES.modernWaterfront,
  },
  {
    keywords: ['北京', '西安', '洛阳', '开封', '南京', '太原', '大同', '曲阜', '承德', '景德镇', '登封', '安阳', '故宫', '博物院', '博物馆', '寺'],
    url: EXTRA_SCENERY_IMAGES.heritagePavilion,
  },
  {
    keywords: ['厦门', '鼓浪屿', '青岛', '三亚', '海口', '万宁', '大连', '威海', '烟台', '珠海', '北海', '泉州', '福州', '平潭', '舟山', '秦皇岛', '阿那亚', '汕头', '潮州', '香港', '澳门', '台北', '高雄'],
    url: EXTRA_SCENERY_IMAGES.coastalIsland,
  },
];

export const CITY_COVER_MAP: Record<string, string> = {
  昆明: EXTRA_SCENERY_IMAGES.kunmingDianchi,
  大理: EXTRA_SCENERY_IMAGES.daliErhai,
  杭州: EXTRA_SCENERY_IMAGES.hangzhouWestLake,
  郑州: EXTRA_SCENERY_IMAGES.modernWaterfront,
  北京: EXTRA_SCENERY_IMAGES.heritagePavilion,
  西安: EXTRA_SCENERY_IMAGES.heritagePavilion,
  厦门: EXTRA_SCENERY_IMAGES.coastalIsland,
};

const TRIP_COVER_CACHE_KEY = 'lvtu.trip_photo_covers.v1';
const TRIP_CUSTOM_COVER_KEY = 'lvtu.trip_custom_covers.v1';

// 预置内置示例行程的实拍封面（与它们行程内部首个景点图片保持一致）
const BUILTIN_DEMO_TRIP_COVERS: Record<string, string> = {
  'trip-demo-yunnan-001': EXTRA_SCENERY_IMAGES.kunmingDianchi,
  'trip-demo-hangzhou-002': EXTRA_SCENERY_IMAGES.hangzhouWestLake,
};

function readStorageMap(key: string): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStorageMap(key: string, map: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(key, JSON.stringify(map));
}

/**
 * 将用户本地拍摄的照片等比压缩为高清封面图（最长边 1280px，JPEG 0.84 质量），
 * 保证清晰度同时避免手机原图过大撑爆浏览器本地存储。
 */
export async function compressCoverImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('请选择图片格式文件（JPG、PNG、WEBP 等）');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法读取该图片，请尝试其他照片'));
      el.src = objectUrl;
    });
    const maxEdge = 1280;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || maxEdge) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || maxEdge) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('当前浏览器不支持图片压缩');
    }
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.84);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function setCustomTripCover(tripId: string, dataUrl: string): Promise<string | null> {
  if (usesRemoteTripMemory()) return saveRemoteTripCover(tripId, dataUrl);
  const map = readStorageMap(TRIP_CUSTOM_COVER_KEY);
  map[tripId] = dataUrl;
  try {
    writeStorageMap(TRIP_CUSTOM_COVER_KEY, map);
  } catch {
    throw new Error('浏览器本地存储空间不足，请删除旧的自定义封面后重试');
  }
  return dataUrl;
}

export function clearCustomTripCover(tripId: string): void {
  if (usesRemoteTripMemory()) { clearTripMemoryCache(tripId); return; }
  const map = readStorageMap(TRIP_CUSTOM_COVER_KEY);
  if (tripId in map) {
    delete map[tripId];
    try {
      writeStorageMap(TRIP_CUSTOM_COVER_KEY, map);
    } catch {
      // ignore
    }
  }
}

export async function restoreDefaultTripCover(tripId: string): Promise<void> {
  if (usesRemoteTripMemory()) { await saveRemoteTripCover(tripId, null); return; }
  clearCustomTripCover(tripId);
}

export function clearAllCustomTripCovers(): void {
  if (usesRemoteTripMemory()) { clearTripMemoryCache(); return; }
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(TRIP_CUSTOM_COVER_KEY);
  } catch {
    // ignore
  }
}

export function hasCustomTripCover(tripId: string): boolean {
  return Boolean(getCustomTripCover(tripId));
}

export function getCustomTripCover(tripId: string): string | null {
  if (usesRemoteTripMemory()) return readRemoteTripMemory(tripId).coverImageUrl;
  const map = readStorageMap(TRIP_CUSTOM_COVER_KEY);
  return map[tripId] ?? null;
}

/**
 * 当加载、创建或更新完整 Trip 时，提取首个拥有真实照片的景点图并缓存为该行程封面。
 * 若行程为空白或景点暂无照片，则不写入假图，留给列表卡片自动渲染高德实景微缩地图封面。
 */
export function rememberTripCover(trip: Trip): void {
  if (typeof window === 'undefined') return;
  let firstPhoto: string | null = null;
  for (const day of trip.plan.days) {
    for (const stop of day.stops) {
      if (stop.imageUrls?.length && stop.imageUrls[0]) {
        firstPhoto = stop.imageUrls[0];
        break;
      }
    }
    if (firstPhoto) break;
  }
  if (usesRemoteTripMemory()) { rememberRemoteAutoCover(trip.id, firstPhoto); return; }
  const cache = readStorageMap(TRIP_COVER_CACHE_KEY);
  if (firstPhoto) {
    cache[trip.id] = firstPhoto;
  } else {
    delete cache[trip.id];
  }
  try {
    writeStorageMap(TRIP_COVER_CACHE_KEY, cache);
  } catch {
    // ignore storage errors
  }
}

/**
 * 获取不含用户自定义上传图的自动封面（后端可选 coverImageUrl -> 缓存景点首图 -> 内置示例实拍）。
 * 返回 null 时由 TripCardCover 渲染该城市的高德实景微缩地图封面。
 */
export function getTripAutoCover(summary: Pick<TripSummary, 'id'> & { coverImageUrl?: string | null }): string | null {
  if (summary.coverImageUrl) return summary.coverImageUrl;
  if (usesRemoteTripMemory()) return getRemoteAutoCover(summary.id);
  const cache = readStorageMap(TRIP_COVER_CACHE_KEY);
  if (cache[summary.id]) return cache[summary.id];
  if (BUILTIN_DEMO_TRIP_COVERS[summary.id]) return BUILTIN_DEMO_TRIP_COVERS[summary.id];
  return null;
}

/**
 * 获取行程的显式实拍图封面：
 * 优先级：用户自拍上传封面 -> 后端可选 coverImageUrl -> 缓存的行程景点首图 -> 内置示例实拍。
 * 返回 null 表示该行程暂无实拍图，卡片将自动展示该城市的高德实景微缩地图封面。
 */
export function getTripExplicitCover(summary: TripSummary): string | null {
  const custom = getCustomTripCover(summary.id);
  if (custom) return custom;
  return getTripAutoCover(summary as TripSummary & { coverImageUrl?: string | null });
}

export function resolveCoverImage(city: string, title?: string, plan?: Plan): string {
  if (plan) {
    for (const day of plan.days) {
      for (const stop of day.stops) {
        if (stop.imageUrls?.length && stop.imageUrls[0]) {
          return stop.imageUrls[0];
        }
      }
    }
  }
  const combined = `${city ?? ''} ${title ?? ''}`;
  for (const rule of REGIONAL_COVER_RULES) {
    if (rule.keywords.some((kw) => combined.includes(kw))) {
      return rule.url;
    }
  }
  let hash = 0;
  for (let i = 0; i < combined.length; i += 1) {
    hash = (hash * 31 + combined.charCodeAt(i)) >>> 0;
  }
  return ALL_FALLBACK_COVERS[hash % ALL_FALLBACK_COVERS.length];
}

export function formatCurrency(amount: number): string {
  if (!Number.isFinite(amount)) return '¥0';
  return `¥${Math.round(amount).toLocaleString('zh-CN')}`;
}

export function formatBudgetLimit(budget: number, budgetSpecified?: boolean): string {
  if (budgetSpecified === false) return '未设预算上限';
  return formatCurrency(budget);
}

export function formatDistance(meters: number | null | undefined): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return '未取得距离';
  if (meters < 1000) return `${Math.round(meters)} 米`;
  return `${(meters / 1000).toFixed(1)} 公里`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '未取得耗时';
  if (seconds < 60) return '约 1 分钟';
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} 分钟`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
}

export function formatStayMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} 分钟`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function formatDateWithWeekday(dateStr: string): { short: string; weekday: string } {
  const stamp = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(stamp)) return { short: dateStr, weekday: '' };
  const d = new Date(stamp);
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return {
    short: `${m}月${day}日`,
    weekday: WEEKDAYS[d.getUTCDay()],
  };
}

export function addDays(dateStr: string, offset: number): string {
  const stamp = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(stamp)) return dateStr;
  return new Date(stamp + offset * 86400000).toISOString().slice(0, 10);
}

export function daysBetween(startDate: string, endDate: string): number {
  const s = Date.parse(`${startDate}T00:00:00Z`);
  const e = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 1;
  return Math.max(1, Math.round((e - s) / 86400000) + 1);
}

export function formatRelativeTime(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  const diffSec = Math.floor((Date.now() - t) / 1000);
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const TRANSPORT_LABELS: Record<TransportMode, string> = {
  TRANSIT: '公共交通',
  DRIVING: '驾车 / 打车',
  WALKING: '步行',
  BICYCLING: '骑行',
};

export const BUDGET_CATEGORY_LABELS: Record<BudgetCategory, string> = {
  ACCOMMODATION: '住宿估算',
  FOOD: '餐饮估算',
  TICKET: '门票与体验',
  TRANSPORT: '市内交通',
  INTER_CITY_TRANSPORT: '城际交通',
  OTHER: '其他预留',
};

export const MEAL_TYPE_LABELS: Record<'breakfast' | 'lunch' | 'dinner', string> = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
};

export interface StageDescriptor {
  code: string;
  label: string;
  agent: string;
  description: string;
}

export const STAGE_REGISTRY: Record<string, StageDescriptor> = {
  QUEUED: { code: 'QUEUED', label: '任务排队', agent: '调度协调器', description: '等待可用执行槽位，准备分配多 Agent 协作链' },
  NOTE_READING: { code: 'NOTE_READING', label: '攻略读取', agent: '攻略采集 Agent', description: '抓取公开分享链接正文与图文图片素材' },
  NOTE_UNDERSTANDING: { code: 'NOTE_UNDERSTANDING', label: '图文理解', agent: '图文理解 Agent', description: '识别目的地城市、停留天数及原攻略 Day 路线脉络' },
  SEARCH: { code: 'SEARCH', label: '资料研究', agent: '资料研究 Agent', description: '按城市检索口碑攻略、经典动线与特色体验' },
  DETAIL: { code: 'DETAIL', label: '详情深挖', agent: '详情提炼 Agent', description: '提炼景点玩法、最佳时段、避坑提醒与美食线索' },
  GEO: { code: 'GEO', label: '地点校准', agent: '地理校准 Agent', description: '通过高德 POI 校准真实名称、地址与 GCJ-02 坐标' },
  WEATHER: { code: 'WEATHER', label: '天气查询', agent: '气象查询 Agent', description: '拉取目标城市行政区划天气预报并标注预报覆盖范围' },
  HOSPITALITY: { code: 'HOSPITALITY', label: '酒店餐饮补充', agent: '食宿推荐 Agent', description: '按每日景点锚点检索周边住宿与早午晚餐搭配' },
  MERGE: { code: 'MERGE', label: '素材汇总', agent: '信息整合 Agent', description: '归并多城研究结果、真实 POI、气象与食宿候选项' },
  PLANNING: { code: 'PLANNING', label: '行程编排', agent: '总行程规划师', description: '统筹每日动线、换城衔接、停留时长与费用估算明细' },
  REVIEW: { code: 'REVIEW', label: '结果复核', agent: '行程质检 Agent', description: '核查日期连续性、时间合理性、预算一致性与信息完整度' },
  PLANNING_REPAIR: { code: 'PLANNING_REPAIR', label: '方案修订', agent: '总行程规划师', description: '根据质检反馈修补时间冲突或缺失的餐饮住宿项' },
  REVIEW_RETRY: { code: 'REVIEW_RETRY', label: '二次复核', agent: '行程质检 Agent', description: '重新验证修订后的完整行程方案' },
  ROUTES: { code: 'ROUTES', label: '路线查询', agent: '路线规划 Agent', description: '调用高德路径规划获取相邻景点真实折线、距离与耗时' },
  SUGGESTION: { code: 'SUGGESTION', label: '生成调整建议', agent: '版本交付服务', description: '基于原行程快照计算差异并生成待确认建议' },
};

export function getStageMeta(stage: string): StageDescriptor {
  const key = stage.toUpperCase();
  if (STAGE_REGISTRY[key]) return STAGE_REGISTRY[key];
  return {
    code: stage,
    label: stage || '处理中',
    agent: '规划协同 Agent',
    description: '正在执行当前规划阶段',
  };
}
