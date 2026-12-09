import {useEffect, useState} from 'react';
import {Bot, ChevronRight, Info, Loader2, Monitor, Moon, Palette, Save, Sun} from 'lucide-react';
import type {ThemeMode} from '../utils/theme.js';
import type {DataMode} from '../config/env.js';
import type {TravelApiClient} from '../services/travelService.js';
import {readLocalModelSettings, saveLocalModelSettings, type LocalModelConfig} from '../services/localModelSettings.js';
import {AdvancedSettingsPanel} from './AdvancedSettingsPanel.js';

interface SettingsViewProps {
  dataMode: DataMode;
  themeMode: ThemeMode;
  api: TravelApiClient;
  onChangeDataMode: (mode: DataMode) => void;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onResetDemo: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}
type Section = 'general' | 'model' | 'about';
const inputStyle = 'w-full rounded-xl border border-black/12 dark:border-white/15 bg-[#F5F5F7] dark:bg-[#10141C] px-3.5 py-2.5 text-sm text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30';
const sections = [
  {id: 'general' as const, title: '通用', icon: Palette},
  {id: 'model' as const, title: 'AI 模型', icon: Bot},
  {id: 'about' as const, title: '关于旅图', icon: Info},
];

export function SettingsView(props: SettingsViewProps) {
  const [section, setSection] = useState<Section>('general');
  const [advanced, setAdvanced] = useState(false);
  return <div className="h-full overflow-y-auto bg-[#F5F5F7] dark:bg-[#0D0F14]">
    <div className="max-w-6xl mx-auto px-5 sm:px-10 pt-8 md:pt-28 pb-12">
      <h1 className="text-3xl font-semibold tracking-tight mb-7">设置</h1>
      <div className="grid md:grid-cols-[200px_minmax(0,1fr)] gap-6 lg:gap-10 items-start">
        <nav aria-label="设置分类" className="flex md:flex-col gap-1 rounded-2xl p-1.5 bg-black/[0.035] dark:bg-white/5">
          {sections.map(({id, title, icon: Icon}) => <button key={id} type="button" onClick={() => setSection(id)} aria-current={section === id ? 'page' : undefined}
            className={`flex-1 md:flex-none flex items-center gap-2.5 px-3.5 py-3 rounded-xl text-sm font-medium cursor-pointer whitespace-nowrap transition-colors ${section === id
              ? 'bg-white dark:bg-[#272D3C] text-[#0071E3] dark:text-[#60A5FA] shadow-xs'
              : 'text-[#6E6E73] dark:text-[#A1A1AA] hover:bg-white/60 dark:hover:bg-white/5'}`}>
            <Icon className="w-4 h-4 shrink-0" />{title}</button>)}
        </nav>
        <div className="min-w-0 space-y-6">
          {section === 'general' && <section className="space-y-4" aria-label="通用设置">
            <h2 className="text-lg font-semibold">通用</h2>
            <div className="rounded-2xl bg-white dark:bg-[#171B24] border border-black/8 dark:border-white/10 overflow-hidden">
              <div className="px-5 py-5 flex flex-wrap items-center justify-between gap-4">
                <span className="text-sm font-medium">外观</span>
                <div className="flex flex-wrap gap-1 rounded-xl bg-[#F5F5F7] dark:bg-[#0D0F14] p-1">
                  {([{id:'light', title:'浅色', icon:Sun}, {id:'dark', title:'深色', icon:Moon}, {id:'system', title:'跟随系统', icon:Monitor}] as const).map(({id, title, icon:Icon}) =>
                    <button key={id} type="button" aria-pressed={props.themeMode === id} onClick={() => props.onChangeThemeMode(id)}
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs cursor-pointer ${props.themeMode === id
                        ? 'bg-white dark:bg-[#272D3C] shadow-xs font-semibold' : 'text-[#6E6E73] dark:text-[#A1A1AA]'}`}>
                      <Icon className="w-3.5 h-3.5" />{title}</button>)}
                </div>
              </div>
            </div>
          </section>}
          {section === 'model' && <ModelSettings onNotify={props.onNotify} />}
          {section === 'about' && <section className="space-y-4" aria-label="关于旅图">
            <h2 className="text-lg font-semibold">关于旅图</h2>
            <div className="rounded-2xl bg-white dark:bg-[#171B24] border border-black/8 dark:border-white/10 divide-y divide-black/8 dark:divide-white/10">
              <div className="p-6 space-y-2"><h3 className="text-xl font-semibold">旅图 Agent</h3>
                <p className="text-sm text-[#6E6E73] dark:text-[#A1A1AA] leading-relaxed">规划旅程，收藏沿途风景，记录旅行回忆。</p></div>
              <div className="px-6 py-4 flex justify-between text-sm"><span>版本</span><span className="text-[#6E6E73] dark:text-[#A1A1AA]">2.0</span></div>
              <div className="px-6 py-4 text-sm space-y-2"><div>第三方服务与开源</div>
                <p className="text-xs text-[#6E6E73] dark:text-[#A1A1AA] leading-relaxed">地图服务由高德地图及 OpenStreetMap 提供。应用使用 React、Leaflet 等开源组件，相关许可证随软件提供。</p></div>
            </div>
          </section>}
          <div className="border-t border-black/8 dark:border-white/10 pt-4">
            <button type="button" onClick={() => setAdvanced(value => !value)} aria-expanded={advanced} aria-controls="advanced-settings"
              className="flex items-center justify-between w-full py-2 text-sm text-[#6E6E73] dark:text-[#A1A1AA] cursor-pointer">
              高级设置<ChevronRight className={`w-4 h-4 transition-transform ${advanced ? 'rotate-90' : ''}`} /></button>
            {advanced && <div id="advanced-settings" className="pt-4"><AdvancedSettingsPanel {...props} /></div>}
          </div>
        </div>
      </div>
    </div>
  </div>;
}

function ModelSettings({onNotify}: Pick<SettingsViewProps, 'onNotify'>) {
  const [config, setConfig] = useState<LocalModelConfig | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const load = async () => {
    setLoading(true); setError(null);
    try { setConfig(await readLocalModelSettings()); setApiKey(''); }
    catch (err) { setError(err instanceof Error ? err.message : '读取配置失败'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const change = <K extends keyof LocalModelConfig>(key: K, value: LocalModelConfig[K]) => {
    setConfig(previous => previous ? {...previous, [key]: value} : previous); setSaved(false);
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); if (!config) return;
    setSaving(true); setError(null); setSaved(false);
    try {
      const {enabled, baseUrl, model, maxTokens, visionEnabled, visionModel, disableThinking} = config;
      const result = await saveLocalModelSettings({enabled, baseUrl, model, maxTokens, visionEnabled, visionModel,
        disableThinking, ...(apiKey.trim() ? {apiKey: apiKey.trim()} : {})});
      setConfig(result); setApiKey(''); setSaved(true);
      onNotify('模型配置已保存，重启规划服务后生效', 'success');
    } catch (err) { setError(err instanceof Error ? err.message : '保存配置失败'); }
    finally { setSaving(false); }
  };
  return <section className="space-y-4" aria-label="AI 模型设置">
    <h2 className="text-lg font-semibold">AI 模型</h2>
    {loading ? <p className="text-sm text-[#6E6E73] dark:text-[#A1A1AA] py-6">正在读取配置…</p> : config &&
      <form onSubmit={save} className="rounded-2xl bg-white dark:bg-[#171B24] border border-black/8 dark:border-white/10 overflow-hidden">
        <fieldset disabled={saving} className="p-5 sm:p-6 space-y-5 disabled:opacity-70">
          <label className="flex items-center justify-between gap-4 text-sm font-medium">启用 AI
            <input type="checkbox" role="switch" checked={config.enabled} onChange={event => change('enabled', event.target.checked)} className="w-5 h-5 accent-[#0071E3] cursor-pointer" /></label>
          <label className="block text-sm space-y-2"><span>API 地址</span><input type="url" required={config.enabled} value={config.baseUrl}
            onChange={event => change('baseUrl', event.target.value)} placeholder="https://api.example.com" className={inputStyle} /></label>
          <label className="block text-sm space-y-2"><span>API Key <span className="text-xs text-[#6E6E73] dark:text-[#A1A1AA]">{config.apiKeyConfigured ? '已配置' : '未配置'}</span></span>
            <input type="password" autoComplete="new-password" spellCheck={false} value={apiKey} onChange={event => {setApiKey(event.target.value); setSaved(false);}}
              placeholder={config.apiKeyConfigured ? '留空保留原密钥' : '填写服务商提供的密钥'} className={inputStyle} /></label>
          <label className="block text-sm space-y-2"><span>模型名称</span><input type="text" required={config.enabled} value={config.model}
            onChange={event => change('model', event.target.value)} placeholder="模型 ID" className={inputStyle} /></label>
          <details className="border-t border-black/8 dark:border-white/10 pt-4"><summary className="text-sm text-[#6E6E73] dark:text-[#A1A1AA] cursor-pointer">更多模型选项</summary>
            <div className="pt-4 space-y-4">
              <label className="block text-sm space-y-2"><span>最大输出长度</span><input type="number" min={1} max={131072} required value={config.maxTokens}
                onChange={event => change('maxTokens', Number(event.target.value))} className={inputStyle} /></label>
              <label className="flex items-center justify-between gap-4 text-sm">图片识别<input type="checkbox" checked={config.visionEnabled}
                onChange={event => change('visionEnabled', event.target.checked)} className="w-4 h-4 accent-[#0071E3]" /></label>
              {config.visionEnabled && <label className="block text-sm space-y-2"><span>图片模型名称</span><input type="text" required value={config.visionModel}
                onChange={event => change('visionModel', event.target.value)} className={inputStyle} /></label>}
              <label className="flex items-center justify-between gap-4 text-sm">关闭深度思考<input type="checkbox" checked={config.disableThinking}
                onChange={event => change('disableThinking', event.target.checked)} className="w-4 h-4 accent-[#0071E3]" /></label>
              <p className="text-xs text-[#6E6E73] dark:text-[#A1A1AA]">使用兼容 OpenAI 的接口；图片识别及思考选项需模型服务支持。</p>
            </div>
          </details>
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-black/8 dark:border-white/10 pt-5">
            <p className="text-xs text-[#6E6E73] dark:text-[#A1A1AA]">保存后重启规划服务生效，不会自动调用模型。</p>
            <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-full bg-[#0071E3] hover:bg-[#0077ED] text-white text-sm font-medium flex items-center gap-2 cursor-pointer disabled:opacity-60">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}{saving ? '保存中…' : '保存配置'}</button>
          </div>
        </fieldset>
      </form>}
    {error && <div role="alert" className="p-4 rounded-xl bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300 text-sm">{error}
      {!config && <button type="button" onClick={() => void load()} className="ml-3 underline cursor-pointer">重新加载</button>}</div>}
    {saved && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">已保存到 config/local.properties，重启规划服务后生效。</p>}
  </section>;
}
