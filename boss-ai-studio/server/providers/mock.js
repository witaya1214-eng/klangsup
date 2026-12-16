// Mock Provider — สร้างคำตอบจำลองในเครื่อง ไม่มีการเรียก AI จริง ไม่มีค่าใช้จ่ายจริง
import { getAgent, BRANDS } from '../agents.js';

const ANGLES = [
  'Hook ปัญหา → ทางออกในครัวประจำวัน',
  'สาธิตวิธีใช้จริงใน 15 วินาที',
  'เบื้องหลังความพรีเมียมของสินค้า',
  'เสียงจากลูกค้า (ใช้เฉพาะรีวิวที่มีหลักฐานและได้รับอนุญาต)',
  'โปรโมชันจำกัดเวลา + CTA ชัดเจน',
  'Lifestyle เช้าวันใหม่กับสินค้า',
  'เปรียบเทียบวิธีใช้ 3 แบบ',
  'คำถามที่ลูกค้าถามบ่อย',
];

const TRENDS = [
  'คลิปสั้นแนว "1 วันของฉัน" (Day-in-my-life) ยังได้รับความนิยม',
  'ปกคลิปตัวหนังสือใหญ่ อ่านจบใน 1 วินาที',
  'เสียงพากย์เป็นกันเอง แทนเสียงโฆษณาแข็ง ๆ',
  'มุมกล้องมือถือ (UGC) ดูเป็นธรรมชาติกว่าภาพสตูดิโอ',
];

function brandOf(brief) {
  return BRANDS[brief?.brand] || { name: brief?.brandName || 'แบรนด์', product: 'สินค้า', usp: ['จุดเด่น 1', 'จุดเด่น 2', 'จุดเด่น 3'], audience: 'กลุ่มเป้าหมาย', price: '[ใส่ราคาจริง]' };
}

const unit = (b) => (b.kind === 'image' ? 'ภาพ' : 'คลิป');

// ---------- ขั้นตอนในสายการผลิต ----------
const STEP_WRITERS = {
  strategy(brief) {
    const b = brandOf(brief);
    const angles = Array.from({ length: brief.count }, (_, i) => ANGLES[i % ANGLES.length]);
    const text = [
      `**กลยุทธ์ ${b.name} — ${b.product}** (${brief.count} ${unit(brief)})`,
      `กลุ่มเป้าหมาย: ${b.audience}`,
      `จุดขายหลัก: ${b.usp.join(' · ')}`,
      'แนวทางแต่ละชิ้น:',
      ...angles.map((a, i) => `- ${unit(brief)} ${i + 1}: ${a}`),
      'ข้อกำหนด: หลีกเลี่ยงคำกล่าวอ้างด้านสุขภาพที่ไม่มีหลักฐาน และไม่สัญญาผลลัพธ์',
    ].join('\n');
    return { text, summary: { angles, usp: b.usp, audience: b.audience } };
  },
  trends(brief, ctx) {
    const angles = ctx.strategy?.angles || [];
    const text = [
      '**สรุปเทรนด์ที่เกี่ยวข้อง (ข้อมูลจำลอง — ยังไม่ได้ค้นจริง)**',
      ...TRENDS.map((t) => `- ${t}`),
      `ข้อเสนอเพิ่มจากกลยุทธ์ของแสนรู้: ปรับ "${angles[0] || 'ชิ้นแรก'}" ให้เปิดด้วยคำถามใน 2 วินาทีแรก`,
    ].join('\n');
    return { text, summary: { trends: TRENDS, tweak: 'เปิดด้วยคำถามใน 2 วินาทีแรก' } };
  },
  script(brief, ctx) {
    const b = brandOf(brief);
    const angles = ctx.strategy?.angles || Array.from({ length: brief.count }, (_, i) => ANGLES[i % ANGLES.length]);
    const items = angles.map((angle, i) => ({
      no: i + 1,
      angle,
      scenes: brief.kind === 'image'
        ? [{ t: 'ภาพนิ่ง', shot: `${b.product} บนโต๊ะไม้ แสงธรรมชาติ`, text: b.usp[i % b.usp.length] }]
        : [
          { t: '0–3 วิ', shot: 'Hook: คำถามตัวหนังสือใหญ่ + มือหยิบสินค้า', text: `ลองแบบนี้หรือยัง? ${b.name}` },
          { t: '3–12 วิ', shot: `สาธิตการใช้ ${b.product}`, text: b.usp[i % b.usp.length] },
          { t: '12–22 วิ', shot: 'Lifestyle ในบ้าน มุมมือถือ', text: b.usp[(i + 1) % b.usp.length] },
          { t: '22–30 วิ', shot: 'แพ็กช็อต + ราคา + CTA', text: `สั่งเลยวันนี้ ${b.price}` },
        ],
      prompt: `vertical 9:16, ${b.product} product shot, warm natural light, Thai home kitchen, clean premium look`,
    }));
    const lines = [`**สคริปต์ + Storyboard (${items.length} ${unit(brief)})**`];
    if (ctx.revisionNote) lines.push(`ปรับตามคำติชมของ BOSS: "${ctx.revisionNote}"`);
    if (ctx.trends?.tweak) lines.push(`นำข้อเสนอของ Grok มาใช้: ${ctx.trends.tweak}`);
    for (const it of items) {
      lines.push(`\n${unit(brief)} ${it.no} — ${it.angle}`);
      for (const s of it.scenes) lines.push(`- [${s.t}] ${s.shot} | ข้อความ: "${s.text}"`);
    }
    const md = lines.join('\n') + '\n\n## Prompts\n' + items.map((it) => `- ${unit(brief)} ${it.no}: ${it.prompt}`).join('\n');
    return {
      text: lines.slice(0, 2).concat(`(ดูฉบับเต็มในไฟล์ script.md — ${items.length} ${unit(brief)})`).join('\n'),
      summary: { items },
      artifacts: [{ name: 'script.md', type: 'text/markdown', content: md }],
    };
  },
  images(brief, ctx) {
    const items = itemsOf(brief, ctx);
    const b = brandOf(brief);
    const artifacts = items.map((it) => ({
      name: `image-${it.no}.svg`,
      type: 'image/svg+xml',
      content: placeholderSvg(`${b.name} · ${unit(brief)} ${it.no}`, it.angle, '#4c8df6'),
    }));
    return {
      text: `สร้างภาพประกอบจำลอง ${artifacts.length} ภาพ (9:16, 1080×1920) จาก Prompt ของ Claude\n⚠️ เป็นภาพตัวอย่าง (placeholder) ยังไม่ได้สร้างด้วย AI จริง`,
      summary: { images: artifacts.map((a) => a.name) },
      artifacts,
    };
  },
  scenes(brief, ctx) {
    const items = itemsOf(brief, ctx);
    const plan = items.map((it) => ({
      clip: it.no,
      aspect: '9:16',
      resolution: '1080x1920',
      startImage: `image-${it.no}.svg`,
      shots: it.scenes.map((s) => ({ time: s.t, prompt: `${s.shot}, smooth camera motion` })),
    }));
    return {
      text: `เตรียมรายการฉากวิดีโอ ${plan.length} คลิป จากภาพของ Gemini (scenes.json)\n⚠️ ยังไม่ได้สร้างวิดีโอจริง — Google Flow ยังไม่มีช่องทาง API ที่เชื่อมได้โดยตรง`,
      summary: { plan },
      artifacts: [{ name: 'scenes.json', type: 'application/json', content: JSON.stringify(plan, null, 2) }],
    };
  },
  edit(brief, ctx) {
    const b = brandOf(brief);
    const items = itemsOf(brief, ctx);
    const plan = {
      output: { container: 'mp4', codec: 'h264', resolution: '1080x1920', aspect: '9:16', fps: 30 },
      clips: items.map((it) => ({
        file: `${b.name.toLowerCase().replace(/\s+/g, '-')}-${String(it.no).padStart(2, '0')}.mp4`,
        subtitles: it.scenes.map((s) => ({ time: s.t, text: s.text })),
        priceOverlay: b.price,
        audio: 'เสียงพากย์ + ดนตรีประกอบที่มีสิทธิ์ใช้งาน',
      })),
      archive: `library/${b.name}/${new Date().toISOString().slice(0, 10)}/`,
    };
    return {
      text: `จัดทำแผนตัดต่อ ${plan.clips.length} ${unit(brief)}: ซับไตเติล, ราคา, เสียง และโฟลเดอร์จัดเก็บ (edit-plan.json)\n⚠️ ยังไม่ได้เรนเดอร์ MP4 จริง (ระบบผลิตวิดีโอเป็นเป้าหมาย Phase ถัดไป)`,
      summary: { plan },
      artifacts: [{ name: 'edit-plan.json', type: 'application/json', content: JSON.stringify(plan, null, 2) }],
    };
  },
};

// ถ้าขั้นตอนเขียนสคริปต์ถูกข้าม (ไม่มี Claude ในห้อง) ให้ใช้โครงเริ่มต้น
function itemsOf(brief, ctx) {
  return ctx.script?.items || STEP_WRITERS.script(brief, ctx).summary.items;
}

// ---------- แชตปกติ / ประชุม ----------
const CHAT_VIEWS = {
  chatgpt: 'ในมุมการตลาด ผมจะเริ่มจากกำหนดกลุ่มเป้าหมาย จุดขาย และตัวชี้วัด (CTR, CPA) ก่อนครับ',
  claude: 'ในมุมครีเอทีฟ ผมจะแปลงโจทย์เป็นสคริปต์สั้น Storyboard และ Prompt ที่พร้อมส่งต่อครับ',
  gemini: 'ฝั่งภาพ ผมเตรียมภาพสินค้าและภาพประกอบตามโทนแบรนด์ได้ รวมถึงวิเคราะห์ภาพ/วิดีโอที่แนบมาครับ',
  grok: 'ผมจะสำรวจเทรนด์และคู่แข่งล่าสุด แล้วเสนอไอเดียที่ยังไม่มีใครทำครับ',
  flow: 'ฝั่งวิดีโอ ผมจะทำฉากเคลื่อนไหวแนวตั้ง 9:16 จาก Storyboard และภาพที่ได้รับครับ',
  codex: 'ผมดูแลการตัดต่อ ใส่เสียง ซับไตเติล จัดเก็บไฟล์ และทำให้ขั้นตอนเป็นอัตโนมัติครับ',
};

function chatReply(agentId, input) {
  const a = getAgent(agentId);
  const quote = String(input.text || '').replace(/\s+/g, ' ').slice(0, 80);
  const att = input.attachments?.length
    ? `\nได้รับไฟล์แนบ ${input.attachments.length} ไฟล์ (Mock Mode ยังไม่ได้ส่งไฟล์ให้ AI จริงวิเคราะห์)`
    : '';
  return {
    text: `รับทราบครับ BOSS — "${quote}"\n${CHAT_VIEWS[agentId]}${att}\nถ้าต้องการให้เริ่มผลิตงาน ให้กด "สั่งงาน Pipeline" ได้เลยครับ`,
    summary: { role: a.role },
  };
}

function meetingReply(agentId, input) {
  return {
    text: `ความเห็นจาก${getAgent(agentId).role}: ${CHAT_VIEWS[agentId]}\nหัวข้อ: "${String(input.text || '').slice(0, 60)}"`,
    summary: {},
  };
}

export const mockProvider = {
  id: 'mock',
  label: 'Mock Mode (จำลอง)',
  async generate({ agentId, task, step, brief, context, input }) {
    if (task === 'step') {
      const w = STEP_WRITERS[step];
      if (!w) throw new Error(`ไม่รู้จักขั้นตอน ${step}`);
      return w(brief, context || {});
    }
    if (task === 'meeting') return meetingReply(agentId, input || {});
    return chatReply(agentId, input || {});
  },
};

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

export function placeholderSvg(title, subtitle, color) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="#0b0f17"/></linearGradient></defs>
<rect width="1080" height="1920" fill="#0b0f17"/><rect width="1080" height="1920" fill="url(#g)"/>
<rect x="60" y="60" width="300" height="90" rx="45" fill="#ef4444"/><text x="210" y="120" font-size="44" font-family="sans-serif" fill="#fff" text-anchor="middle" font-weight="700">MOCK</text>
<text x="540" y="900" font-size="72" font-family="sans-serif" fill="#fff" text-anchor="middle" font-weight="700">${esc(title)}</text>
<text x="540" y="1000" font-size="40" font-family="sans-serif" fill="#cbd5e1" text-anchor="middle">${esc(subtitle).slice(0, 60)}</text>
<text x="540" y="1820" font-size="34" font-family="sans-serif" fill="#94a3b8" text-anchor="middle">9:16 · 1080×1920 · ภาพจำลอง ยังไม่ใช่ผลงานจริง</text>
</svg>`;
}
