// BOSS AI Studio — เซิร์ฟเวอร์ในเครื่อง (ไม่ต้องติดตั้งแพ็กเกจเพิ่ม)
// เปิดรับเฉพาะ 127.0.0.1 — ใช้งานได้จากเครื่องนี้เท่านั้น
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, id } from './store.js';
import { Budget } from './budget.js';
import { Orchestrator, STATUS_TH, PIPELINES } from './orchestrator.js';
import { AGENTS, BOSS, BRANDS, PROVIDERS, ALL_AGENT_IDS } from './agents.js';
import { CONNECTIONS, CATEGORIES, LOCAL_TOOLS_NOTE } from './connections.js';
import { checkEnvironment } from './envcheck.js';
import { SUPPORTED_MODES } from './providers/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.heic': 'image/heic', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.m4v': 'video/x-m4v', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.pdf': 'application/pdf',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.csv': 'text/csv; charset=utf-8', '.zip': 'application/zip',
};
const UPLOAD_MAX = 500 * 1024 * 1024;

export function createApp({ dataDir = path.join(ROOT, 'data'), port = 5178 } = {}) {
  const store = new Store(dataDir);
  const budget = new Budget(store);
  const clients = new Set();
  const emit = (type, payload) => {
    const safe = JSON.stringify(payload, (k, v) => (k.startsWith('_') ? undefined : v));
    for (const res of clients) res.write(`event: ${type}\ndata: ${safe}\n\n`);
  };
  const orch = new Orchestrator({ store, budget, emit });

  const publicJob = (j) => JSON.parse(JSON.stringify(j, (k, v) => (k.startsWith('_') ? undefined : v)));

  function state() {
    return {
      app: { name: 'BOSS AI Studio', version: '0.1.0', phase: 1, mode: 'mock', supportedModes: SUPPORTED_MODES },
      boss: BOSS,
      agents: AGENTS,
      agentStatus: orch.agentStatus(),
      providers: PROVIDERS,
      brands: BRANDS,
      rooms: store.data.rooms.map((r) => {
        const msgs = store.messages(r.id);
        const last = msgs[msgs.length - 1];
        return { ...r, lastMessageAt: last?.createdAt || r.createdAt, messageCount: msgs.length };
      }),
      jobs: store.data.jobs.map(publicJob),
      files: store.data.files,
      settings: store.data.settings,
      budget: budget.summary(),
      statusLabels: STATUS_TH,
      pipelines: PIPELINES,
    };
  }

  const hostOk = (req) => {
    const h = (req.headers.host || '').toLowerCase();
    return h === `127.0.0.1:${port}` || h === `localhost:${port}`;
  };

  async function readJson(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > 1024 * 1024) throw Object.assign(new Error('ข้อมูลใหญ่เกินไป'), { status: 413 });
      chunks.push(c);
    }
    if (!chunks.length) return {};
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw Object.assign(new Error('JSON ไม่ถูกต้อง'), { status: 400 });
    }
  }

  function send(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body, (k, v) => (k.startsWith('_') ? undefined : v)));
  }

  function serveFile(req, res, file) {
    let st;
    try {
      st = fs.statSync(file);
      if (!st.isFile()) throw new Error();
    } catch {
      return send(res, 404, { error: 'ไม่พบไฟล์' });
    }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
    if (type === 'image/svg+xml') headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'";
    const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
    if (range) {
      const start = range[1] ? parseInt(range[1], 10) : 0;
      const end = range[2] ? Math.min(parseInt(range[2], 10), st.size - 1) : st.size - 1;
      if (start > end || start >= st.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    fs.createReadStream(file).pipe(res);
  }

  function safeJoin(base, rel) {
    const p = path.resolve(base, '.' + path.sep + decodeURIComponent(rel));
    if (!p.startsWith(path.resolve(base) + path.sep)) return null;
    return p;
  }

  async function upload(req, res, url) {
    const roomId = url.searchParams.get('roomId');
    const room = store.room(roomId);
    if (!room) return send(res, 404, { error: 'ไม่พบห้องแชต' });
    const original = (url.searchParams.get('name') || 'file').slice(0, 120);
    const ext = path.extname(original).toLowerCase();
    if (!MIME[ext]) return send(res, 415, { error: `ไม่รองรับไฟล์ชนิด ${ext || '(ไม่มีนามสกุล)'}` });
    const len = parseInt(req.headers['content-length'] || '0', 10);
    if (len > UPLOAD_MAX) return send(res, 413, { error: 'ไฟล์ใหญ่เกิน 500MB' });
    const fid = id('f_');
    const fname = `${fid}${ext}`;
    const dest = path.join(store.dir, 'uploads', fname);
    const out = fs.createWriteStream(dest);
    let size = 0;
    try {
      for await (const c of req) {
        size += c.length;
        if (size > UPLOAD_MAX) throw Object.assign(new Error('ไฟล์ใหญ่เกิน 500MB'), { status: 413 });
        if (!out.write(c)) await new Promise((r) => out.once('drain', r));
      }
      await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
    } catch (e) {
      out.destroy();
      fs.rmSync(dest, { force: true });
      throw e;
    }
    const f = {
      id: fid, roomId, jobId: null, agentId: 'boss', source: 'upload', name: original,
      type: MIME[ext], size, url: `/files/uploads/${fname}`, mock: false, approved: false, createdAt: Date.now(),
    };
    store.data.files.push(f);
    store.save();
    emit('file', f);
    return send(res, 201, f);
  }

  const PROVIDER_KEYS = Object.keys(PROVIDERS);
  function applySettings(body) {
    const s = store.data.settings;
    if (body.theme === 'dark' || body.theme === 'light') s.theme = body.theme;
    if (Number.isFinite(body.mockDelayMs)) s.mockDelayMs = Math.max(0, Math.min(5000, body.mockDelayMs));
    if (typeof body.simulateCost === 'boolean') s.simulateCost = body.simulateCost;
    if (Number.isFinite(body.simulatedCostPerCall)) s.simulatedCostPerCall = Math.max(0, Math.min(10, body.simulatedCostPerCall));
    if (Number.isInteger(body.maxRevisions)) s.maxRevisions = Math.max(0, Math.min(5, body.maxRevisions));
    if (body.budget) {
      const num = (v, d) => (Number.isFinite(v) && v >= 0 ? Math.min(v, 100000) : d);
      if (body.budget.global) {
        s.budget.global.daily = num(body.budget.global.daily, s.budget.global.daily);
        s.budget.global.monthly = num(body.budget.global.monthly, s.budget.global.monthly);
      }
      for (const p of PROVIDER_KEYS) {
        const b = body.budget.providers?.[p];
        if (!b) continue;
        s.budget.providers[p].daily = num(b.daily, s.budget.providers[p].daily);
        s.budget.providers[p].monthly = num(b.monthly, s.budget.providers[p].monthly);
      }
    }
    if (body.agentModes) {
      for (const [a, m] of Object.entries(body.agentModes)) {
        if (!ALL_AGENT_IDS.includes(a)) continue;
        if (!SUPPORTED_MODES.includes(m)) throw Object.assign(new Error(`โหมด "${m}" ยังไม่เปิดใช้ใน Phase 1`), { status: 400 });
        s.agentModes[a] = m;
      }
    }
    store.save();
    emit('settings', s);
    emit('budget', budget.summary());
    return s;
  }

  async function api(req, res, url) {
    const m = req.method;
    const p = url.pathname;
    let mt;

    if (m === 'GET' && p === '/api/state') return send(res, 200, state());
    if (m === 'GET' && p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 2000\n\n');
      clients.add(res);
      const hb = setInterval(() => res.write(': ping\n\n'), 25000);
      req.on('close', () => { clearInterval(hb); clients.delete(res); });
      return;
    }
    if (m === 'GET' && (mt = p.match(/^\/api\/rooms\/([\w-]+)\/messages$/))) {
      if (!store.room(mt[1])) return send(res, 404, { error: 'ไม่พบห้องแชต' });
      return send(res, 200, store.messages(mt[1]));
    }
    if (m === 'POST' && (mt = p.match(/^\/api\/rooms\/([\w-]+)\/messages$/))) {
      const body = await readJson(req);
      const atts = Array.isArray(body.attachments) ? body.attachments : [];
      const attachments = atts.map((a) => store.data.files.find((f) => f.id === a.id && f.source === 'upload'))
        .filter(Boolean).map((f) => ({ id: f.id, name: f.name, type: f.type, size: f.size, url: f.url }));
      const mode = ['chat', 'meeting', 'pipeline'].includes(body.mode) ? body.mode : 'chat';
      const r = await orch.handleBoss(mt[1], { text: String(body.text || '').slice(0, 8000), attachments, mode });
      return send(res, 201, { message: r.message, job: r.job ? publicJob(r.job) : null });
    }
    if (m === 'POST' && p === '/api/rooms') {
      const body = await readJson(req);
      const name = String(body.name || '').trim().slice(0, 40);
      if (!name) return send(res, 400, { error: 'กรุณาระบุชื่อห้อง' });
      const room = {
        id: id('r_'), name, icon: String(body.icon || '💼').slice(0, 4), group: body.group === 'ฝ่ายงาน' ? 'ฝ่ายงาน' : 'โปรเจกต์',
        description: String(body.description || '').slice(0, 120),
        brand: BRANDS[body.brand] ? body.brand : null,
        members: (Array.isArray(body.members) ? body.members : ALL_AGENT_IDS).filter((a) => ALL_AGENT_IDS.includes(a)),
        createdAt: Date.now(),
      };
      store.data.rooms.push(room);
      orch.system(room.id, `สร้างห้อง ${room.name} แล้ว — สมาชิก AI: ${room.members.length} ตัว`);
      store.save();
      emit('room', room);
      return send(res, 201, room);
    }
    if (m === 'PATCH' && (mt = p.match(/^\/api\/rooms\/([\w-]+)$/))) {
      const room = store.room(mt[1]);
      if (!room) return send(res, 404, { error: 'ไม่พบห้องแชต' });
      const body = await readJson(req);
      if (Array.isArray(body.members)) {
        room.members = ALL_AGENT_IDS.filter((a) => body.members.includes(a));
        orch.system(room.id, `อัปเดตสมาชิกห้อง: ${room.members.length ? room.members.map((a) => AGENTS.find((x) => x.id === a).name).join(', ') : '(ไม่มี AI)'}`);
      }
      if (typeof body.description === 'string') room.description = body.description.slice(0, 120);
      store.save();
      emit('room', room);
      return send(res, 200, room);
    }
    if (m === 'POST' && p === '/api/upload') return upload(req, res, url);

    if (m === 'POST' && (mt = p.match(/^\/api\/jobs\/([\w]+)\/(start|approve|reject|cancel)$/))) {
      const body = await readJson(req);
      const [, jid, action] = mt;
      let job;
      if (action === 'start') {
        orch.startJob(jid).catch(() => {});
        job = orch.job(jid);
        const pm = store.messages(job.roomId).find((x) => x.id === job.proposalMessageId);
        if (pm && !pm.resolved) { pm.resolved = 'เริ่มงานแล้ว'; orch.updateMessage(pm); }
      } else if (action === 'approve') job = orch.approve(jid);
      else if (action === 'reject') job = orch.reject(jid, body);
      else {
        job = orch.cancel(jid);
        const pm = store.messages(job.roomId).find((x) => x.id === job.proposalMessageId);
        if (pm && !pm.resolved) { pm.resolved = 'ยกเลิก'; orch.updateMessage(pm); }
      }
      return send(res, 200, publicJob(job));
    }
    if (m === 'POST' && p === '/api/emergency-stop') {
      const body = await readJson(req);
      return send(res, 200, orch.setEmergencyStop(body.on !== false));
    }
    if (m === 'POST' && p === '/api/daily-report') {
      const body = await readJson(req);
      return send(res, 201, orch.dailyReport(store.room(body.roomId) ? body.roomId : 'daily'));
    }
    if (m === 'GET' && p === '/api/settings') return send(res, 200, store.data.settings);
    if (m === 'PUT' && p === '/api/settings') return send(res, 200, applySettings(await readJson(req)));
    if (m === 'GET' && p === '/api/budget') return send(res, 200, budget.summary());
    if (m === 'GET' && p === '/api/connections') {
      return send(res, 200, { categories: CATEGORIES, connections: CONNECTIONS, localToolsNote: LOCAL_TOOLS_NOTE, tested: false });
    }
    if (m === 'POST' && p === '/api/envcheck') return send(res, 200, await checkEnvironment());
    return send(res, 404, { error: 'ไม่พบ API' });
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (!hostOk(req)) return send(res, 403, { error: 'อนุญาตเฉพาะ localhost' });
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin) {
        const o = req.headers.origin;
        if (o !== `http://127.0.0.1:${port}` && o !== `http://localhost:${port}`) return send(res, 403, { error: 'Origin ไม่ได้รับอนุญาต' });
      }
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (url.pathname.startsWith('/files/')) {
        const f = safeJoin(store.dir, url.pathname.replace(/^\/files\//, ''));
        if (!f || !/^(uploads|artifacts)$/.test(path.relative(store.dir, f).split(path.sep)[0])) return send(res, 403, { error: 'ไม่อนุญาต' });
        return serveFile(req, res, f);
      }
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const f = safeJoin(PUBLIC, rel);
      if (!f) return send(res, 403, { error: 'ไม่อนุญาต' });
      return serveFile(req, res, f);
    } catch (e) {
      if (!res.headersSent) send(res, e.status || 500, { error: e.message || 'เกิดข้อผิดพลาด' });
      else res.end();
    }
  });

  return { server, store, budget, orch, port, close: () => { store.flush(); for (const c of clients) c.end(); server.close(); } };
}

// ---------- เริ่มโปรแกรม ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = parseInt(process.env.PORT || '5178', 10);
  const app = createApp({ port });
  app.server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') console.error(`พอร์ต ${port} ถูกใช้งานอยู่ — โปรแกรมอาจเปิดอยู่แล้วที่ http://127.0.0.1:${port}`);
    else console.error(e);
    process.exit(1);
  });
  app.server.listen(port, '127.0.0.1', () => {
    console.log('');
    console.log('  BOSS AI Studio — Phase 1 (Mock Mode)');
    console.log(`  เปิดใช้งาน: http://127.0.0.1:${port}`);
    console.log(`  ข้อมูลเก็บที่: ${app.store.dir}`);
    console.log('  กด Ctrl+C เพื่อปิดโปรแกรม');
    console.log('');
  });
  const shutdown = () => { app.close(); process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
