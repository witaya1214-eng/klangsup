// โปรไฟล์ทีม AI และ BOSS
// provider = หน่วยคิดค่าใช้จ่าย (ใช้แยกงบประมาณตามผู้ให้บริการ)

export const BOSS = {
  id: 'boss',
  name: 'BOSS',
  vendor: 'เจ้าของบริษัท',
  role: 'เจ้าของบริษัท',
  duties: 'สั่งงาน ตรวจสอบ และอนุมัติงานทั้งหมด',
  color: '#c9a84c',
  monogram: 'B',
  aliases: ['boss', 'บอส'],
};

export const AGENTS = [
  {
    id: 'chatgpt',
    name: 'แสนรู้',
    vendor: 'ChatGPT · OpenAI',
    role: 'ผู้อำนวยการการตลาด',
    duties: 'วิเคราะห์โฆษณา วางกลยุทธ์ และกำหนดทิศทางครีเอทีฟ',
    color: '#10a37f',
    monogram: 'แส',
    aliases: ['แสนรู้', 'chatgpt', 'gpt'],
    provider: 'openai',
  },
  {
    id: 'claude',
    name: 'Claude',
    vendor: 'Claude / Claude Code · Anthropic',
    role: 'ผู้กำกับครีเอทีฟ',
    duties: 'วางแผนผลิตวิดีโอ เขียนสคริปต์ Storyboard และ Prompt',
    color: '#d97757',
    monogram: 'Cl',
    aliases: ['claude', 'คลอด'],
    provider: 'anthropic',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    vendor: 'Gemini · Google',
    role: 'ฝ่ายภาพและวิเคราะห์สื่อ',
    duties: 'สร้างภาพสินค้า ภาพพรีเซนเตอร์ ภาพประกอบ และวิเคราะห์สื่อ',
    color: '#4c8df6',
    monogram: 'Ge',
    aliases: ['gemini', 'เจมิไน'],
    provider: 'google',
  },
  {
    id: 'grok',
    name: 'Grok',
    vendor: 'Grok · xAI',
    role: 'นักสำรวจเทรนด์',
    duties: 'สำรวจเทรนด์ ค้นคว้าข้อมูล และเสนอไอเดียใหม่',
    color: '#94a3b8',
    monogram: 'Gk',
    aliases: ['grok', 'กร็อก'],
    provider: 'xai',
  },
  {
    id: 'flow',
    name: 'Flow',
    vendor: 'Google Flow / Veo',
    role: 'ฝ่ายผลิตวิดีโอ AI',
    duties: 'ผลิตวิดีโอ AI และฉากเคลื่อนไหว',
    color: '#f59e0b',
    monogram: 'Fl',
    aliases: ['flow', 'veo', 'โฟลว์'],
    provider: 'google',
  },
  {
    id: 'codex',
    name: 'Codex',
    vendor: 'OpenAI Codex',
    role: 'วิศวกรระบบอัตโนมัติ',
    duties: 'พัฒนาโปรแกรม เชื่อมต่อเครื่องมือ ตัดต่อวิดีโอ และจัดการไฟล์',
    color: '#8b5cf6',
    monogram: 'Cx',
    aliases: ['codex', 'โคเด็กซ์'],
    provider: 'openai',
  },
];

export const PROVIDERS = {
  openai: { id: 'openai', name: 'OpenAI', agents: ['chatgpt', 'codex'] },
  anthropic: { id: 'anthropic', name: 'Anthropic', agents: ['claude'] },
  google: { id: 'google', name: 'Google', agents: ['gemini', 'flow'] },
  xai: { id: 'xai', name: 'xAI', agents: ['grok'] },
};

export const ALL_AGENT_IDS = AGENTS.map((a) => a.id);

export function getAgent(id) {
  if (id === 'boss') return BOSS;
  return AGENTS.find((a) => a.id === id) || null;
}

// ข้อมูลแบรนด์ (ตัวอย่าง — ควรแก้ไขเป็นข้อมูลจริงของสินค้าใน Phase ถัดไป)
export const BRANDS = {
  yumiko: {
    id: 'yumiko',
    name: 'YUMIKO',
    product: 'น้ำมันงาดำ',
    usp: ['กลิ่นหอมงาดำ', 'ใช้ง่ายในชีวิตประจำวัน', 'บรรจุภัณฑ์พรีเมียม'],
    audience: 'ผู้ใหญ่วัยทำงานและครอบครัวที่ใส่ใจการกิน',
    price: '[ใส่ราคาจริง]',
  },
  leriche: {
    id: 'leriche',
    name: 'LE RICHE',
    product: 'กาแฟกระเทียมดำ',
    usp: ['รสชาติกาแฟเข้ม', 'ส่วนผสมกระเทียมดำ', 'ชงง่ายพกสะดวก'],
    audience: 'คนทำงานที่ดื่มกาแฟทุกวันและชอบลองของใหม่',
    price: '[ใส่ราคาจริง]',
  },
};
