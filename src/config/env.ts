export type DataMode = 'demo' | 'real';

const MODE_STORAGE_KEY = 'lvtu_data_mode_override';
const API_BASE_STORAGE_KEY = 'lvtu_api_base_override';

export function getEnvDataMode(): DataMode {
  const raw = (import.meta.env.VITE_DATA_MODE as string | undefined)?.trim().toLowerCase();
  return raw === 'real' ? 'real' : 'demo';
}

export function getActiveDataMode(): DataMode {
  // The product no longer offers a data-mode switch. Explicit deployment
  // configuration must win over overrides left by the old settings page.
  const configured = (import.meta.env.VITE_DATA_MODE as string | undefined)?.trim().toLowerCase();
  if (configured === 'real' || configured === 'demo') return configured;
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(MODE_STORAGE_KEY);
    if (saved === 'demo' || saved === 'real') return saved;
  }
  return getEnvDataMode();
}

export function setActiveDataMode(mode: DataMode): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode);
  }
}

export function normalizeApiBase(raw: string): string {
  let base = raw.trim().replace(/\/+$/, '');
  // SDK 内部路径已经包含 /api，避免用户填写末尾 /api 导致 /api/api 重复拼接
  if (base.endsWith('/api')) {
    base = base.slice(0, -4);
  }
  return base;
}

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(API_BASE_STORAGE_KEY);
    if (saved !== null) return normalizeApiBase(saved);
  }
  const envBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
  return normalizeApiBase(envBase);
}

export function setApiBaseUrlOverride(base: string): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(API_BASE_STORAGE_KEY, normalizeApiBase(base));
  }
}

export interface AmapClientConfig {
  jsKey: string;
  securityJsCode: string;
  serviceHost: string;
  configured: boolean;
  fromLocalFile?: boolean;
}

declare global {
  interface Window {__LUTU_CLIENT_CONFIG__?:{amap:{jsKey:string;securityJsCode:string;serviceHost:string}}}
}

export function getAmapConfig(): AmapClientConfig {
  if(typeof window!=='undefined'&&window.__LUTU_CLIENT_CONFIG__?.amap){
    const {jsKey,securityJsCode,serviceHost}=window.__LUTU_CLIENT_CONFIG__.amap;
    return {jsKey,securityJsCode,serviceHost,configured:Boolean(jsKey&&(securityJsCode||serviceHost)),fromLocalFile:true};
  }
  let jsKey = ((import.meta.env.VITE_AMAP_JS_KEY as string | undefined) ?? '').trim();
  let securityJsCode = ((import.meta.env.VITE_AMAP_SECURITY_JS_CODE as string | undefined) ?? '').trim();
  const serviceHost = ((import.meta.env.VITE_AMAP_SERVICE_HOST as string | undefined) ?? '').trim();
  if (typeof window !== 'undefined') {
    jsKey = window.localStorage.getItem('lvtu_amap_js_key')?.trim() || jsKey;
    securityJsCode = window.localStorage.getItem('lvtu_amap_security_code')?.trim() || securityJsCode;
  }
  return {
    jsKey,
    securityJsCode,
    serviceHost,
    configured: Boolean(jsKey && (securityJsCode || serviceHost)),
  };
}

export function setAmapConfigOverride(jsKey: string, securityJsCode: string): void {
  if (typeof window === 'undefined') return;
  for (const [storageKey, value] of [
    ['lvtu_amap_js_key', jsKey],
    ['lvtu_amap_security_code', securityJsCode],
  ]) {
    if (value.trim()) window.localStorage.setItem(storageKey, value.trim());
    else window.localStorage.removeItem(storageKey);
  }
}
