// ตัวประสานงานทีม AI: แชต, ประชุม, สายการผลิต (Pipeline), การส่งต่องาน และการอนุมัติ
//
// กลไกกันวนซ้ำ/กันค่าใช้จ่ายเกิน:
//  1) AI ตอบได้เฉพาะเมื่อ BOSS สั่ง — ข้อความของ AI จะไม่ถูกนำไปแยก @Mention ต่อ (AI เรียก AI กันเองไม่ได้)
//  2) การส่งต่องานทำโดยตัวประสานงานเท่านั้น ตามลำดับขั้นตอนที่กำหนดตายตัว
//  3) ประชุมทีมได้ 1 รอบต่อคำสั่ง
//  4) จำกัดจำนวนรอบแก้ไข (maxRevisions) และจำนวนขั้นตอนสูงสุดต่องาน (MAX_STEP_RUNS)
//  5) ตรวจงบประมาณก่อนทุกการเรียก AI และหยุดงานทันทีเมื่อถึงวงเงิน
//  6) งานผลิตที่ตรวจพบจากข้อความต้องกด "เริ่มงาน" ยืนยันก่อน
import fs from 'node:fs';
import path from 'node:path';
import { getAgent, BRANDS } from './agents.js';
import { id } from './store.js';
import { BudgetError, dayKey } from './budget.js';
import { parseMentions, detectProductionCommand, detectBrand, complianceCheck } from './text.js';
import { providerFor } from './providers/index.js';

export const MAX_STEP_RUNS = 20;

export const PIPELINES = {
  video: [
    { key: 'strategy', agent: 'chatgpt', title: 'วางกลยุทธ์และกำหนดจุดขาย' },
    { key: 'trends', agent: 'grok', title: 'สำรวจเทรนด์และหาแนวทางใหม่' },
    { key: 'script', agent: 'claude', title: 'เขียนสคริปต์และ Storyboard' },
    { key: 'images', agent: 'gemini', title: 'สร้างภาพประกอบ' },
    { key: 'scenes', agent: 'flow', title: 'สร้างฉากวิดีโอ' },
    { key: 'edit', agent: 'codex', title: 'ตัดต่อ ใส่เสียง ซับไตเติล ราคา และจัดเก็บผลงาน' },
  ],
  image: [
    { key: 'strategy', agent: 'chatgpt', title: 'วางกลยุทธ์และกำหนดจุดขาย' },
    { key: 'trends', agent: 'grok', title: 'สำรวจเทรนด์และหาแนวทางใหม่' },
    { key: 'script', agent: 'claude', title: 'เขียนคอนเซปต์และ Prompt ภาพ' },
    { key: 'images', agent: 'gemini', title: 'สร้างภาพโฆษณา' },
    { key: 'edit', agent: 'codex', title: 'ปรับขนาด ใส่ราคา และจัดเก็บไฟล์' },
  ],
};

const ACTIVE = ['running'];

export class Orchestrator {
  constructor({ store, budget, emit = () => {} }) {
    this.store = store;
    this.budget = budget;
    this.emit = emit;
    this.busy = new Map();
    // งานที่ค้างอยู่ตอนปิดโปรแกรม → ทำเครื่องหมายว่าถูกขัดจังหวะ กดทำต่อได้
    for (const j of store.data.jobs) {
      if (j.status === 'running') {
        j.status = 'interrupted';
        for (const s of j.steps) if (s.status === 'running') s.status = 'pending';
      }
    }
  }

  get settings() {
    return this.store.data.settings;
  }

  // ---------- ข้อความ ----------
  post(roomId, msg) {
    const m = { id: id('m_'), roomId, createdAt: Date.now(), attachments: [], ...msg };
    this.store.messages(roomId).push(m);
    this.store.save();
    this.emit('message', m);
    return m;
  }

  system(roomId, text, extra = {}) {
    return this.post(roomId, { sender: 'system', kind: 'system', text, ...extra });
  }

  updateMessage(m) {
    this.store.save();
    this.emit('message:update', m);
  }

  setBusy(agentId, delta) {
    const n = Math.max(0, (this.busy.get(agentId) || 0) + delta);
    this.busy.set(agentId, n);
    this.emit('agent', { id: agentId, status: n > 0 ? 'working' : 'idle' });
  }

  agentStatus() {
    return Object.fromEntries([...this.busy].map(([k, v]) => [k, v > 0 ? 'working' : 'idle']));
  }

  delay() {
    const ms = this.settings.mockDelayMs;
    return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
  }

  // ---------- เรียก AI หนึ่งครั้ง (ผ่านด่านงบประมาณเสมอ) ----------
  async callAgent(agentId, req, jobId = null) {
    const agent = getAgent(agentId);
    const mode = this.settings.agentModes[agentId] || 'mock';
    const provider = providerFor(mode);
    const simulated = mode === 'mock' && this.settings.simulateCost;
    const estimate = simulated ? Number(this.settings.simulatedCostPerCall) || 0 : 0;
    this.budget.check(agent.provider, estimate); // โยน BudgetError ถ้าเกินวงเงิน
    this.setBusy(agentId, +1);
    try {
      await this.delay();
      const result = await provider.generate({ agentId, ...req });
      this.budget.record({
        provider: agent.provider, agentId, mode, simulated, jobId,
        cost: mode === 'mock' ? estimate : result.costUsd || estimate,
      });
      this.emit('budget', this.budget.summary());
      return result;
    } finally {
      this.setBusy(agentId, -1);
    }
  }

  // ---------- รับข้อความจาก BOSS ----------
  async handleBoss(roomId, { text = '', attachments = [], mode = 'chat' } = {}) {
    const room = this.store.room(roomId);
    if (!room) throw Object.assign(new Error('ไม่พบห้องแชต'), { status: 404 });
    text = String(text).trim();
    if (!text && !attachments.length) throw Object.assign(new Error('ข้อความว่าง'), { status: 400 });

    const msgs = this.store.messages(roomId);
    const last = [...msgs].reverse().find((m) => m.sender === 'boss');
    if (last && last.text === text && text && Date.now() - last.createdAt < 3000) {
      throw Object.assign(new Error('ข้อความซ้ำ — ระบบป้องกันการส่งซ้ำ'), { status: 409 });
    }

    const bossMsg = this.post(roomId, { sender: 'boss', kind: 'text', text, attachments, mode });

    if (this.settings.emergencyStop) {
      this.system(roomId, '⛔ ระบบอยู่ในสถานะหยุดฉุกเฉิน AI จะไม่ทำงาน — ปลดล็อกได้ที่ปุ่ม "หยุดฉุกเฉิน" ด้านซ้ายล่าง');
      return { message: bossMsg };
    }

    const mentions = parseMentions(text);
    const prod = detectProductionCommand(text, room.brand || null);

    if (mode === 'pipeline') {
      const brief = prod || { kind: 'video', count: 1, brand: detectBrand(text) || room.brand || null };
      const job = this.createJob(room, brief, text);
      try {
        this.startJob(job.id);
      } catch (e) {
        this.fail(roomId, e);
      }
      return { message: bossMsg, job };
    }
    if (mode === 'meeting' || mentions.all) {
      this.meeting(room, text, attachments).catch((e) => this.fail(roomId, e));
      return { message: bossMsg };
    }
    if (mentions.agents.length) {
      this.replies(room, mentions.agents, text, attachments).catch((e) => this.fail(roomId, e));
      return { message: bossMsg };
    }
    if (prod) {
      const job = this.createJob(room, prod, text);
      return { message: bossMsg, job };
    }
    this.system(roomId, '💡 ยังไม่มี AI ถูกเรียก (เพื่อประหยัดค่าใช้จ่าย AI จะตอบเฉพาะเมื่อถูกเรียก) — พิมพ์ @ชื่อ AI, @ทีม, กด "ประชุมทีม" หรือสั่งงานผลิต', { kind: 'hint' });
    return { message: bossMsg };
  }

  fail(roomId, e) {
    if (e instanceof BudgetError) {
      this.system(roomId, `⛔ หยุดการเรียก AI: ${e.message}\nปรับวงเงินได้ที่ ตั้งค่า → งบประมาณ`, { kind: 'alert' });
    } else {
      this.system(roomId, `⚠️ เกิดข้อผิดพลาด: ${e.message}`, { kind: 'alert' });
    }
  }

  async replies(room, agentIds, text, attachments) {
    for (const a of agentIds) {
      const note = room.members.includes(a) ? '' : `\n(หมายเหตุ: ${getAgent(a).name} ไม่ได้เป็นสมาชิกห้องนี้ แต่ตอบตามที่ BOSS เรียก)`;
      const r = await this.callAgent(a, { task: 'chat', input: { text, attachments } });
      this.post(room.id, { sender: a, kind: 'text', text: r.text + note, mock: true });
    }
  }

  async meeting(room, text, attachments) {
    const members = room.members.filter((a) => getAgent(a));
    if (!members.length) return this.system(room.id, 'ห้องนี้ยังไม่มีสมาชิก AI — เพิ่มได้ที่ปุ่ม "สมาชิก"');
    this.system(room.id, `📋 เริ่มประชุมทีม (1 รอบ) — ผู้เข้าร่วม: ${members.map((a) => getAgent(a).name).join(', ')}`);
    for (const a of members) {
      const r = await this.callAgent(a, { task: 'meeting', input: { text, attachments } });
      this.post(room.id, { sender: a, kind: 'text', text: r.text, mock: true });
    }
    this.system(room.id, [
      '**สรุปการประชุม (Mock)**',
      ...members.map((a) => `- ${getAgent(a).name} (${getAgent(a).role}): พร้อมรับงานตามหน้าที่`),
      'ขั้นตอนถัดไป: กด "สั่งงาน Pipeline" เพื่อให้ทีมเริ่มผลิตตามลำดับ',
    ].join('\n'), { kind: 'summary' });
  }

  // ---------- งานผลิต (Pipeline) ----------
  createJob(room, brief, command) {
    const kind = brief.kind === 'image' ? 'image' : 'video';
    const b = BRANDS[brief.brand];
    const unit = kind === 'image' ? 'ภาพ' : 'คลิป';
    const steps = PIPELINES[kind].map((s) => ({
      ...s,
      status: room.members.includes(s.agent) ? 'pending' : 'skipped',
      output: null, summary: null, files: [], startedAt: null, finishedAt: null,
    }));
    const job = {
      id: id('job_'),
      roomId: room.id,
      title: `${b ? b.name : room.name} · ${kind === 'image' ? 'ภาพโฆษณา' : 'คลิปโฆษณา'} ${brief.count} ${unit}`,
      command,
      brief: { kind, count: brief.count, brand: brief.brand || null, brandName: b?.name || room.name },
      status: 'draft',
      mode: 'mock',
      steps,
      revisions: 0,
      revisionNote: null,
      stepRuns: 0,
      compliance: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.store.data.jobs.push(job);
    const skipped = steps.filter((s) => s.status === 'skipped').map((s) => getAgent(s.agent).name);
    const msg = this.post(room.id, {
      sender: 'system',
      kind: 'proposal',
      jobId: job.id,
      text: [
        `🧭 แผนงาน: **${job.title}**`,
        ...steps.map((s, i) => `${i + 1}. ${getAgent(s.agent).name} — ${s.title}${s.status === 'skipped' ? ' (ข้าม: ไม่ได้อยู่ในห้อง)' : ''}`),
        `${steps.length + 1}. ส่งผลงานให้ BOSS ตรวจสอบและอนุมัติ`,
        skipped.length ? `เพิ่มสมาชิกได้ที่ปุ่ม "สมาชิก" ถ้าต้องการให้ ${skipped.join(', ')} ร่วมงาน` : '',
      ].filter(Boolean).join('\n'),
    });
    job.proposalMessageId = msg.id;
    this.emitJob(job);
    return job;
  }

  job(jobId) {
    const j = this.store.data.jobs.find((x) => x.id === jobId);
    if (!j) throw Object.assign(new Error('ไม่พบงาน'), { status: 404 });
    return j;
  }

  emitJob(job) {
    job.updatedAt = Date.now();
    this.store.save();
    this.emit('job', job);
  }

  startJob(jobId) {
    const job = this.job(jobId);
    if (!['draft', 'interrupted', 'blocked_budget'].includes(job.status)) {
      throw Object.assign(new Error(`งานนี้อยู่ในสถานะ ${job.status} เริ่มไม่ได้`), { status: 409 });
    }
    if (this.settings.emergencyStop) throw Object.assign(new Error('ระบบหยุดฉุกเฉินอยู่'), { status: 423 });
    const running = this.store.data.jobs.filter((j) => ACTIVE.includes(j.status)).length;
    if (running >= this.settings.maxConcurrentJobs) {
      throw Object.assign(new Error(`มีงานกำลังทำอยู่ ${running} งาน (สูงสุด ${this.settings.maxConcurrentJobs})`), { status: 429 });
    }
    const from = job.steps.findIndex((s) => s.status !== 'done' && s.status !== 'skipped');
    const p = this.runJob(job, from === -1 ? job.steps.length : from).catch((e) => {
      job.status = 'failed';
      this.emitJob(job);
      this.fail(job.roomId, e);
      return job;
    });
    job._promise = p;
    return p;
  }

  async runJob(job, fromIndex) {
    const wasDraft = job.status === 'draft';
    job.status = 'running';
    this.emitJob(job);
    if (wasDraft) this.system(job.roomId, `▶️ เริ่มงาน "${job.title}" (Mock Mode)`, { jobId: job.id });
    else this.system(job.roomId, `▶️ ทำงาน "${job.title}" ต่อจากขั้นตอนที่ ${fromIndex + 1}`, { jobId: job.id });

    for (let i = fromIndex; i < job.steps.length; i++) {
      const step = job.steps[i];
      if (step.status === 'skipped' || step.status === 'done') continue;
      if (job.status !== 'running') return job; // ถูกยกเลิกระหว่างทาง
      if (++job.stepRuns > MAX_STEP_RUNS) {
        job.status = 'failed';
        this.system(job.roomId, `⚠️ หยุดงาน "${job.title}" — ระบบกันวนซ้ำ (เกิน ${MAX_STEP_RUNS} ขั้นตอน)`, { kind: 'alert' });
        this.emitJob(job);
        return job;
      }

      const ctx = { revisionNote: job.revisionNote };
      for (const s of job.steps.slice(0, i)) if (s.status === 'done') ctx[s.key] = s.summary;

      step.status = 'running';
      step.startedAt = Date.now();
      this.emitJob(job);

      let result;
      try {
        result = await this.callAgent(step.agent, { task: 'step', step: step.key, brief: job.brief, context: ctx }, job.id);
      } catch (e) {
        step.status = e instanceof BudgetError ? 'blocked' : 'failed';
        job.status = e instanceof BudgetError ? 'blocked_budget' : 'failed';
        if (step.status === 'blocked') step.status = 'pending';
        this.emitJob(job);
        this.system(job.roomId, e instanceof BudgetError
          ? `⛔ หยุดงาน "${job.title}" ที่ขั้นตอน ${i + 1} (${getAgent(step.agent).name}): ${e.message}\nปรับวงเงินในหน้าตั้งค่าแล้วกด "ทำต่อ" ที่แถบงานด้านขวา`
          : `⚠️ งาน "${job.title}" ล้มเหลวที่ขั้นตอน ${i + 1}: ${e.message}`, { kind: 'alert', jobId: job.id });
        return job;
      }
      if (job.status !== 'running') return job; // ถูกยกเลิกขณะ AI ทำงาน

      const files = this.saveArtifacts(job, step, result.artifacts || []);
      step.output = result.text;
      step.summary = result.summary || {};
      step.files = files.map((f) => f.id);
      step.status = 'done';
      step.finishedAt = Date.now();

      const next = job.steps.slice(i + 1).find((s) => s.status !== 'skipped');
      const handoff = next
        ? `📨 ส่งต่อให้ @${getAgent(next.agent).name}: ${next.title}`
        : '📨 ส่งผลงานทั้งหมดให้ BOSS ตรวจสอบ';
      this.post(job.roomId, {
        sender: step.agent, kind: 'text', mock: true, jobId: job.id, stepIndex: i,
        text: `${result.text}\n\n${handoff}`,
        attachments: files.map(fileRef),
      });
      this.emitJob(job);
    }

    // ตรวจข้อความโฆษณาทั้งหมดก่อนส่งให้ BOSS
    const allText = job.steps.map((s) => s.output || '').join('\n') + '\n' + job.steps
      .flatMap((s) => s.files).map((fid) => this.readFileText(fid)).join('\n');
    job.compliance = complianceCheck(allText);
    job.status = 'awaiting_approval';
    const m = this.post(job.roomId, {
      sender: 'system', kind: 'approval', jobId: job.id,
      text: `✅ งาน "${job.title}" เสร็จครบทุกขั้นตอน (Mock) — รอ BOSS ตรวจสอบและอนุมัติ\n${job.compliance.length
        ? `⚠️ พบคำเสี่ยงด้านโฆษณา ${job.compliance.length} รายการ: ${job.compliance.map((c) => `"${c.phrase}" (${c.why})`).join(', ')}`
        : 'ตรวจข้อความโฆษณาแล้ว: ไม่พบคำกล่าวอ้างด้านสุขภาพหรือการรับประกันผลที่เสี่ยง'}`,
    });
    job.approvalMessageId = m.id;
    this.emitJob(job);
    return job;
  }

  saveArtifacts(job, step, artifacts) {
    const dir = path.join(this.store.dir, 'artifacts', job.id);
    fs.mkdirSync(dir, { recursive: true });
    return artifacts.map((a) => {
      const fname = `r${job.revisions}-${a.name.replace(/[^\w.\-]/g, '_')}`;
      fs.writeFileSync(path.join(dir, fname), a.content);
      const f = {
        id: id('f_'), roomId: job.roomId, jobId: job.id, agentId: step.agent, source: 'artifact',
        name: a.name, type: a.type, size: Buffer.byteLength(a.content), mock: true, approved: false,
        url: `/files/artifacts/${job.id}/${fname}`, revision: job.revisions, createdAt: Date.now(),
      };
      this.store.data.files.push(f);
      this.emit('file', f);
      return f;
    });
  }

  readFileText(fileId) {
    const f = this.store.data.files.find((x) => x.id === fileId);
    if (!f || !/^(text|application\/json)/.test(f.type)) return '';
    try {
      return fs.readFileSync(path.join(this.store.dir, f.url.replace(/^\/files\//, '')), 'utf8');
    } catch {
      return '';
    }
  }

  resolveApproval(job, label) {
    const m = this.store.messages(job.roomId).find((x) => x.id === job.approvalMessageId);
    if (m) {
      m.resolved = label;
      this.updateMessage(m);
    }
  }

  approve(jobId) {
    const job = this.job(jobId);
    if (job.status !== 'awaiting_approval') throw Object.assign(new Error('งานนี้ไม่ได้รออนุมัติ'), { status: 409 });
    job.status = 'approved';
    job.approvedAt = Date.now();
    for (const f of this.store.data.files) if (f.jobId === job.id && f.revision === job.revisions) f.approved = true;
    this.resolveApproval(job, 'อนุมัติแล้ว');
    this.system(job.roomId, `🎉 BOSS อนุมัติงาน "${job.title}" แล้ว — ไฟล์ถูกทำเครื่องหมายว่าอนุมัติในคลังผลงาน (ยังเป็นไฟล์จำลอง ไม่มีการเผยแพร่จริง)`, { jobId });
    this.emitJob(job);
    return job;
  }

  reject(jobId, { feedback = '', fromStep } = {}) {
    const job = this.job(jobId);
    if (job.status !== 'awaiting_approval') throw Object.assign(new Error('งานนี้ไม่ได้รออนุมัติ'), { status: 409 });
    this.resolveApproval(job, 'ส่งกลับแก้ไข');
    if (job.revisions >= this.settings.maxRevisions) {
      job.status = 'rejected';
      this.system(job.roomId, `↩️ ไม่อนุมัติงาน "${job.title}" — แก้ไขครบ ${this.settings.maxRevisions} รอบแล้ว (ระบบกันวนซ้ำ) กรุณาสั่งงานใหม่`, { jobId, kind: 'alert' });
      this.emitJob(job);
      return job;
    }
    let idx = job.steps.findIndex((s) => s.key === (fromStep || 'script') && s.status !== 'skipped');
    if (idx < 0) idx = job.steps.findIndex((s) => s.status !== 'skipped');
    job.revisions += 1;
    job.revisionNote = String(feedback).slice(0, 500) || 'ปรับปรุงให้ดีขึ้น';
    for (const s of job.steps.slice(idx)) if (s.status !== 'skipped') Object.assign(s, { status: 'pending', output: null, summary: null, files: [] });
    this.system(job.roomId, `↩️ BOSS ส่งงานกลับแก้ไข (รอบที่ ${job.revisions}/${this.settings.maxRevisions}) เริ่มใหม่ที่: ${getAgent(job.steps[idx].agent).name} — ${job.steps[idx].title}\nคำติชม: "${job.revisionNote}"`, { jobId });
    job.status = 'revising';
    job._promise = this.runJob(job, idx).catch((e) => {
      job.status = 'failed';
      this.emitJob(job);
      this.fail(job.roomId, e);
      return job;
    });
    return job;
  }

  cancel(jobId) {
    const job = this.job(jobId);
    if (['approved', 'rejected', 'cancelled'].includes(job.status)) return job;
    job.status = 'cancelled';
    for (const s of job.steps) if (s.status === 'running' || s.status === 'pending') s.status = 'cancelled';
    this.system(job.roomId, `⏹️ ยกเลิกงาน "${job.title}"`, { jobId });
    this.emitJob(job);
    return job;
  }

  setEmergencyStop(on) {
    this.settings.emergencyStop = !!on;
    if (on) {
      for (const j of this.store.data.jobs) if (['running', 'revising', 'draft'].includes(j.status)) this.cancel(j.id);
    }
    this.store.save();
    this.emit('settings', this.settings);
    return this.settings;
  }

  // ---------- รายงานประจำวัน (สรุปจากข้อมูลจริงในเครื่อง ไม่ใช้ AI) ----------
  dailyReport(roomId = 'daily') {
    const today = dayKey();
    const isToday = (t) => dayKey(new Date(t)) === today;
    const jobs = this.store.data.jobs.filter((j) => isToday(j.createdAt));
    const count = (st) => jobs.filter((j) => j.status === st).length;
    const msgs = Object.values(this.store.data.messages).flat().filter((m) => isToday(m.createdAt));
    const sum = this.budget.summary();
    const lines = [
      `**รายงานประจำวัน ${today}**`,
      `งานทั้งหมด ${jobs.length} งาน · อนุมัติ ${count('approved')} · รออนุมัติ ${count('awaiting_approval')} · กำลังทำ ${count('running')} · หยุดเพราะงบ ${count('blocked_budget')}`,
      ...jobs.map((j) => `- ${j.title} — ${STATUS_TH[j.status] || j.status}`),
      `ข้อความวันนี้ ${msgs.length} ข้อความ (จาก AI ${msgs.filter((m) => getAgent(m.sender) && m.sender !== 'boss').length})`,
      'ค่าใช้จ่ายวันนี้: ' + Object.entries(sum.providers).map(([p, v]) => `${p} $${v.daily}`).join(' · ') + ` · รวม $${sum.global.daily}`,
      'หมายเหตุ: Phase 1 ใช้ Mock Mode ทั้งหมด จึงไม่มีค่าใช้จ่ายจริง',
    ];
    return this.system(roomId, lines.join('\n'), { kind: 'report' });
  }
}

export const STATUS_TH = {
  draft: 'รอเริ่มงาน', running: 'กำลังทำ', revising: 'กำลังแก้ไข', awaiting_approval: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว', rejected: 'ไม่อนุมัติ', cancelled: 'ยกเลิก', failed: 'ล้มเหลว',
  blocked_budget: 'หยุด: ถึงวงเงิน', interrupted: 'ถูกขัดจังหวะ',
};

export function fileRef(f) {
  return { id: f.id, name: f.name, type: f.type, size: f.size, url: f.url, mock: !!f.mock };
}
