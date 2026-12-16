// ทะเบียน Provider Adapter
// Phase 1: ทุก Agent ใช้ mock เท่านั้น
// Phase 2 (ยังไม่สร้าง): เพิ่ม adapter จริง เช่น
//   - claude-code-cli  (`claude -p` บน Mac ที่ล็อกอินด้วยบัญชีของ BOSS เอง)
//   - codex-cli        (`codex exec` ที่ล็อกอินด้วยบัญชี ChatGPT)
//   - gemini-cli       (`gemini -p` ที่ล็อกอินด้วยบัญชี Google)
//   - api adapters     (OpenAI / Anthropic / Gemini / xAI API — มีค่าใช้จ่าย ต้องได้รับอนุมัติและตั้งงบก่อน)
// ทุก adapter ต้องมี: id, label, generate(req) -> { text, summary, artifacts?, costUsd? }
import { mockProvider } from './mock.js';

const REGISTRY = { mock: mockProvider };

export function providerFor(mode) {
  const p = REGISTRY[mode];
  if (!p) throw new Error(`ยังไม่รองรับโหมด "${mode}" ใน Phase 1 — ใช้ได้เฉพาะ Mock Mode`);
  return p;
}

export const SUPPORTED_MODES = Object.keys(REGISTRY);
