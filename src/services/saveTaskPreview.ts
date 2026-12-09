import { diffPlans, normalizePlan, type Plan, type Trip } from '../sdk/index.js';
import type { TravelApiClient } from './travelService.js';

// Java responses include nulls for nullable fields that a draft may omit.
// Keep values and array order while treating absent object properties as null.
function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value)
      .filter(([, item]) => item !== null && item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, comparable(item)]));
  }
  return value ?? null;
}

const same = (left: unknown, right: unknown) =>
  JSON.stringify(comparable(left)) === JSON.stringify(comparable(right));

export async function saveTaskPreview(
  api: Pick<TravelApiClient, 'saveTaskResult'>,
  taskId: string,
  plan: Plan,
): Promise<Trip> {
  const submitted = normalizePlan(plan);
  const saved = await api.saveTaskResult(taskId, submitted);
  const diff = diffPlans(submitted, saved.plan);
  const changed = diff.fields.some((item) => !same(item.before, item.after))
    || diff.days.some((item) => !same(item.before, item.after))
    || diff.visits.some((item) => !same(item.before, item.after)
      || !same(item.beforePosition, item.afterPosition));
  if (changed) {
    throw new Error('此任务已保存，当前修改尚未保存，草稿已保留，请返回任务页核对正式行程。');
  }
  return saved;
}
