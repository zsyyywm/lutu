import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const frontendDir = fileURLToPath(new URL('../', import.meta.url));

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

test('local production server preserves API responses and streams SSE immediately', {timeout: 25000}, async (t) => {
  const pdf = Buffer.from('%PDF-1.4\n\x00\xfffixture\n%%EOF', 'latin1');
  let sseResponse;
  const fixture = http.createServer(async (req, res) => {
    if (req.url === '/api/trips?source=server-test') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      res.writeHead(409, {'Content-Type': 'application/json; charset=utf-8'});
      res.end(JSON.stringify({code: 'VERSION_CONFLICT', message: '版本冲突', method: req.method,
        path: req.url, body: JSON.parse(Buffer.concat(chunks).toString('utf8'))}));
    } else if (req.url === '/api/trips/fixture/exports/pdf') {
      res.writeHead(200, {'Content-Type': 'application/pdf'});
      res.end(pdf);
    } else if (req.url === '/api/planning/tasks/fixture/events?after=4') {
      sseResponse = res;
      res.writeHead(200, {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache'});
      res.write('id:5\nevent:stage\ndata:{"stage":"SEARCH"}\n\n');
      // Deliberately leave the stream open until the client has received its first event.
    } else if (req.url === '/api/disconnect') {
      req.socket.destroy();
    } else {
      res.writeHead(404).end();
    }
  });
  const fixturePort = await listen(fixture);
  t.after(async () => {
    sseResponse?.destroy();
    fixture.closeAllConnections();
    await new Promise((resolve) => fixture.close(resolve));
  });

  const reservation = http.createServer();
  const port = await listen(reservation);
  await new Promise((resolve) => reservation.close(resolve));
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: frontendDir,
    env: {...process.env, HOST: '127.0.0.1', PORT: String(port), LUTU_API_TARGET: `http://127.0.0.1:${fixturePort}`},
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  let spawnError;
  child.stdout.on('data', (chunk) => { logs += chunk; });
  child.stderr.on('data', (chunk) => { logs += chunk; });
  child.on('error', (error) => { spawnError = error; });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  });

  const base = `http://127.0.0.1:${port}`;
  const request = (path, options = {}) => fetch(base + path, {...options, signal: AbortSignal.timeout(5000)});
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (spawnError) throw spawnError;
    assert.equal(child.exitCode, null, `server exited before readiness:\n${logs}`);
    try {
      const response = await fetch(base + '/health', {signal: AbortSignal.timeout(300)});
      ready = response.ok && (await response.json()).ok === true;
      if (ready) break;
    } catch { /* Wait only for this child server to start listening. */ }
    await delay(100);
  }
  assert.ok(ready, `server did not become ready:\n${logs}`);

  const input = {expectedVersion: 3, plan: {title: '审阅后的行程', days: []}};
  const conflict = await request('/api/trips?source=server-test', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(input),
  });
  assert.equal(conflict.status, 409);
  assert.match(conflict.headers.get('content-type'), /^application\/json/);
  assert.deepEqual(await conflict.json(), {code: 'VERSION_CONFLICT', message: '版本冲突',
    method: 'POST', path: '/api/trips?source=server-test', body: input});

  const document = await request('/api/trips/fixture/exports/pdf');
  assert.equal(document.status, 200);
  assert.equal(document.headers.get('content-type'), 'application/pdf');
  assert.deepEqual(Buffer.from(await document.arrayBuffer()), pdf);

  const stream = await request('/api/planning/tasks/fixture/events?after=4');
  assert.equal(stream.status, 200);
  assert.match(stream.headers.get('content-type'), /^text\/event-stream/);
  const reader = stream.body.getReader();
  try {
    let event = '';
    while (!event.includes('\n\n')) {
      const chunk = await reader.read();
      assert.equal(chunk.done, false, 'SSE ended before delivering the first event');
      event += Buffer.from(chunk.value).toString('utf8');
    }
    assert.match(event, /id:5\nevent:stage\ndata:\{"stage":"SEARCH"\}/);
    assert.equal(sseResponse.writableEnded, false, 'first event must arrive while the upstream remains open');
    sseResponse.end('event:done\ndata:SUCCEEDED\n\n');
  } finally {
    await reader.cancel();
  }

  const unavailable = await request('/api/disconnect');
  assert.equal(unavailable.status, 502);
  const error = await unavailable.json();
  assert.equal(error.code, 'SERVICE_UNAVAILABLE');
  assert.equal(typeof error.message, 'string');
  assert.ok(error.message.length > 0);

  const home = await request('/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /^text\/html/);
  assert.equal(await home.text(), await readFile(new URL('../dist/index.html', import.meta.url), 'utf8'));
  const health = await request('/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), {ok: true});
});
