// Test document only. Protect the supplier budget even when an existing UI
// action would normally ask the local backend to query an external resource.
const originalFetch = window.fetch.bind(window);
const pinnedTaskId = new URL(location.href).searchParams.get('task');
window.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const resourceQuery = url.pathname.startsWith('/api/resources/') && url.pathname !== '/api/resources/status';
  const planningWrite = url.pathname.startsWith('/api/planning/') && method !== 'GET'
    && !/^\/api\/planning\/tasks\/[^/]+\/(save|cancel)$/.test(url.pathname);
  if (url.origin !== location.origin || resourceQuery || planningWrite) {
    return Promise.resolve(new Response(JSON.stringify({code: 'LOCAL_QA_EXTERNAL_DISABLED', message: '本地验收页已阻止外部资源查询或新AI调用'}), {
      status: 503, headers: {'Content-Type': 'application/json'},
    }));
  }
  // Bring an existing historical task into the six visible recent-task slots.
  // Only presentation order changes; task records and all writes stay real.
  if (pinnedTaskId && method === 'GET' && url.pathname === '/api/planning/tasks') {
    return originalFetch(input, init).then(async response => {
      if (!response.ok) return response;
      const tasks = await response.json();
      tasks.sort((a: {id: string}, b: {id: string}) => Number(b.id === pinnedTaskId) - Number(a.id === pinnedTaskId));
      return new Response(JSON.stringify(tasks), {status: response.status, headers: {'Content-Type': 'application/json'}});
    });
  }
  return originalFetch(input, init);
};
void import('../../src/main.tsx');
