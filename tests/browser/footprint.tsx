import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {TravelFootprintMap} from '../../src/components/TravelFootprintMap.js';
import type {TripSummary} from '../../src/sdk/models.js';
import {hydrateTripMemory} from '../../src/services/tripMemoryStore.js';
import '../../src/index.css';

const sample: TripSummary = {id: 'v2-component-fixture', version: 0, title: '合成验收行程：昆明与大理', city: '昆明', cities: ['昆明', '大理'], startDate: '2026-12-08', endDate: '2026-12-09', updatedAt: '2026-12-08T00:00:00Z'};
// This isolated test document supplies synthetic memory only for its fixture ID.
// It never writes to the backend or changes the app's saved data mode.
const originalFetch = window.fetch.bind(window);
window.fetch = (input, init) => String(input).endsWith(`/api/trips/${sample.id}/memory`)
  ? Promise.resolve(new Response(JSON.stringify({tripId: sample.id, version: 0, stops: {}, summary: null, coverImageUrl: null, updatedAt: sample.updatedAt}), {headers: {'Content-Type': 'application/json'}}))
  : originalFetch(input, init);
function Harness() {
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [opened, setOpened] = useState('');
  return <main className="p-6 space-y-4">
    <h1>地图组件验收（合成行程、真实高德底图，无模型调用）</h1>
    <div className="flex gap-4">
      <button onClick={() => setTrips([])}>空数据</button>
      <button onClick={() => setTrips([sample])}>多城市</button>
      <button onClick={() => setTrips([{...sample, city: '测试未知城', cities: ['测试未知城']}])}>未知城市</button>
      <button onClick={() => setTrips(current => current.map(t => ({...t, title: '已刷新标题'})))}>刷新标题</button>
      <button onClick={() => setTrips([])}>移除测试行程</button>
    </div>
    <p role="status">{opened ? `已打开：${opened}` : '尚未打开行程'}</p>
    <TravelFootprintMap trips={trips} onOpenTrip={setOpened} />
  </main>;
}
void hydrateTripMemory(sample.id).then(() => createRoot(document.getElementById('root')!).render(<Harness />));
