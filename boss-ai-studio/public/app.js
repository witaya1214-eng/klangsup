// BOSS AI Studio — หน้าจอโปรแกรม (Vanilla JS ไม่ต้องติดตั้งเพิ่ม)
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const S = {
  data: null,          // จาก /api/state
  room: null,          // id ห้องปัจจุบัน
  messages: {},        // roomId -> []
  unread: JSON.parse(localStorage.getItem('unread') || '{}'),
  mode: 'chat',
  tab: 'jobs',
  fileFilter: 'all',
  pending: [],         // ไฟล์แนบที่รอส่ง
  mention: null,       // { start, items, sel }
};

// ---------- utils ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const agent = (id) => (id === 'boss' ? S.data.boss : S.data.agents.find((a) => a.id === id));
const room = (id = S.room) => S.data.rooms.find((r) => r.id === id);
const fmtTime = (t) => new Date(t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
const fmtDay = (t) => new Date(t).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtSize = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const money = (n) => `$${Number(n || 0).toFixed(2)}`;

function avatar(a, size = '', status = false) {
  if (!a) return '';
  const st = status ? `<span class="st ${S.data.agentStatus[a.id] || ''}"></span>` : '';
  return `<span class="avatar ${size}" style="--c:${a.color}" title="${esc(a.name)} — ${esc(a.role)}">${esc(a.monogram)}${st}</span>`;
}

function fmtText(s) {
  let h = esc(s);
  h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  h = h.replace(/(^|[\s(])@([^\s@,.!?;:()]+)/gu, '$1<span class="mention">@$2</span>');
  h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
  return h.replace(/\n/g, '<br>');
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: opts.body && !(opts.body instanceof Blob) ? { 'Content-Type': 'application/json' } : {},
    body: opts.body && !(opts.body instanceof Blob) ? JSON.stringify(opts.body) : opts.body,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `เกิดข้อผิดพลาด (${res.status})`);
  return j;
}

function toast(msg, err = false) {
  const t = document.createElement('div');
  t.className = `toast ${err ? 'err' : ''}`;
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 3800);
}

// ---------- init ----------
async function init() {
  S.data = await api('/api/state');
  applyTheme();
  const saved = localStorage.getItem('room');
  await openRoom(room(saved) ? saved : 'general');
  renderSidebar();
  renderStop();
  bindUI();
  connectEvents();
}

function applyTheme() {
  document.documentElement.dataset.theme = S.data.settings.theme || 'dark';
}

function connectEvents() {
  const es = new EventSource('/api/events');
  es.addEventListener('message', (e) => onMessage(JSON.parse(e.data)));
  es.addEventListener('message:update', (e) => {
    const m = JSON.parse(e.data);
    const list = S.messages[m.roomId];
    if (!list) return;
    const i = list.findIndex((x) => x.id === m.id);
    if (i >= 0) list[i] = m;
    if (m.roomId === S.room) renderMessages(false);
  });
  es.addEventListener('job', (e) => {
    const j = JSON.parse(e.data);
    const i = S.data.jobs.findIndex((x) => x.id === j.id);
    if (i >= 0) S.data.jobs[i] = j; else S.data.jobs.push(j);
    if (j.roomId === S.room) { renderPanel(); refreshCards(); }
  });
  es.addEventListener('agent', (e) => {
    const a = JSON.parse(e.data);
    S.data.agentStatus[a.id] = a.status;
    renderTeam();
    renderHeader();
  });
  es.addEventListener('budget', (e) => { S.data.budget = JSON.parse(e.data); if (S.tab === 'budget') renderPanel(); });
  es.addEventListener('file', (e) => {
    const f = JSON.parse(e.data);
    if (!S.data.files.some((x) => x.id === f.id)) S.data.files.push(f);
    if (S.tab === 'files' && f.roomId === S.room) renderPanel();
  });
  es.addEventListener('settings', (e) => { S.data.settings = JSON.parse(e.data); applyTheme(); renderStop(); });
  es.addEventListener('room', (e) => {
    const r = JSON.parse(e.data);
    const i = S.data.rooms.findIndex((x) => x.id === r.id);
    if (i >= 0) S.data.rooms[i] = { ...S.data.rooms[i], ...r }; else S.data.rooms.push(r);
    renderSidebar();
    if (r.id === S.room) renderHeader();
  });
  es.onerror = () => {}; // EventSource เชื่อมใหม่เอง
}

function onMessage(m) {
  if (S.messages[m.roomId]) {
    if (S.messages[m.roomId].some((x) => x.id === m.id)) return;
    S.messages[m.roomId].push(m);
  }
  const r = room(m.roomId);
  if (r) r.lastMessageAt = m.createdAt;
  if (m.roomId === S.room) {
    appendMessage(m);
  } else if (m.sender !== 'boss') {
    S.unread[m.roomId] = (S.unread[m.roomId] || 0) + 1;
    localStorage.setItem('unread', JSON.stringify(S.unread));
  }
  renderSidebar();
}

// ---------- sidebar ----------
function renderSidebar() {
  const groups = ['ห้องหลัก', 'โปรเจกต์', 'ฝ่ายงาน'];
  const byGroup = {};
  for (const r of S.data.rooms) (byGroup[r.group] ||= []).push(r);
  $('#roomGroups').innerHTML = [...groups, ...Object.keys(byGroup).filter((g) => !groups.includes(g))]
    .filter((g) => byGroup[g]?.length)
    .map((g) => `<div class="side-title">${esc(g)}</div>` + byGroup[g].map((r) => `
      <button class="room-item ${r.id === S.room ? 'active' : ''}" data-room="${r.id}">
        <span class="ri-icon">${esc(r.icon || '💼')}</span>
        <span class="ri-text"><div class="ri-name">${esc(r.name)}</div><div class="ri-desc">${esc(r.description || '')}</div></span>
        ${S.unread[r.id] ? `<span class="unread">${S.unread[r.id]}</span>` : ''}
      </button>`).join('')).join('');
  renderTeam();
}

function renderTeam() {
  $('#teamList').innerHTML = S.data.agents.map((a) => `
    <button class="team-item" data-agent="${a.id}">
      ${avatar(a, 'sm')}
      <span class="ti-text"><div class="ti-name">${esc(a.name)} <small style="color:var(--faint);font-weight:400">${esc(a.vendor.split(' · ')[0])}</small></div><div class="ti-role">${esc(a.role)}</div></span>
      <span class="dot ${S.data.agentStatus[a.id] || ''}" title="${S.data.agentStatus[a.id] === 'working' ? 'กำลังทำงาน' : 'ว่าง'}"></span>
    </button>`).join('');
}

function renderStop() {
  const on = !!S.data.settings.emergencyStop;
  $('#stopBanner').classList.toggle('hidden', !on);
  $('#btnStop').classList.toggle('on', on);
}

// ---------- room ----------
async function openRoom(id) {
  S.room = id;
  localStorage.setItem('room', id);
  delete S.unread[id];
  localStorage.setItem('unread', JSON.stringify(S.unread));
  if (!S.messages[id]) S.messages[id] = await api(`/api/rooms/${id}/messages`);
  S.pending = [];
  renderAttachRow();
  renderHeader();
  renderMessages(true);
  renderPanel();
  renderSuggestions();
  renderSidebar();
  $('#input').focus();
}

function renderHeader() {
  const r = room();
  if (!r) return;
  $('#roomIcon').textContent = r.icon || '💼';
  $('#roomName').textContent = r.name;
  $('#roomDesc').textContent = `${r.description || ''} · สมาชิก AI ${r.members.length} ตัว`;
  $('#memberStack').innerHTML = r.members.map((id) => avatar(agent(id), 'xs')).join('');
  $('#btnReport').classList.toggle('hidden', r.id !== 'daily');
}

function renderSuggestions() {
  const r = room();
  const brand = r.brand ? S.data.brands[r.brand].name : 'Yumiko';
  const list = [
    `วันนี้ผลิตคลิปโฆษณา ${brand} จำนวน 4 คลิป`,
    '@ทีม ประชุมวางแผนงานวันนี้',
    '@Grok ช่วยหาเทรนด์คลิปสั้นล่าสุด',
    '@แสนรู้ @Claude ขอไอเดียแคมเปญใหม่',
    `ทำภาพโฆษณา ${brand} 4 ภาพ`,
  ];
  $('#suggestions').innerHTML = list.map((t) => `<button data-suggest="${esc(t)}">${esc(t)}</button>`).join('');
}

// ---------- messages ----------
function renderMessages(scroll) {
  const box = $('#messages');
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  box.innerHTML = '';
  let lastDay = '';
  for (const m of S.messages[S.room] || []) {
    const d = new Date(m.createdAt).toDateString();
    if (d !== lastDay) { box.insertAdjacentHTML('beforeend', `<div class="day-sep">${fmtDay(m.createdAt)}</div>`); lastDay = d; }
    box.insertAdjacentHTML('beforeend', msgHtml(m));
  }
  if (scroll || atBottom) box.scrollTop = box.scrollHeight;
}

function appendMessage(m) {
  const box = $('#messages');
  const list = S.messages[S.room];
  const prev = list[list.length - 2];
  if (!prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString()) {
    box.insertAdjacentHTML('beforeend', `<div class="day-sep">${fmtDay(m.createdAt)}</div>`);
  }
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 160;
  box.insertAdjacentHTML('beforeend', msgHtml(m));
  if (atBottom || m.sender === 'boss') box.scrollTop = box.scrollHeight;
}

function attsHtml(atts = []) {
  if (!atts.length) return '';
  return `<div class="atts">${atts.map((a) => {
    if (/^image\//.test(a.type)) return `<img class="att-img" src="${esc(a.url)}" alt="${esc(a.name)}" data-zoom="${esc(a.url)}" loading="lazy">`;
    if (/^video\//.test(a.type)) return `<video class="att-video" src="${esc(a.url)}" controls preload="metadata"></video>`;
    return `<a class="att-file" href="${esc(a.url)}" target="_blank">📄 <span>${esc(a.name)}<br><small>${fmtSize(a.size)}${a.mock ? ' · MOCK' : ''}</small></span></a>`;
  }).join('')}</div>`;
}

function msgHtml(m) {
  const t = `<time>${fmtTime(m.createdAt)}</time>`;
  if (m.sender === 'boss') {
    const modeLabel = m.mode === 'meeting' ? ' · 📋 ประชุมทีม' : m.mode === 'pipeline' ? ' · 🧭 Pipeline' : '';
    return `<div class="msg boss" data-id="${m.id}">${avatar(S.data.boss)}<div class="body">
      <div class="meta">${t}<span class="role">${modeLabel}</span><b>BOSS</b></div>
      <div class="bubble">${fmtText(m.text)}${attsHtml(m.attachments)}</div></div></div>`;
  }
  const a = agent(m.sender);
  if (a) {
    const parts = String(m.text).split(/\n\n(?=📨)/);
    return `<div class="msg" data-id="${m.id}">${avatar(a, '', true)}<div class="body">
      <div class="meta"><b style="color:${a.color}">${esc(a.name)}</b><span class="role">${esc(a.role)}</span>${m.mock ? '<span class="tag-mock" title="คำตอบจำลอง ไม่ได้มาจาก AI จริง">MOCK</span>' : ''}${t}</div>
      <div class="bubble" style="--c:${a.color}">${fmtText(parts[0])}${parts[1] ? `<div class="handoff">${fmtText(parts[1])}</div>` : ''}${attsHtml(m.attachments)}</div></div></div>`;
  }
  // system messages
  if (['proposal', 'approval', 'alert', 'summary', 'report'].includes(m.kind)) {
    const head = { proposal: 'แผนงาน · รอ BOSS ยืนยัน', approval: 'ส่งงานให้ BOSS ตรวจสอบ', alert: 'แจ้งเตือนระบบ', summary: 'สรุปการประชุม', report: 'รายงานประจำวัน' }[m.kind];
    return `<div class="card ${m.kind}" data-id="${m.id}" data-job="${m.jobId || ''}">
      <div class="card-head">${head} · ${fmtTime(m.createdAt)}</div>
      <div class="card-text">${fmtText(m.text)}</div>${cardActions(m)}</div>`;
  }
  return `<div class="sys ${m.kind === 'hint' ? 'hint' : ''}" data-id="${m.id}">${fmtText(m.text)}</div>`;
}

function cardActions(m) {
  const job = m.jobId && S.data.jobs.find((j) => j.id === m.jobId);
  if (m.kind === 'proposal' && job) {
    if (job.status !== 'draft') return `<div class="actions"><span class="resolved">สถานะ: ${esc(S.data.statusLabels[job.status] || job.status)}</span></div>`;
    return `<div class="actions"><button class="btn primary" data-act="start" data-job="${job.id}">▶ เริ่มงาน</button><button class="btn" data-act="cancel" data-job="${job.id}">ยกเลิก</button><span class="resolved">Mock Mode — ไม่มีค่าใช้จ่ายจริง</span></div>`;
  }
  if (m.kind === 'approval' && job) {
    if (job.status !== 'awaiting_approval' || m.resolved) return `<div class="actions"><span class="resolved">${esc(m.resolved || S.data.statusLabels[job.status])}</span></div>`;
    return `<div class="actions"><button class="btn green" data-act="approve" data-job="${job.id}">✓ อนุมัติ</button><button class="btn" data-act="reject" data-job="${job.id}">↩ ส่งกลับแก้ไข</button><button class="btn ghost" data-act="files">ดูไฟล์ผลงาน</button></div>`;
  }
  return '';
}

function refreshCards() {
  for (const el of $$('.card[data-job]')) {
    const m = (S.messages[S.room] || []).find((x) => x.id === el.dataset.id);
    if (!m) continue;
    const old = $('.actions', el);
    const html = cardActions(m);
    if (old) old.outerHTML = html || '<div class="actions"></div>';
    else if (html) el.insertAdjacentHTML('beforeend', html);
  }
}

// ---------- right panel ----------
function renderPanel() {
  $$('#panelTabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === S.tab));
  const body = $('#panelBody');
  if (S.tab === 'jobs') body.innerHTML = jobsHtml();
  else if (S.tab === 'files') body.innerHTML = filesHtml();
  else body.innerHTML = budgetHtml();
}

const STEP_ICON = { pending: '○', running: '◐', done: '✓', skipped: '–', cancelled: '✕', failed: '✕', blocked: '⛔' };

function jobsHtml() {
  const jobs = S.data.jobs.filter((j) => j.roomId === S.room).sort((a, b) => b.createdAt - a.createdAt);
  if (!jobs.length) return '<div class="empty">ยังไม่มีงานในห้องนี้<br>ลองพิมพ์ "ผลิตคลิปโฆษณา 4 คลิป" หรือเลือกโหมด 🧭 Pipeline</div>';
  return jobs.map((j) => {
    const steps = j.steps.filter((s) => s.status !== 'skipped');
    const done = steps.filter((s) => s.status === 'done').length;
    const pct = j.status === 'approved' ? 100 : Math.round((done / (steps.length + 1)) * 100);
    const act = [];
    if (j.status === 'draft') act.push(`<button class="btn sm primary" data-act="start" data-job="${j.id}">▶ เริ่มงาน</button>`);
    if (['blocked_budget', 'interrupted'].includes(j.status)) act.push(`<button class="btn sm primary" data-act="start" data-job="${j.id}">▶ ทำต่อ</button>`);
    if (j.status === 'awaiting_approval') act.push(`<button class="btn sm green" data-act="approve" data-job="${j.id}">✓ อนุมัติ</button><button class="btn sm" data-act="reject" data-job="${j.id}">↩ แก้ไข</button>`);
    if (['draft', 'running', 'revising', 'blocked_budget', 'interrupted'].includes(j.status)) act.push(`<button class="btn sm ghost" data-act="cancel" data-job="${j.id}">ยกเลิก</button>`);
    return `<div class="job">
      <div class="job-title">${esc(j.title)}</div>
      <div class="job-sub"><span>${fmtTime(j.createdAt)} · แก้ไข ${j.revisions} รอบ · MOCK</span><span class="status ${j.status}">${esc(S.data.statusLabels[j.status] || j.status)}</span></div>
      <div class="progress"><div style="width:${pct}%"></div></div>
      <ul class="steps">${j.steps.map((s) => `<li class="${s.status}"><span class="si">${STEP_ICON[s.status] || '○'}</span>${avatar(agent(s.agent), 'xs')}<span>${esc(agent(s.agent).name)} — ${esc(s.title)}</span></li>`).join('')}
        <li class="${j.status === 'approved' ? 'done' : ''}"><span class="si">${j.status === 'approved' ? '✓' : j.status === 'awaiting_approval' ? '◐' : '○'}</span>${avatar(S.data.boss, 'xs')}<span>BOSS — ตรวจสอบและอนุมัติ</span></li></ul>
      ${j.compliance?.length ? `<div class="note" style="color:#e03131">⚠️ พบคำเสี่ยง ${j.compliance.length} รายการ</div>` : ''}
      ${act.length ? `<div class="actions">${act.join('')}</div>` : ''}</div>`;
  }).join('');
}

function filesHtml() {
  const F = [['all', 'ทั้งหมด'], ['upload', 'ไฟล์แนบ'], ['artifact', 'ผลงาน AI'], ['approved', 'อนุมัติแล้ว']];
  let files = S.data.files.filter((f) => f.roomId === S.room);
  if (S.fileFilter === 'approved') files = files.filter((f) => f.approved);
  else if (S.fileFilter !== 'all') files = files.filter((f) => f.source === S.fileFilter);
  files.sort((a, b) => b.createdAt - a.createdAt);
  const filters = `<div class="file-filters">${F.map(([k, l]) => `<button data-filter="${k}" class="${S.fileFilter === k ? 'active' : ''}">${l}</button>`).join('')}</div>`;
  if (!files.length) return filters + '<div class="empty">ยังไม่มีไฟล์</div>';
  return filters + `<div class="file-grid">${files.map((f) => {
    const a = agent(f.agentId);
    let thumb = '📄';
    if (/^image\//.test(f.type)) thumb = `<img src="${esc(f.url)}" loading="lazy" alt="">`;
    else if (/^video\//.test(f.type)) thumb = `<video src="${esc(f.url)}#t=0.1" preload="metadata" muted></video>`;
    else if (/json/.test(f.type)) thumb = '🧩';
    else if (/markdown|text/.test(f.type)) thumb = '📝';
    return `<a class="file-card" href="${esc(f.url)}" target="_blank" title="${esc(f.name)}">
      ${f.approved ? '<span class="ok">อนุมัติ</span>' : ''}
      <div class="thumb">${thumb}</div><div class="fc-name">${esc(f.name)}</div>
      <div class="fc-meta">${a ? avatar(a, 'xs') : ''} ${fmtSize(f.size)} ${f.mock ? '<span class="tag-mock">MOCK</span>' : ''}</div></a>`;
  }).join('')}</div>`;
}

function budgetHtml() {
  const b = S.data.budget;
  const row = (label, v, lim) => {
    const pctD = lim.daily > 0 ? Math.min(100, (v.daily / lim.daily) * 100) : v.daily > 0 ? 100 : 0;
    const cls = pctD >= 100 ? 'over' : pctD >= 80 ? 'warn' : '';
    return `<div class="cost-row"><b>${esc(label)}</b><b>${money(v.daily)}</b>
      <span class="muted">วันนี้ / วงเงิน ${money(lim.daily)}${v.calls !== undefined ? ` · ${v.calls} ครั้ง` : ''}</span><span class="muted">เดือนนี้ ${money(v.monthly)} / ${money(lim.monthly)}</span>
      <div class="bar"><div class="${cls}" style="width:${pctD}%"></div></div></div>`;
  };
  return Object.entries(b.providers).map(([p, v]) => row(`${S.data.providers[p].name} (${S.data.providers[p].agents.map((a) => agent(a).name).join(', ')})`, v, v.limit)).join('')
    + row('รวมทุกผู้ให้บริการ', b.global, b.global.limit)
    + `<div class="note">Phase 1 ทำงานใน Mock Mode ทั้งหมด จึงไม่มีค่าใช้จ่ายจริง${S.data.settings.simulateCost ? `<br><b style="color:#f08c00">กำลังเปิด "จำลองค่าใช้จ่าย" (${money(S.data.settings.simulatedCostPerCall)}/ครั้ง) — ตัวเลขด้านบนเป็นเงินจำลอง</b>` : ''}<br>วงเงิน $0 = ไม่อนุมัติให้มีค่าใช้จ่าย ระบบจะหยุดงานทันทีเมื่อถึงวงเงิน</div>
      <button class="btn sm" style="margin-top:10px" data-open-settings="budget">ตั้งงบประมาณ</button>`;
}

// ---------- composer ----------
function setMode(m) {
  S.mode = m;
  $$('#modeSwitch button').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
  $('#input').placeholder = {
    chat: 'พิมพ์ข้อความ… ใช้ @ เพื่อเรียก AI (Enter ส่ง, Shift+Enter ขึ้นบรรทัดใหม่)',
    meeting: 'หัวข้อประชุม… สมาชิก AI ทุกตัวในห้องจะให้ความเห็น 1 รอบ',
    pipeline: 'สั่งงานผลิต เช่น "ผลิตคลิปโฆษณา Yumiko 4 คลิป" — ระบบจะส่งต่องานตามลำดับอัตโนมัติ',
  }[m];
}

async function send() {
  const input = $('#input');
  const text = input.value.trim();
  if (S.pending.some((p) => p.uploading)) return toast('รออัปโหลดไฟล์ให้เสร็จก่อน', true);
  if (!text && !S.pending.length) return;
  const body = { text, mode: S.mode, attachments: S.pending.map((p) => ({ id: p.id })) };
  $('#btnSend').disabled = true;
  try {
    await api(`/api/rooms/${S.room}/messages`, { method: 'POST', body });
    input.value = '';
    autosize();
    S.pending = [];
    renderAttachRow();
    if (S.mode !== 'chat') setMode('chat');
  } catch (e) {
    toast(e.message, true);
  } finally {
    $('#btnSend').disabled = false;
    input.focus();
  }
}

function autosize() {
  const t = $('#input');
  t.style.height = 'auto';
  t.style.height = `${Math.min(t.scrollHeight, 180)}px`;
  $('#suggestions').classList.toggle('hidden', !!t.value);
}

async function addFiles(files) {
  for (const file of files) {
    const p = { tmp: Math.random().toString(36).slice(2), name: file.name, size: file.size, uploading: true };
    S.pending.push(p);
    renderAttachRow();
    try {
      const f = await api(`/api/upload?roomId=${encodeURIComponent(S.room)}&name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
      Object.assign(p, { id: f.id, uploading: false });
    } catch (e) {
      S.pending = S.pending.filter((x) => x !== p);
      toast(`${file.name}: ${e.message}`, true);
    }
    renderAttachRow();
  }
}

function renderAttachRow() {
  $('#attachRow').innerHTML = S.pending.map((p, i) => `<span class="attach-chip">📎 ${esc(p.name)} <small style="color:var(--muted)">${p.uploading ? 'กำลังอัปโหลด…' : fmtSize(p.size)}</small><button data-unattach="${i}" title="เอาออก">✕</button></span>`).join('');
}

// ----- @mention autocomplete -----
function mentionCandidates(q) {
  const ql = q.toLowerCase();
  const team = { id: 'team', name: 'ทีม', role: 'เรียก AI ทุกตัวในห้อง (ประชุม)', color: '#c9a84c', monogram: '★' };
  const list = [team, ...S.data.agents].filter((a) => !ql || a.name.toLowerCase().startsWith(ql) || (a.aliases || []).some((x) => x.toLowerCase().startsWith(ql)) || (a.id === 'team' && 'all'.startsWith(ql)));
  return list.slice(0, 8);
}

function updateMention() {
  const t = $('#input');
  const before = t.value.slice(0, t.selectionStart);
  const m = before.match(/(^|\s)@([^\s@]*)$/u);
  if (!m) return closeMention();
  const items = mentionCandidates(m[2]);
  if (!items.length) return closeMention();
  S.mention = { start: before.length - m[2].length - 1, items, sel: Math.min(S.mention?.sel || 0, items.length - 1) };
  const r = room();
  $('#mentionPop').innerHTML = items.map((a, i) => `<button class="${i === S.mention.sel ? 'sel' : ''}" data-mi="${i}">${avatar(a, 'xs')}<span><b>${esc(a.name)}</b>${a.id !== 'team' && !r.members.includes(a.id) ? ' <small style="display:inline">(ไม่อยู่ในห้อง)</small>' : ''}<small>${esc(a.role)}</small></span></button>`).join('');
  $('#mentionPop').classList.remove('hidden');
}

function closeMention() {
  S.mention = null;
  $('#mentionPop').classList.add('hidden');
}

function pickMention(i) {
  const t = $('#input');
  const a = S.mention.items[i];
  const end = t.selectionStart;
  const ins = `@${a.name} `;
  t.value = t.value.slice(0, S.mention.start) + ins + t.value.slice(end);
  const pos = S.mention.start + ins.length;
  t.setSelectionRange(pos, pos);
  closeMention();
  autosize();
  t.focus();
}

// ---------- job actions ----------
async function jobAction(act, jobId) {
  try {
    if (act === 'reject') return rejectDialog(jobId);
    await api(`/api/jobs/${jobId}/${act}`, { method: 'POST', body: {} });
  } catch (e) {
    toast(e.message, true);
  }
}

function rejectDialog(jobId) {
  const job = S.data.jobs.find((j) => j.id === jobId);
  const max = S.data.settings.maxRevisions;
  openModal(`<h2>ส่งงานกลับแก้ไข</h2>
    <p style="color:var(--muted);font-size:13px">รอบแก้ไขที่ใช้ไป ${job.revisions}/${max} ${job.revisions >= max ? '— <b style="color:#e03131">ครบแล้ว ระบบจะปิดงานนี้ (กันวนซ้ำ)</b>' : ''}</p>
    <label>คำติชมถึงทีม AI</label><textarea id="rjText" rows="3" placeholder="เช่น ขอ Hook ที่สั้นกว่านี้ และเน้นโปรโมชัน"></textarea>
    <label>เริ่มแก้ไขจากขั้นตอน</label><select id="rjStep">${job.steps.filter((s) => s.status !== 'skipped').map((s) => `<option value="${s.key}" ${s.key === 'script' ? 'selected' : ''}>${esc(agent(s.agent).name)} — ${esc(s.title)}</option>`).join('')}</select>
    <div class="foot"><button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="rjGo">ส่งกลับแก้ไข</button></div>`);
  $('#rjGo').onclick = async () => {
    try {
      await api(`/api/jobs/${jobId}/reject`, { method: 'POST', body: { feedback: $('#rjText').value, fromStep: $('#rjStep').value } });
      closeModal();
    } catch (e) { toast(e.message, true); }
  };
}

// ---------- modals ----------
function openModal(html, wide = false) {
  $('#modal').className = `modal ${wide ? 'wide' : ''}`;
  $('#modal').innerHTML = html;
  $('#modalBack').classList.remove('hidden');
}
function closeModal() {
  $('#modalBack').classList.add('hidden');
  $('#modal').innerHTML = '';
}

function membersDialog() {
  const r = room();
  openModal(`<h2>สมาชิก AI ในห้อง ${esc(r.name)}</h2>
    <p style="color:var(--muted);font-size:13px">เลือก AI ที่จะเข้าร่วมงานในห้องนี้ — ใช้กับการประชุมทีมและ Pipeline (ตัวที่ไม่ได้เลือกจะถูกข้าม)</p>
    <div class="check-list" style="margin-top:12px">${S.data.agents.map((a) => `<label class="check-item"><input type="checkbox" value="${a.id}" ${r.members.includes(a.id) ? 'checked' : ''}>${avatar(a, 'xs')}<span>${esc(a.name)}<br><small style="color:var(--muted)">${esc(a.role)}</small></span></label>`).join('')}</div>
    <div class="foot"><button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="memSave">บันทึก</button></div>`);
  $('#memSave').onclick = async () => {
    const members = $$('#modal input[type=checkbox]:checked').map((i) => i.value);
    try { await api(`/api/rooms/${r.id}`, { method: 'PATCH', body: { members } }); closeModal(); } catch (e) { toast(e.message, true); }
  };
}

function newRoomDialog() {
  openModal(`<h2>สร้างห้อง / โปรเจกต์ใหม่</h2>
    <div class="row"><div style="flex:0 0 80px"><label>ไอคอน</label><input type="text" id="nrIcon" value="💼" maxlength="4"></div><div><label>ชื่อห้อง</label><input type="text" id="nrName" placeholder="เช่น Shopee Live"></div></div>
    <label>คำอธิบาย</label><input type="text" id="nrDesc" placeholder="ห้องนี้ใช้ทำอะไร">
    <div class="row"><div><label>หมวด</label><select id="nrGroup"><option>โปรเจกต์</option><option>ฝ่ายงาน</option></select></div>
    <div><label>แบรนด์</label><select id="nrBrand"><option value="">— ไม่ระบุ —</option>${Object.values(S.data.brands).map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></div></div>
    <label>สมาชิก AI</label>
    <div class="check-list">${S.data.agents.map((a) => `<label class="check-item"><input type="checkbox" value="${a.id}" checked>${avatar(a, 'xs')}${esc(a.name)}</label>`).join('')}</div>
    <div class="foot"><button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="nrGo">สร้างห้อง</button></div>`);
  $('#nrName').focus();
  $('#nrGo').onclick = async () => {
    try {
      const r = await api('/api/rooms', { method: 'POST', body: { icon: $('#nrIcon').value, name: $('#nrName').value, description: $('#nrDesc').value, group: $('#nrGroup').value, brand: $('#nrBrand').value || null, members: $$('#modal input[type=checkbox]:checked').map((i) => i.value) } });
      if (!S.data.rooms.some((x) => x.id === r.id)) S.data.rooms.push(r);
      closeModal();
      openRoom(r.id);
    } catch (e) { toast(e.message, true); }
  };
}

let CONN = null;
async function profileDialog(id) {
  const a = agent(id);
  CONN ||= await api('/api/connections');
  const rooms = S.data.rooms.filter((r) => r.members.includes(id)).map((r) => r.name);
  openModal(`<div class="profile-head">${avatar(a, 'lg')}<div><h2 style="margin:0">${esc(a.name)}</h2><small>${esc(a.vendor)}</small><small><b style="color:${a.color}">${esc(a.role)}</b></small></div></div>
    <p>${esc(a.duties)}</p>
    <h3>สถานะการเชื่อมต่อ</h3><p><span class="tag-mock">MOCK</span> ทำงานแบบจำลอง — <span class="untested">ยังไม่ได้ทดสอบเชื่อมต่อจริง</span></p>
    ${CONN.connections[id].map((c) => `<div class="chan"><span class="cat c${c.category}">${c.category}. ${esc(CONN.categories[c.category])}</span><span class="cn">${esc(c.channel)}</span><span class="nt">${esc(c.note)}</span></div>`).join('')}
    <h3>อยู่ในห้อง</h3><p style="color:var(--muted)">${rooms.map(esc).join(', ') || '-'}</p>
    <div class="foot"><button class="btn" data-close>ปิด</button><button class="btn primary" id="pfMention">@ เรียกในห้องนี้</button></div>`);
  $('#pfMention').onclick = () => {
    closeModal();
    const t = $('#input');
    t.value = `@${a.name} ${t.value}`;
    t.focus();
    autosize();
  };
}

// ---------- settings ----------
async function settingsDialog(section = 'connections') {
  CONN ||= await api('/api/connections');
  openModal(`<nav class="set-nav"><div class="nav-title">ตั้งค่า</div>
    <button data-sec="connections">การเชื่อมต่อ AI</button><button data-sec="budget">งบประมาณ</button>
    <button data-sec="env">ตรวจสอบเครื่อง</button><button data-sec="general">ทั่วไป</button>
    <div class="spacer"></div><button data-close>✕ ปิด</button></nav><div class="set-body" id="setBody"></div>`, true);
  showSection(section);
}

function showSection(sec) {
  $$('.set-nav button[data-sec]').forEach((b) => b.classList.toggle('active', b.dataset.sec === sec));
  const body = $('#setBody');
  const s = S.data.settings;
  if (sec === 'connections') {
    body.innerHTML = `<h2>การเชื่อมต่อ AI</h2>
      <p style="color:var(--muted);font-size:13px;margin-bottom:10px">Phase 1: ทุก AI ทำงานใน <b>Mock Mode</b> — <span class="untested">ยังไม่มีช่องทางใดผ่านการทดสอบเชื่อมต่อจริง</span> ข้อมูลช่องทางอ้างอิงเอกสารทางการ ณ ธ.ค. 2026 ควรตรวจหน้าราคาล่าสุดก่อนใช้งาน</p>
      <div class="legend">${Object.entries(CONN.categories).map(([k, v]) => `<span class="cat c${k}">${k}. ${esc(v)}</span>`).join('')}</div>
      ${S.data.agents.map((a) => `<div class="conn-card"><div class="conn-head">${avatar(a)}<div class="grow"><b>${esc(a.name)}</b> <small>${esc(a.vendor)} · ${esc(a.role)}</small></div>
        <select data-agent-mode="${a.id}"><option value="mock" selected>Mock Mode (จำลอง)</option><option disabled>CLI ด้วยบัญชีรายเดือน — Phase 2</option><option disabled>API (มีค่าใช้จ่าย) — Phase 2</option></select></div>
        ${CONN.connections[a.id].map((c) => `<div class="chan"><span class="cat c${c.category}">${c.category}</span><span class="cn">${esc(c.channel)}</span><span class="nt">${esc(c.note)}</span></div>`).join('')}</div>`).join('')}
      <div class="note">🔒 ความปลอดภัย: Phase 1 ไม่รับ API Key ใด ๆ · Phase 2 จะเก็บ Key ใน macOS Keychain (ไม่เก็บเป็นไฟล์ข้อความ) · ระบบจะไม่ดึง Session Token หรือหลบเลี่ยงข้อจำกัดของผู้ให้บริการ · ไฟล์แนบเก็บในเครื่องเท่านั้น ไม่ถูกส่งออกไปภายนอก<br>${esc(CONN.localToolsNote)}</div>`;
  } else if (sec === 'budget') {
    const b = s.budget;
    body.innerHTML = `<h2>งบประมาณและการควบคุมค่าใช้จ่าย</h2>
      <p style="color:var(--muted);font-size:13px">หน่วย USD · วงเงิน 0 = ไม่อนุมัติให้มีค่าใช้จ่าย · ระบบตรวจวงเงินก่อนเรียก AI ทุกครั้ง และหยุดงานทันทีเมื่อถึงวงเงิน</p>
      <table class="tbl" style="margin-top:12px"><tr><th>ผู้ให้บริการ</th><th>AI</th><th>รายวัน</th><th>รายเดือน</th><th>ใช้ไปวันนี้ / เดือนนี้</th></tr>
      ${Object.entries(S.data.providers).map(([p, info]) => `<tr><td><b>${esc(info.name)}</b></td><td>${info.agents.map((x) => esc(agent(x).name)).join(', ')}</td>
        <td><input type="number" min="0" step="0.5" data-b="${p}.daily" value="${b.providers[p].daily}"></td><td><input type="number" min="0" step="1" data-b="${p}.monthly" value="${b.providers[p].monthly}"></td>
        <td>${money(S.data.budget.providers[p].daily)} / ${money(S.data.budget.providers[p].monthly)}</td></tr>`).join('')}
      <tr><td><b>งบรวม</b></td><td>ทุกตัว</td><td><input type="number" min="0" step="0.5" data-b="global.daily" value="${b.global.daily}"></td><td><input type="number" min="0" step="1" data-b="global.monthly" value="${b.global.monthly}"></td><td>${money(S.data.budget.global.daily)} / ${money(S.data.budget.global.monthly)}</td></tr></table>
      <h3>ทดสอบระบบหยุดงานเมื่อถึงวงเงิน</h3>
      <label class="switch"><input type="checkbox" id="simCost" ${s.simulateCost ? 'checked' : ''}> เปิด "จำลองค่าใช้จ่าย" — Mock แต่ละครั้งนับเป็นเงินจำลอง (ไม่มีการเรียกเก็บเงินจริง)</label>
      <label>ค่าใช้จ่ายจำลองต่อครั้ง (USD)</label><input type="number" id="simPer" min="0" step="0.01" value="${s.simulatedCostPerCall}" style="width:140px">
      <div class="foot"><button class="btn primary" id="saveBudget">บันทึกงบประมาณ</button></div>`;
    $('#saveBudget').onclick = async () => {
      const budget = { global: {}, providers: {} };
      for (const i of $$('[data-b]', body)) {
        const [p, k] = i.dataset.b.split('.');
        const v = parseFloat(i.value) || 0;
        if (p === 'global') budget.global[k] = v; else (budget.providers[p] ||= {})[k] = v;
      }
      try {
        S.data.settings = await api('/api/settings', { method: 'PUT', body: { budget, simulateCost: $('#simCost').checked, simulatedCostPerCall: parseFloat($('#simPer').value) || 0 } });
        S.data.budget = await api('/api/budget');
        renderPanel();
        toast('บันทึกงบประมาณแล้ว');
        showSection('budget');
      } catch (e) { toast(e.message, true); }
    };
  } else if (sec === 'env') {
    body.innerHTML = `<h2>ตรวจสอบความพร้อมของเครื่อง</h2>
      <p style="color:var(--muted);font-size:13px">ตรวจแบบอ่านอย่างเดียว: ค้นหาโปรแกรมและอ่านเลขเวอร์ชันเท่านั้น ไม่ติดตั้ง ไม่แก้ไข และไม่อ่าน API Key/Token</p>
      <div class="foot" style="justify-content:flex-start"><button class="btn primary" id="runEnv">🔍 ตรวจสอบเครื่องตอนนี้</button></div><div id="envOut"></div>`;
    $('#runEnv').onclick = async () => {
      $('#envOut').innerHTML = '<p class="empty">กำลังตรวจสอบ…</p>';
      try {
        const r = await api('/api/envcheck', { method: 'POST', body: {} });
        $('#envOut').innerHTML = `<p style="margin-top:12px"><b>${esc(r.os)}</b> · ${esc(r.cpu)} · RAM ${r.memoryGB} GB · Node ที่รันโปรแกรม ${esc(r.nodeRuntime)}</p>
          <table class="tbl" style="margin-top:8px"><tr><th>เครื่องมือ</th><th>สถานะ</th><th>เวอร์ชัน / ตำแหน่ง</th></tr>
          ${r.tools.map((t) => `<tr><td>${esc(t.label)}</td><td>${t.found ? '<span class="yes">✓ พบ</span>' : '<span class="no">✗ ไม่พบ</span>'}</td><td>${esc(t.version || '')}<br><code>${esc(t.path || '')}</code></td></tr>`).join('')}
          ${r.apps.map((t) => `<tr><td>${esc(t.label)} (แอป)</td><td>${t.found ? '<span class="yes">✓ พบ</span>' : '<span class="no">✗ ไม่พบ</span>'}</td><td></td></tr>`).join('')}</table>
          <h3>MCP Servers ที่ตั้งค่าไว้</h3>${r.mcp.length ? r.mcp.map((m) => `<p><b>${esc(m.label)}</b>: ${m.servers.length ? m.servers.map(esc).join(', ') : '(ไม่มี)'} ${m.error ? `<span class="no">${esc(m.error)}</span>` : ''}</p>`).join('') : '<p style="color:var(--muted)">ไม่พบไฟล์ตั้งค่า MCP</p>'}
          <div class="note">${r.notes.map(esc).join('<br>')}<br>ตรวจเมื่อ ${new Date(r.checkedAt).toLocaleString('th-TH')}</div>`;
      } catch (e) { $('#envOut').innerHTML = `<p class="no">${esc(e.message)}</p>`; }
    };
  } else {
    body.innerHTML = `<h2>ทั่วไป</h2>
      <label>ธีม</label><select id="gTheme" style="width:200px"><option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Dark Mode</option><option value="light" ${s.theme === 'light' ? 'selected' : ''}>Light Mode</option></select>
      <label>ความเร็วจำลองการตอบ (มิลลิวินาทีต่อการเรียก AI)</label><input type="number" id="gDelay" min="0" max="5000" step="100" value="${s.mockDelayMs}" style="width:200px">
      <label>จำนวนรอบแก้ไขสูงสุดต่องาน (กันวนซ้ำ)</label><input type="number" id="gRev" min="0" max="5" value="${s.maxRevisions}" style="width:200px">
      <div class="foot" style="justify-content:flex-start"><button class="btn primary" id="gSave">บันทึก</button></div>
      <h3>หยุดฉุกเฉิน</h3><p style="color:var(--muted);font-size:13px">หยุด AI ทุกตัวและยกเลิกงานที่กำลังทำทันที</p>
      <button class="btn ${s.emergencyStop ? '' : 'red'}" id="gStop">${s.emergencyStop ? 'ปลดล็อกระบบ' : '⏻ หยุดฉุกเฉิน'}</button>
      <div class="note">ข้อมูลทั้งหมด (แชต งาน ไฟล์) เก็บในโฟลเดอร์ <code>boss-ai-studio/data/</code> บนเครื่องนี้เท่านั้น</div>`;
    $('#gSave').onclick = async () => {
      try {
        S.data.settings = await api('/api/settings', { method: 'PUT', body: { theme: $('#gTheme').value, mockDelayMs: parseInt($('#gDelay').value, 10) || 0, maxRevisions: parseInt($('#gRev').value, 10) || 0 } });
        applyTheme();
        toast('บันทึกแล้ว');
      } catch (e) { toast(e.message, true); }
    };
    $('#gStop').onclick = () => toggleStop().then(() => showSection('general'));
  }
}

async function toggleStop() {
  const on = !S.data.settings.emergencyStop;
  if (on && !confirm('หยุด AI ทุกตัวและยกเลิกงานที่กำลังทำ?')) return;
  try {
    S.data.settings = await api('/api/emergency-stop', { method: 'POST', body: { on } });
    renderStop();
    toast(on ? 'หยุดฉุกเฉินแล้ว' : 'ปลดล็อกระบบแล้ว');
  } catch (e) { toast(e.message, true); }
}

// ---------- events ----------
function bindUI() {
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, [data-zoom], a');
    if (e.target === $('#modalBack')) return closeModal();
    if (!t) return;
    if (t.dataset.room) return openRoom(t.dataset.room);
    if (t.dataset.agent) return profileDialog(t.dataset.agent);
    if (t.dataset.act === 'files') { S.tab = 'files'; return renderPanel(); }
    if (t.dataset.act) return jobAction(t.dataset.act, t.dataset.job);
    if (t.dataset.tab) { S.tab = t.dataset.tab; return renderPanel(); }
    if (t.dataset.filter) { S.fileFilter = t.dataset.filter; return renderPanel(); }
    if (t.dataset.mode) return setMode(t.dataset.mode);
    if (t.dataset.suggest) { $('#input').value = t.dataset.suggest; autosize(); return $('#input').focus(); }
    if (t.dataset.unattach !== undefined) { S.pending.splice(+t.dataset.unattach, 1); return renderAttachRow(); }
    if (t.dataset.mi !== undefined) return pickMention(+t.dataset.mi);
    if (t.dataset.close !== undefined) return closeModal();
    if (t.dataset.sec) return showSection(t.dataset.sec);
    if (t.dataset.openSettings) return settingsDialog(t.dataset.openSettings);
    if (t.dataset.zoom) {
      const lb = document.createElement('div');
      lb.className = 'lightbox';
      lb.innerHTML = `<img src="${esc(t.dataset.zoom)}" alt="">`;
      lb.onclick = () => lb.remove();
      document.body.append(lb);
    }
  });

  $('#btnSend').onclick = send;
  $('#btnAttach').onclick = () => $('#fileInput').click();
  $('#fileInput').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };
  $('#btnNewRoom').onclick = newRoomDialog;
  $('#btnMembers').onclick = membersDialog;
  $('#memberStack').onclick = membersDialog;
  $('#btnMeeting').onclick = () => { setMode('meeting'); $('#input').focus(); };
  $('#btnReport').onclick = () => api('/api/daily-report', { method: 'POST', body: { roomId: S.room } }).catch((e) => toast(e.message, true));
  $('#btnSettings').onclick = () => settingsDialog();
  $('#btnStop').onclick = toggleStop;
  $('#btnUnstop').onclick = toggleStop;
  $('#btnTheme').onclick = async () => {
    const theme = S.data.settings.theme === 'dark' ? 'light' : 'dark';
    S.data.settings.theme = theme;
    applyTheme();
    api('/api/settings', { method: 'PUT', body: { theme } }).catch(() => {});
  };
  $('#btnPanel').onclick = () => {
    const app = $('#app');
    if (window.innerWidth <= 1100) app.classList.toggle('show-panel');
    else app.classList.toggle('no-panel');
  };

  const input = $('#input');
  input.addEventListener('input', () => { autosize(); updateMention(); });
  input.addEventListener('click', updateMention);
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return; // ระหว่างพิมพ์ด้วย IME
    if (S.mention) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = S.mention.items.length;
        S.mention.sel = (S.mention.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
        return updateMention();
      }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); return pickMention(S.mention.sel); }
      if (e.key === 'Escape') return closeMention();
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); $('.lightbox')?.remove(); } });

  // ลากไฟล์มาวาง
  const chat = $('.chat');
  let depth = 0;
  chat.addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { depth++; $('#dropOverlay').classList.remove('hidden'); } });
  chat.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('#dropOverlay').classList.add('hidden'); } });
  chat.addEventListener('dragover', (e) => e.preventDefault());
  chat.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    $('#dropOverlay').classList.add('hidden');
    if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]);
  });
  input.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) { e.preventDefault(); addFiles(files); }
  });
}

init().catch((e) => {
  document.body.innerHTML = `<div style="padding:40px;font-family:sans-serif">เปิดโปรแกรมไม่สำเร็จ: ${esc(e.message)}<br>ตรวจสอบว่าเซิร์ฟเวอร์ทำงานอยู่ (npm start)</div>`;
});
