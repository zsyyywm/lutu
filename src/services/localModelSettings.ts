export interface LocalModelConfig {
  enabled: boolean;
  baseUrl: string;
  model: string;
  apiKeyConfigured: boolean;
  maxTokens: number;
  visionEnabled: boolean;
  visionModel: string;
  disableThinking: boolean;
  configFile: string;
  restartRequired?: boolean;
}
export type LocalModelInput = Omit<LocalModelConfig, 'apiKeyConfigured' | 'configFile' | 'restartRequired'> & {apiKey?: string};
async function request(method: 'GET' | 'PUT', input?: LocalModelInput): Promise<LocalModelConfig> {
  const response = await fetch('/api/local-settings/model', {
    method, headers: input ? {'Content-Type': 'application/json'} : undefined,
    body: input ? JSON.stringify(input) : undefined, cache: 'no-store',
  });
  if (!(response.headers.get('content-type') || '').includes('application/json')) throw new Error('本机配置接口不可用，请从项目本地入口打开应用');
  const value = await response.json();
  if (!response.ok) throw new Error(value.message || '读取或保存模型配置失败');
  return value;
}
export const readLocalModelSettings = () => request('GET');
export const saveLocalModelSettings = (input: LocalModelInput) => request('PUT', input);
