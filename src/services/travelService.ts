import { createTravelApi } from '../sdk/index.js';
import { getActiveDataMode, getApiBaseUrl, type DataMode } from '../config/env.js';
import { demoEngine, type DemoFaultConfig } from '../demo/demoService.js';

type RealTravelApiClient = ReturnType<typeof createTravelApi>;
export type TravelApiClient = Omit<RealTravelApiClient,
  'uploadTripPhoto' | 'getTripMemory' | 'saveStopMemory' | 'deleteStopMemory' | 'saveTripSummaryMemory' | 'saveTripCover'>;

let cachedBase: string | null = null;
let cachedRealClient: RealTravelApiClient | null = null;

export function getRealTravelApi(baseOverride?: string): RealTravelApiClient {
  const base = baseOverride ?? getApiBaseUrl();
  if (!cachedRealClient || cachedBase !== base) {
    cachedBase = base;
    cachedRealClient = createTravelApi(base);
  }
  return cachedRealClient;
}

export function getTravelService(mode?: DataMode): TravelApiClient {
  const activeMode = mode ?? getActiveDataMode();
  if (activeMode === 'real') {
    return getRealTravelApi();
  }
  return demoEngine;
}

export function getDemoFaultConfig(): DemoFaultConfig {
  return { ...demoEngine.faultConfig };
}

export function updateDemoFaultConfig(patch: Partial<DemoFaultConfig>): DemoFaultConfig {
  demoEngine.faultConfig = { ...demoEngine.faultConfig, ...patch };
  return { ...demoEngine.faultConfig };
}

export function resetDemoWorkspace(): void {
  demoEngine.resetDemoData();
}
