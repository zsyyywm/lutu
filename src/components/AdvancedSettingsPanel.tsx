import { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Play,
  RefreshCw,
  Server,
  XCircle,
} from 'lucide-react';
import type { Capability, ProbeResult } from '../sdk/index.js';
import {
  getAmapConfig,
  getApiBaseUrl,
  setApiBaseUrlOverride,
  type DataMode,
} from '../config/env.js';
import type { TravelApiClient } from '../services/travelService.js';

interface AdvancedSettingsPanelProps {
  dataMode: DataMode;
  api: TravelApiClient;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const MODEL_CAP_META: Record<string, { title: string }> = {
  TEXT: { title: '文本生成与编排（TEXT）' },
  TOOLS: { title: '工具调用能力（TOOLS）' },
  VISION: { title: '图文多模态理解（VISION）' },
};

const RESOURCE_CAP_META: Record<string, { title: string }> = {
  AMAP: { title: '高德地图服务（AMAP）' },
  XIAOHONGSHU: { title: '小红书攻略资源（XIAOHONGSHU）' },
};

export function AdvancedSettingsPanel({
  dataMode,
  api,
  onNotify,
}: AdvancedSettingsPanelProps) {
  const [apiBaseInput, setApiBaseInput] = useState(getApiBaseUrl());
  const amapConfig = getAmapConfig();

  const [modelCaps, setModelCaps] = useState<Capability[]>([]);
  const [resourceCaps, setResourceCaps] = useState<Capability[]>([]);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  // 仅外部旅游资源保留主动探测；模型区只读取本地配置状态。
  const [probeResults, setProbeResults] = useState<Record<string, ProbeResult>>({});
  const [probingKey, setProbingKey] = useState<string | null>(null);
  const [xhsNoteInput, setXhsNoteInput] = useState('');

  const loadStatuses = async () => {
    setLoadingStatus(true);
    setStatusError(null);
    try {
      const [models, resources] = await Promise.all([api.modelStatus(), api.resourceStatus()]);
      setModelCaps(models);
      setResourceCaps(resources);
    } catch (err: unknown) {
      setStatusError(err instanceof Error ? err.message : '读取后端配置状态失败');
      setModelCaps([]);
      setResourceCaps([]);
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    setProbeResults({});
    void loadStatuses();
  }, [dataMode, api]);

  const handleSaveApiBase = () => {
    setApiBaseUrlOverride(apiBaseInput);
    onNotify('后端地址已更新', 'success');
    if (dataMode === 'real') {
      void loadStatuses();
    }
  };

  const handleProbeResource = async (capability: 'AMAP' | 'XIAOHONGSHU') => {
    const key = `RESOURCE:${capability}`;
    setProbingKey(key);
    try {
      const res = await api.probeResource({
        capability,
        city: capability === 'AMAP' ? '昆明' : undefined,
        keyword: capability === 'AMAP' ? '翠湖公园' : undefined,
        noteInput: capability === 'XIAOHONGSHU' && xhsNoteInput.trim() ? xhsNoteInput.trim() : undefined,
      });
      setProbeResults((prev) => ({ ...prev, [key]: res }));
      onNotify(
        res.success ? `${capability} 探测通过` : `${capability} 探测未通过：${res.message}`,
        res.success ? 'success' : 'error',
      );
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : '资源探测请求失败', 'error');
    } finally {
      setProbingKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-5">
        {/* 服务连接 */}
        <section className="bg-white border border-black/6 rounded-[28px] p-7 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_12px_32px_rgba(0,0,0,0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Server className="w-5 h-5 text-[#0071E3] mt-0.5 shrink-0" />
              <div>
                <h2 className="text-base font-semibold text-[#1D1D1F]">服务连接</h2>
              </div>
            </div>

          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-black/6">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#6E6E73]">
                后端服务地址
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={apiBaseInput}
                  onChange={(e) => setApiBaseInput(e.target.value)}
                  placeholder="http://127.0.0.1:18080"
                  className="flex-1 h-9 rounded-full border border-black/12 dark:border-white/15 bg-white dark:bg-[#10141C] px-4 text-xs leading-normal text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums focus:outline-none focus:border-[#0071E3]"
                />
                <button
                  type="button"
                  onClick={handleSaveApiBase}
                  className="px-4 h-9 rounded-full bg-[#F5F5F7] dark:bg-[#222836] hover:bg-black/8 dark:hover:bg-[#2B3242] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  应用
                </button>
              </div>
            </div>

            <div className="text-xs text-[#6E6E73] flex items-center">
              地图配置：{amapConfig.configured ? '已配置' : '未完整配置 JS Key 或安全凭证'}
            </div>
          </div>
        </section>

        {/* 二、模型与外部资源状态（已配置 vs 主动探测严格分离） */}
        <section className="bg-white border border-black/6 rounded-[28px] p-7 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_12px_32px_rgba(0,0,0,0.04)]">
          <div>
            <h2 className="text-base font-semibold text-[#1D1D1F] flex items-center gap-2">
              <Activity className="w-5 h-5 text-[#0071E3]" />
              模型与旅游资源状态
            </h2>
          </div>

          {statusError && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
              {statusError}（请检查后端服务连接）
            </div>
          )}

          {/* 只展示模型配置，不发起连通性或能力探测 */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-[#6E6E73]">模型配置</h3>
            <div className="divide-y divide-black/6 border border-black/8 rounded-2xl overflow-hidden">
              {(['TEXT', 'TOOLS', 'VISION'] as const).map((capKey) => {
                const cap = modelCaps.find((c) => c.name.toUpperCase() === capKey);
                const meta = MODEL_CAP_META[capKey];

                return (
                  <div
                    key={capKey}
                    className="p-4 bg-white flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#1D1D1F]">{meta.title}</span>
                        <span className="text-xs text-[#6E6E73]">·</span>
                        <span
                          className={`text-xs font-medium ${
                            cap?.configured ? 'text-[#1D1D1F]' : 'text-[#86868B]'
                          }`}
                        >
                          {loadingStatus
                            ? '读取中…'
                            : cap
                              ? cap.configured
                                ? '已配置'
                                : '未配置'
                              : '未获取到状态'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 旅游资源能力 */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-[#6E6E73]">外部旅游资源</h3>
            <div className="divide-y divide-black/6 border border-black/8 rounded-2xl overflow-hidden">
              {(['AMAP', 'XIAOHONGSHU'] as const).map((capKey) => {
                const cap = resourceCaps.find((c) => c.name.toUpperCase() === capKey);
                const meta = RESOURCE_CAP_META[capKey];
                const probe = probeResults[`RESOURCE:${capKey}`];
                const isProbing = probingKey === `RESOURCE:${capKey}`;

                return (
                  <div key={capKey} className="p-4 bg-white space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#1D1D1F]">{meta.title}</span>
                          <span className="text-xs text-[#6E6E73]">·</span>
                          <span
                            className={`text-xs font-medium ${
                              cap?.configured ? 'text-[#1D1D1F]' : 'text-[#86868B]'
                            }`}
                          >
                            {loadingStatus
                              ? '读取中…'
                              : cap
                                ? cap.configured
                                  ? '后端已配置'
                                  : '后端未配置'
                                : '未获取到状态'}
                          </span>
                        </div>
                          {probe && <ProbeResultLine probe={probe} />}
                      </div>

                      <button
                        type="button"
                        disabled={isProbing}
                        onClick={() => void handleProbeResource(capKey)}
                        className="px-4 py-2 rounded-full border border-black/10 dark:border-white/12 bg-[#F5F5F7] dark:bg-[#222836] hover:bg-black/8 dark:hover:bg-[#2B3242] disabled:opacity-50 text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {isProbing ? '探测中…' : '检测（耗额度）'}
                      </button>
                    </div>

                    {capKey === 'XIAOHONGSHU' && (
                      <div className="pt-1">
                        <input
                          type="text"
                          value={xhsNoteInput}
                          onChange={(e) => setXhsNoteInput(e.target.value)}
                          placeholder="公开笔记链接（选填）"
                          className="w-full h-9 rounded-xl border border-black/10 dark:border-white/12 bg-[#F5F5F7] dark:bg-[#10141C] px-3.5 text-xs leading-normal text-[#1D1D1F] dark:text-[#F5F5F7] focus:bg-white dark:focus:bg-[#171B24] focus:outline-none focus:border-[#0071E3]"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>




      </div>
    </div>
  );
}

function ProbeResultLine({ probe }: { probe: ProbeResult }) {
  return (
    <div
      className={`mt-2.5 rounded-xl px-3 py-2 text-xs flex items-start gap-2 border ${
        probe.success
          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
          : 'bg-red-50/70 border-red-200 text-red-800'
      }`}
    >
      {probe.success ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
      ) : (
        <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
      )}
      <div className="min-w-0">
        <span className="font-medium">
          主动探测{probe.success ? '成功' : '失败'}（{probe.code}）
        </span>
        <span className="mx-1.5 tabular-nums opacity-75">· {probe.durationMillis} ms</span>
        <p className="mt-0.5 leading-relaxed">{probe.message}</p>
      </div>
    </div>
  );
}
