// การแยก @Mention, การตรวจจับคำสั่งผลิตงาน และการตรวจข้อความโฆษณา
import { AGENTS, BRANDS } from './agents.js';

const TEAM_TAGS = ['ทีม', 'ทุกคน', 'all', 'everyone', 'team'];

/** คืนค่า { agents: [id...ตามลำดับที่ถูกเรียก], all: boolean } */
export function parseMentions(text, agents = AGENTS) {
  const out = [];
  let all = false;
  const re = /@([^\s@,.!?;:()\[\]{}"'“”]+)/gu;
  for (const m of String(text || '').matchAll(re)) {
    const tag = m[1].toLowerCase();
    if (TEAM_TAGS.some((t) => tag.startsWith(t))) {
      all = true;
      continue;
    }
    let best = null;
    let bestLen = 0;
    for (const a of agents) {
      for (const al of a.aliases) {
        const l = al.toLowerCase();
        if (tag.startsWith(l) && l.length > bestLen) {
          best = a.id;
          bestLen = l.length;
        }
      }
    }
    if (best && !out.includes(best)) out.push(best);
  }
  return { agents: out, all };
}

const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙';
const THAI_NUMBER_WORDS = {
  หนึ่ง: 1, สอง: 2, สาม: 3, สี่: 4, ห้า: 5, หก: 6, เจ็ด: 7, แปด: 8, เก้า: 9, สิบ: 10,
};

function normalizeDigits(s) {
  return s.replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)));
}

export function detectBrand(text) {
  const t = String(text || '').toLowerCase();
  if (/yumiko|ยูมิโกะ|ยูมิโก/.test(t)) return 'yumiko';
  if (/le\s*riche|เลอ\s*ริช|เลอริช/.test(t)) return 'leriche';
  return null;
}

/**
 * ตรวจว่าข้อความเป็นคำสั่งผลิตงานหรือไม่ เช่น "วันนี้ผลิตคลิปโฆษณา Yumiko จำนวน 4 คลิป"
 * คืนค่า { kind: 'video'|'image', count, brand } หรือ null
 */
export function detectProductionCommand(text, fallbackBrand = null) {
  const raw = normalizeDigits(String(text || ''));
  if (!/(ผลิต|ทำ|สร้าง|ขอ|เตรียม)/.test(raw)) return null;
  const kindMatch = raw.match(/(คลิป|วิดีโอ|วีดีโอ|video|ภาพ|รูป|แบนเนอร์)/i);
  if (!kindMatch) return null;
  const kind = /ภาพ|รูป|แบนเนอร์/.test(kindMatch[1]) ? 'image' : 'video';

  let count = null;
  const num = raw.match(/(\d+)\s*(คลิป|วิดีโอ|วีดีโอ|ภาพ|รูป|ชิ้น|ตัว|แบบ|video)/i)
    || raw.match(/จำนวน\s*(\d+)/);
  if (num) count = parseInt(num[1], 10);
  if (count === null) {
    for (const [w, n] of Object.entries(THAI_NUMBER_WORDS)) {
      if (new RegExp(`${w}\\s*(คลิป|ภาพ|รูป|ชิ้น)`).test(raw)) { count = n; break; }
    }
  }
  if (count === null) count = 1;
  count = Math.max(1, Math.min(count, 12)); // จำกัดจำนวนต่อคำสั่ง เพื่อควบคุมค่าใช้จ่าย

  const brand = detectBrand(raw) || fallbackBrand;
  return { kind, count, brand: brand && BRANDS[brand] ? brand : null };
}

// ---------- ตรวจข้อความโฆษณา (สุขภาพ/การรับประกันผล) ----------
const RULES = [
  { re: /รักษา\s*(โรค|อาการ|เบาหวาน|ความดัน|มะเร็ง|ไขมัน)/g, why: 'กล่าวอ้างการรักษาโรค' },
  { re: /หายขาด|หายป่วย|หายจาก(โรค|อาการ)/g, why: 'กล่าวอ้างว่าทำให้หายจากโรค' },
  { re: /ป้องกัน\s*(โรค|มะเร็ง|เบาหวาน)/g, why: 'กล่าวอ้างการป้องกันโรค' },
  { re: /ลด\s*(น้ำตาลในเลือด|ความดัน|ไขมันในเลือด|คอเลสเตอรอล)/g, why: 'กล่าวอ้างผลทางการแพทย์' },
  { re: /ต้าน\s*(มะเร็ง|เซลล์มะเร็ง)/g, why: 'กล่าวอ้างผลทางการแพทย์' },
  { re: /รับประกัน\s*(ผล|ว่า|หาย)/g, why: 'รับประกันผลลัพธ์' },
  { re: /เห็นผล\s*(ทันที|100|แน่นอน|ใน\s*\d+\s*วัน)/g, why: 'รับประกันผลลัพธ์' },
  { re: /ได้ผล\s*(100|แน่นอน)/g, why: 'รับประกันผลลัพธ์' },
  { re: /ไม่มีผลข้างเคียง|ปลอดภัย\s*100/g, why: 'กล่าวอ้างความปลอดภัยแบบเด็ดขาด' },
  { re: /\b(cures?|heals?|treats?)\b/gi, why: 'กล่าวอ้างการรักษา (อังกฤษ)' },
  { re: /\bguarantee(d)?\b/gi, why: 'รับประกันผลลัพธ์ (อังกฤษ)' },
];

/** คืนรายการคำเสี่ยงที่พบ [{ phrase, why }] */
export function complianceCheck(text) {
  const found = [];
  const s = String(text || '');
  for (const r of RULES) {
    for (const m of s.matchAll(r.re)) {
      if (!found.some((f) => f.phrase === m[0])) found.push({ phrase: m[0], why: r.why });
    }
  }
  return found;
}
