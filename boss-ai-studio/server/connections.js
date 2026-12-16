// แคตตาล็อกช่องทางเชื่อมต่ออย่างเป็นทางการของแต่ละค่าย (ข้อมูล ณ ธ.ค. 2026 — ควรตรวจสอบหน้าราคา/เงื่อนไขล่าสุดก่อนใช้งานจริง)
// category: 1 = เชื่อมต่อได้ทันที, 2 = ต้องตั้งค่าเพิ่มเติม, 3 = ต้องใช้ API และมีค่าใช้จ่าย, 4 = ยังไม่สามารถเชื่อมต่อได้โดยตรง
// tested: false ทุกช่องทาง — ยังไม่มีการทดสอบเชื่อมต่อจริงใน Phase 1

export const CATEGORIES = {
  1: 'เชื่อมต่อได้ทันที',
  2: 'ต้องตั้งค่าเพิ่มเติม',
  3: 'ต้องใช้ API และมีค่าใช้จ่าย',
  4: 'ยังไม่สามารถเชื่อมต่อได้โดยตรง',
};

export const CONNECTIONS = {
  chatgpt: [
    { channel: 'แอป ChatGPT (บัญชีรายเดือน)', category: 4, note: 'ไม่มี API อย่างเป็นทางการสำหรับควบคุมแอปแชต และจะไม่ใช้วิธีดึง Session Token' },
    { channel: 'OpenAI API', category: 3, note: 'คิดค่าใช้จ่ายแยกจาก ChatGPT Plus/Pro ต้องมี API Key และได้รับอนุมัติงบก่อน' },
    { channel: 'Codex CLI (ล็อกอินด้วยบัญชี ChatGPT)', category: 2, note: 'ใช้สิทธิ์จากแผน ChatGPT ได้ แต่ออกแบบมาเพื่องานโค้ด จึงไม่เหมาะเป็นช่องทางหลักของงานการตลาด' },
  ],
  claude: [
    { channel: 'Claude Code CLI (`claude -p`, ล็อกอินด้วยบัญชี Pro/Max)', category: 2, note: 'ต้องติดตั้งและล็อกอินบน Mac แล้วทดสอบ ใช้ภายใต้เงื่อนไขการใช้งานของบัญชี ควรตรวจสอบนโยบายล่าสุดของ Anthropic' },
    { channel: 'Anthropic API (Claude API)', category: 3, note: 'คิดค่าใช้จ่ายตามจำนวน token แยกจากบัญชีรายเดือน' },
  ],
  gemini: [
    { channel: 'Gemini CLI (ล็อกอินด้วยบัญชี Google)', category: 2, note: 'ต้องติดตั้งและล็อกอิน มีโควตาตามบัญชี (ยังไม่ได้ตรวจยืนยันโควตาล่าสุด)' },
    { channel: 'Gemini API (Google AI Studio)', category: 3, note: 'มี free tier แบบจำกัดสำหรับบางโมเดล ส่วนการสร้างภาพและการใช้งานจริงส่วนใหญ่มีค่าใช้จ่าย' },
  ],
  grok: [
    { channel: 'แอป Grok / X (บัญชีรายเดือน)', category: 4, note: 'สิทธิ์ในแอปไม่ครอบคลุมการเรียกผ่านโปรแกรม' },
    { channel: 'xAI API', category: 3, note: 'จ่ายตามจำนวน token แยกจากแพ็กเกจรายเดือน' },
  ],
  flow: [
    { channel: 'Google Flow (เว็บแอป)', category: 4, note: 'ไม่พบ API สาธารณะสำหรับ Flow — ใช้ได้ผ่านหน้าเว็บด้วยเครดิตของบัญชีเท่านั้น' },
    { channel: 'Veo ผ่าน Gemini API / Vertex AI', category: 3, note: 'คิดเงินต่อวินาทีของวิดีโอ ต้องเปิด billing ใน Google Cloud' },
  ],
  codex: [
    { channel: 'Codex CLI (ล็อกอินด้วยบัญชี ChatGPT)', category: 2, note: 'ต้องติดตั้ง (`npm i -g @openai/codex` หรือ Homebrew) และล็อกอิน ใช้สิทธิ์ตามแผน ChatGPT' },
    { channel: 'OpenAI API', category: 3, note: 'กรณีใช้ API Key จะคิดค่าใช้จ่ายแยก' },
  ],
};

export const LOCAL_TOOLS_NOTE = 'เครื่องมือในเครื่อง (FFmpeg, Remotion, Python ฯลฯ) จัดอยู่ในประเภท 1 เมื่อตรวจพบในเครื่องแล้วเท่านั้น — กด "ตรวจสอบเครื่อง" เพื่อดูผลจริง';
