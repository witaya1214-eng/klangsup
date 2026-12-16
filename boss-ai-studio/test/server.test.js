import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../server/index.js';

test('HTTP API: state, message, upload, security checks', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boss-srv-'));
  const port = 5300 + Math.floor(Math.random() * 500);
  const app = createApp({ dataDir: dir, port });
  app.store.data.settings.mockDelayMs = 0;
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  try {
    const st = await (await fetch(`${base}/api/state`)).json();
    assert.equal(st.rooms.length, 7);
    assert.equal(st.agents.length, 6);
    assert.equal(st.app.mode, 'mock');

    const res = await fetch(`${base}/api/rooms/yumiko/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'วันนี้ผลิตคลิปโฆษณา Yumiko จำนวน 4 คลิป' }) });
    assert.equal(res.status, 201);
    const { job } = await res.json();
    assert.equal(job.status, 'draft');

    const up = await fetch(`${base}/api/upload?roomId=general&name=test.png`, { method: 'POST', body: Buffer.from([137, 80, 78, 71]) });
    assert.equal(up.status, 201);
    const f = await up.json();
    const got = await fetch(base + f.url);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/png');
    const ranged = await fetch(base + f.url, { headers: { Range: 'bytes=0-1' } });
    assert.equal(ranged.status, 206);

    assert.equal((await fetch(`${base}/api/upload?roomId=general&name=x.exe`, { method: 'POST', body: 'x' })).status, 415);
    assert.equal((await fetch(`${base}/files/..%2Fdb.json`)).status, 403);
    const hostStatus = await new Promise((r) => http.get({ host: '127.0.0.1', port, path: '/api/state', headers: { Host: 'evil.com' } }, (res) => { res.resume(); r(res.statusCode); }));
    assert.equal(hostStatus, 403);
    assert.equal((await fetch(`${base}/api/settings`, { method: 'PUT', headers: { Origin: 'http://evil.com', 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
    const bad = await fetch(`${base}/api/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agentModes: { claude: 'api' } }) });
    assert.equal(bad.status, 400);

    const env = await (await fetch(`${base}/api/envcheck`, { method: 'POST' })).json();
    assert.ok(env.tools.find((t) => t.key === 'node').found);
  } finally {
    app.close();
  }
});
