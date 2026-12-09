import { useEffect, useState } from 'react';
import { BedDouble, Calendar, MapPin, Network, Utensils, X } from 'lucide-react';
import type { TripGraph } from '../sdk/index.js';
import type { TravelApiClient } from '../services/travelService.js';

interface TripGraphModalProps {
  tripId: string;
  tripTitle: string;
  api: TravelApiClient;
  onClose: () => void;
}

export function TripGraphModal({ tripId, tripTitle, api, onClose }: TripGraphModalProps) {
  const [graph, setGraph] = useState<TripGraph | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getTripGraph(tripId)
      .then((res) => {
        if (active) {
          setGraph(res);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : '加载行程关系图失败');
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [tripId, api]);

  const dayNodes = graph?.nodes.filter((n) => n.type.toUpperCase() === 'DAY') ?? [];
  const selectedNode = graph?.nodes.find((n) => n.id === selectedNodeId) ?? null;

  const childrenOf = (dayId: string) => {
    if (!graph) return [];
    const targetIds = new Set(graph.edges.filter((e) => e.source === dayId).map((e) => e.target));
    return graph.nodes.filter((n) => targetIds.has(n.id));
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6">
      <div className="bg-white border border-black/10 rounded-2xl w-full max-w-5xl max-h-[86vh] flex flex-col shadow-2xl overflow-hidden">
        {/* 顶栏 */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-black/8">
          <div className="flex items-center gap-2.5 min-w-0">
            <Network className="w-5 h-5 text-[#0071E3] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-[#1D1D1F] truncate">
                行程关系图 · {tripTitle}
              </h3>
              <p className="text-xs text-[#6E6E73] tabular-nums">
                {graph
                  ? `快照版本 v${graph.version} · 共 ${graph.nodes.length} 个节点，${graph.edges.length} 条关联关系`
                  : '加载中…'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭关系图"
            className="p-2 rounded-xl text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/5 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 主内容区 */}
        <div className="flex-1 overflow-y-auto p-6 bg-[#F5F5F7]">
          {loading && (
            <div className="py-16 text-center text-sm text-[#6E6E73]">正在加载行程关系图…</div>
          )}

          {error && (
            <div className="bg-white border border-red-200 rounded-xl p-5 text-sm text-red-700">
              {error}
            </div>
          )}

          {graph && !loading && (
            <div className="space-y-6">
              {/* 根节点与图例 */}
              <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-black/8 rounded-2xl px-5 py-4">
                <div>
                  <div className="text-xs text-[#6E6E73]">行程根节点</div>
                  <div className="text-base font-semibold text-[#1D1D1F] mt-0.5">{tripTitle}</div>
                </div>
                <div className="flex items-center gap-5 text-xs text-[#6E6E73]">
                  <span className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#0071E3]" /> 景点节点
                  </span>
                  <span className="flex items-center gap-1.5">
                    <BedDouble className="w-3.5 h-3.5 text-[#1D1D1F]" /> 已选住宿
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Utensils className="w-3.5 h-3.5 text-[#B45309]" /> 已选三餐
                  </span>
                </div>
              </div>

              {/* 按天分列的关系投影 */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {dayNodes.map((dayNode) => {
                  const children = childrenOf(dayNode.id);
                  const stops = children.filter((c) => c.type.toUpperCase() === 'STOP' || c.type.toUpperCase() === 'VISIT');
                  const hotels = children.filter((c) => c.type.toUpperCase() === 'HOTEL');
                  const meals = children.filter((c) => c.type.toUpperCase() === 'MEAL');

                  return (
                    <div
                      key={dayNode.id}
                      className="bg-white border border-black/8 rounded-2xl p-4 flex flex-col gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedNodeId(dayNode.id)}
                        className={`text-left rounded-xl px-3 py-2 transition-colors cursor-pointer ${
                          selectedNodeId === dayNode.id ? 'bg-[#0071E3]/8' : 'hover:bg-[#F5F5F7]'
                        }`}
                      >
                        <div className="flex items-center gap-2 text-xs text-[#6E6E73]">
                          <Calendar className="w-3.5 h-3.5 text-[#0071E3]" />
                          <span className="tabular-nums">{String(dayNode.data.date ?? '')}</span>
                        </div>
                        <div className="text-sm font-semibold text-[#1D1D1F] mt-0.5">
                          {dayNode.label}
                        </div>
                      </button>

                      <div className="border-t border-black/6 pt-3 space-y-2">
                        <div className="text-xs font-medium text-[#6E6E73]">
                          景点（{stops.length}）
                        </div>
                        {stops.length === 0 ? (
                          <div className="text-xs text-[#86868B]">暂无景点节点</div>
                        ) : (
                          <div className="space-y-1.5">
                            {stops.map((s) => (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => setSelectedNodeId(s.id)}
                                className={`w-full text-left flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                                  selectedNodeId === s.id
                                    ? 'bg-[#0071E3] text-white'
                                    : 'bg-[#F5F5F7] text-[#1D1D1F] hover:bg-[#ECEEF2]'
                                }`}
                              >
                                <MapPin className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{s.label}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {hotels.length > 0 && (
                        <div className="border-t border-black/6 pt-2.5 space-y-1.5">
                          <div className="text-xs font-medium text-[#6E6E73]">住宿</div>
                          {hotels.map((h) => (
                            <button
                              key={h.id}
                              type="button"
                              onClick={() => setSelectedNodeId(h.id)}
                              className={`w-full text-left flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                                selectedNodeId === h.id
                                  ? 'bg-[#1D1D1F] text-white'
                                  : 'bg-[#F5F5F7] text-[#1D1D1F] hover:bg-[#ECEEF2]'
                              }`}
                            >
                              <BedDouble className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{h.label}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {meals.length > 0 && (
                        <div className="border-t border-black/6 pt-2.5 space-y-1.5">
                          <div className="text-xs font-medium text-[#6E6E73]">
                            三餐（{meals.length}）
                          </div>
                          {meals.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => setSelectedNodeId(m.id)}
                              className={`w-full text-left flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                                selectedNodeId === m.id
                                  ? 'bg-[#B45309] text-white'
                                  : 'bg-[#F5F5F7] text-[#1D1D1F] hover:bg-[#ECEEF2]'
                              }`}
                            >
                              <Utensils className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{m.label}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {selectedNode && (
                <div className="bg-white border border-black/8 rounded-2xl px-5 py-4 text-xs">
                  <div className="font-semibold text-[#1D1D1F] mb-1">
                    已选节点：{selectedNode.label}（{selectedNode.type}）
                  </div>
                  <div className="text-[#6E6E73] flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
                    {Object.entries(selectedNode.data).map(([k, v]) => (
                      <span key={k}>
                        {k}: {String(v ?? '—')}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
