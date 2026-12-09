import { useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';
import { resolveCityCoord } from '../utils/chinaCities.js';
import { resolveCoverImage } from '../utils/format.js';
import { SceneryImage } from './SceneryImage.js';

interface TripCardCoverProps {
  city: string;
  title: string;
  /** Tier 1：后端返回的 coverImageUrl 或行程内真实景点的首张实拍图 */
  photoUrl?: string | null;
  className?: string;
}

const TILE_SIZE = 256;
const MAP_ZOOM = 12;

function computeAmapTileGrid(lng: number, lat: number, zoom = MAP_ZOOM) {
  const n = Math.pow(2, zoom);
  const xExact = ((lng + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yExact =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const centerX = Math.floor(xExact);
  const centerY = Math.floor(yExact);
  const fracX = xExact - centerX;
  const fracY = yExact - centerY;

  const tiles: Array<{ key: string; url: string; left: number; top: number }> = [];
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const tx = centerX + dx;
      const ty = centerY + dy;
      const subdomain = ((Math.abs(tx + ty) % 4) + 1).toString();
      tiles.push({
        key: `${zoom}-${tx}-${ty}`,
        url: `https://webrd0${subdomain}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x=${tx}&y=${ty}&z=${zoom}`,
        left: (dx + 1) * TILE_SIZE,
        top: (dy + 1) * TILE_SIZE,
      });
    }
  }

  return {
    tiles,
    // 目标城市中心点在 3×3（768×768）画布中的精确像素坐标
    pinX: (1 + fracX) * TILE_SIZE,
    pinY: (1 + fracY) * TILE_SIZE,
  };
}

/**
 * 三级自动封面组件：
 * 1. 优先展示真实景点实拍图（对接后端 TripSummary.coverImageUrl 或行程首个带图景点）
 * 2. 空白行程或暂无实拍图时，自动渲染该城市中心的高德中文实景微缩地图（覆盖全国 100+ 城市，零人工制图成本）
 * 3. 若地图瓦片在离线环境下不可达，自动降级为精选地域风光封面图
 */
export function TripCardCover({
  city,
  title,
  photoUrl,
  className = '',
}: TripCardCoverProps) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const [tileErrors, setTileErrors] = useState(0);

  const [lng, lat] = useMemo(() => resolveCityCoord(city), [city]);
  const grid = useMemo(() => computeAmapTileGrid(lng, lat), [lng, lat]);

  // Tier 1：真实景点实拍图
  if (photoUrl && !photoFailed) {
    return (
      <img
        src={photoUrl}
        alt={title}
        referrerPolicy="no-referrer"
        onError={() => setPhotoFailed(true)}
        className={`object-cover ${className}`}
      />
    );
  }

  // Tier 3：极端离线瓦片加载失败时，平滑降级为地域氛围实景图
  if (tileErrors >= 3) {
    return (
      <SceneryImage
        src={resolveCoverImage(city, title)}
        alt={title}
        label={city}
        className={className}
      />
    );
  }

  // Tier 2：该城市真实高德中文街道微缩地图封面（中心点稍微上移 18px，给底部标题留出清爽呼吸空间）
  return (
    <div
      className={`relative overflow-hidden bg-[#E9EDF2] select-none ${className}`}
      aria-label={`${city}高德实景地图封面`}
    >
      {/* 3×3 高德 GCJ-02 街道瓦片精准无缝拼接 */}
      <div
        className="absolute pointer-events-none"
        style={{
          width: TILE_SIZE * 3,
          height: TILE_SIZE * 3,
          left: '50%',
          top: '44%',
          transform: `translate(${-Math.round(grid.pinX)}px, ${-Math.round(grid.pinY)}px)`,
          filter: 'saturate(0.78) contrast(0.98) brightness(1.01)',
        }}
      >
        {grid.tiles.map((tile) => (
          <img
            key={tile.key}
            src={tile.url}
            alt=""
            draggable={false}
            loading="lazy"
            onError={() => setTileErrors((n) => n + 1)}
            className="absolute block max-w-none"
            style={{
              width: TILE_SIZE,
              height: TILE_SIZE,
              left: tile.left,
              top: tile.top,
            }}
          />
        ))}
      </div>

      {/* 城市精确中心空间图钉（Apple Maps 质感） */}
      <div
        className="absolute pointer-events-none flex items-center justify-center"
        style={{
          left: '50%',
          top: '44%',
          transform: 'translate(-50%, -50%)',
        }}
      >
        <span className="absolute w-14 h-14 rounded-full bg-[#0071E3]/16" />
        <span className="absolute w-9 h-9 rounded-full bg-[#0071E3]/24" />
        <div className="relative w-7 h-7 rounded-full bg-[#0071E3] border-2 border-white shadow-[0_6px_16px_rgba(0,113,227,0.42)] flex items-center justify-center text-white">
          <MapPin className="w-3.5 h-3.5" />
        </div>
      </div>

      {/* 左上角克制毛玻璃经纬度地理标牌 */}
      <div className="absolute top-4 left-4 z-10 spatial-glass rounded-full px-3 py-1 text-[11px] font-medium text-[#1D1D1F] tabular-nums pointer-events-none">
        {lat.toFixed(2)}°N · {lng.toFixed(2)}°E
      </div>
    </div>
  );
}
