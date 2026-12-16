// ที่เก็บข้อมูลแบบไฟล์ JSON ในเครื่อง (ไม่ส่งข้อมูลออกนอกเครื่อง)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ALL_AGENT_IDS, PROVIDERS } from './agents.js';

export const id = (p = '') => p + crypto.randomUUID().replace(/-/g, '').slice(0, 12);

export function defaultSettings() {
  const providers = {};
  for (const p of Object.keys(PROVIDERS)) providers[p] = { daily: 0, monthly: 0 };
  return {
    theme: 'dark',
    mockDelayMs: 900,
    // โหมดจำลองค่าใช้จ่าย: ใช้ทดสอบระบบหยุดงานเมื่อถึงวงเงิน (ไม่มีการเรียกเงินจริง)
    simulateCost: false,
    simulatedCostPerCall: 0.05,
    emergencyStop: false,
    maxRevisions: 2,
    maxConcurrentJobs: 3,
    // งบประมาณเป็น USD; 0 = ไม่อนุมัติให้มีค่าใช้จ่าย
    budget: { global: { daily: 0, monthly: 0 }, providers },
    // Phase 1 รองรับเฉพาะ mock
    agentModes: Object.fromEntries(ALL_AGENT_IDS.map((a) => [a, 'mock'])),
  };
}

const ROOM_SEED = [
  { id: 'general', name: 'General', icon: '💬', group: 'ห้องหลัก', description: 'ห้องประชุมทีม AI', members: ALL_AGENT_IDS },
  { id: 'yumiko', name: 'YUMIKO', icon: '🫙', group: 'โปรเจกต์', brand: 'yumiko', description: 'น้ำมันงาดำ', members: ALL_AGENT_IDS },
  { id: 'leriche', name: 'LE RICHE', icon: '☕', group: 'โปรเจกต์', brand: 'leriche', description: 'กาแฟกระเทียมดำ', members: ALL_AGENT_IDS },
  { id: 'creative', name: 'Creative Studio', icon: '🎬', group: 'ฝ่ายงาน', description: 'ฝ่ายผลิตภาพและวิดีโอ', members: ['claude', 'gemini', 'flow', 'codex'] },
  { id: 'fbads', name: 'Facebook Ads', icon: '📣', group: 'ฝ่ายงาน', description: 'วิเคราะห์และวางแผนโฆษณา', members: ['chatgpt', 'grok', 'claude'] },
  { id: 'automation', name: 'Automation', icon: '⚙️', group: 'ฝ่ายงาน', description: 'พัฒนาระบบอัตโนมัติ', members: ['codex', 'claude'] },
  { id: 'daily', name: 'Daily Report', icon: '📊', group: 'ห้องหลัก', description: 'รายงานการทำงานประจำวัน', members: ALL_AGENT_IDS },
];

export function seedData() {
  const now = Date.now();
  const rooms = ROOM_SEED.map((r, i) => ({ ...r, members: [...r.members], createdAt: now + i }));
  const messages = {};
  for (const r of rooms) {
    messages[r.id] = [{
      id: id('m_'),
      roomId: r.id,
      sender: 'system',
      kind: 'system',
      text: `ยินดีต้อนรับสู่ห้อง ${r.name} — ${r.description}\nพิมพ์ @ เพื่อเรียก AI รายตัว, @ทีม หรือกด "ประชุมทีม" เพื่อเรียกทุกคน, หรือสั่งงานผลิต เช่น "ผลิตคลิปโฆษณา 4 คลิป"`,
      createdAt: now,
    }];
  }
  return { version: 1, rooms, messages, jobs: [], ledger: [], files: [], settings: defaultSettings() };
}

export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'db.json');
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(path.join(dir, 'uploads'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'artifacts'), { recursive: true });
    this.data = this.#load() || seedData();
    // เติมค่าตั้งค่าใหม่ที่อาจยังไม่มีในไฟล์เดิม
    const d = defaultSettings();
    this.data.settings = { ...d, ...this.data.settings, budget: { ...d.budget, ...(this.data.settings?.budget || {}) } };
    this.timer = null;
    this.flush();
  }

  #load() {
    if (!fs.existsSync(this.file)) return null;
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      // เก็บไฟล์เสียไว้ ไม่ลบทิ้ง แล้วเริ่มใหม่
      fs.copyFileSync(this.file, `${this.file}.corrupt-${Date.now()}`);
      return null;
    }
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 200);
  }

  flush() {
    clearTimeout(this.timer);
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, (k, v) => (k.startsWith('_') ? undefined : v)));
    fs.renameSync(tmp, this.file);
  }

  room(roomId) {
    return this.data.rooms.find((r) => r.id === roomId) || null;
  }

  messages(roomId) {
    if (!this.data.messages[roomId]) this.data.messages[roomId] = [];
    return this.data.messages[roomId];
  }
}
