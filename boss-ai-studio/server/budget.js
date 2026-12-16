// ระบบควบคุมค่าใช้จ่าย: บันทึกรายการ, สรุปตามผู้ให้บริการ, และตรวจวงเงินก่อนทุกการเรียกใช้
import { PROVIDERS } from './agents.js';

export class BudgetError extends Error {
  constructor(message, info) {
    super(message);
    this.name = 'BudgetError';
    this.info = info;
  }
}

export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export const monthKey = (d = new Date()) => dayKey(d).slice(0, 7);

export class Budget {
  constructor(store) {
    this.store = store;
  }

  get settings() {
    return this.store.data.settings;
  }

  spent(provider, now = new Date()) {
    const day = dayKey(now);
    const month = monthKey(now);
    let d = 0;
    let m = 0;
    for (const e of this.store.data.ledger) {
      if (provider && e.provider !== provider) continue;
      if (e.month === month) m += e.cost;
      if (e.day === day) d += e.cost;
    }
    return { daily: round(d), monthly: round(m) };
  }

  /** ตรวจก่อนเรียกใช้: ถ้าเกินวงเงินจะโยน BudgetError และไม่เรียกผู้ให้บริการ */
  check(provider, estimatedCost) {
    if (this.settings.emergencyStop) {
      throw new BudgetError('ระบบอยู่ในสถานะหยุดฉุกเฉิน', { provider, reason: 'emergency' });
    }
    if (!(estimatedCost > 0)) return true;
    const lim = this.settings.budget.providers[provider] || { daily: 0, monthly: 0 };
    const glob = this.settings.budget.global;
    const s = this.spent(provider);
    const g = this.spent(null);
    const fail = (scope, period, limit, used) => {
      throw new BudgetError(
        `เกินงบ${period === 'daily' ? 'รายวัน' : 'รายเดือน'}ของ ${scope} (ใช้ไป $${used} / วงเงิน $${limit})`,
        { provider, scope, period, limit, used, estimatedCost },
      );
    };
    const name = PROVIDERS[provider]?.name || provider;
    if (s.daily + estimatedCost > lim.daily) fail(name, 'daily', lim.daily, s.daily);
    if (s.monthly + estimatedCost > lim.monthly) fail(name, 'monthly', lim.monthly, s.monthly);
    if (g.daily + estimatedCost > glob.daily) fail('งบรวม', 'daily', glob.daily, g.daily);
    if (g.monthly + estimatedCost > glob.monthly) fail('งบรวม', 'monthly', glob.monthly, g.monthly);
    return true;
  }

  record({ provider, agentId, cost, mode, simulated, jobId }) {
    const now = new Date();
    const entry = {
      ts: now.getTime(), day: dayKey(now), month: monthKey(now),
      provider, agentId, cost: round(cost || 0), mode, simulated: !!simulated, jobId: jobId || null,
    };
    this.store.data.ledger.push(entry);
    this.store.save();
    return entry;
  }

  summary() {
    const providers = {};
    for (const p of Object.keys(PROVIDERS)) {
      const calls = this.store.data.ledger.filter((e) => e.provider === p && e.day === dayKey()).length;
      providers[p] = { ...this.spent(p), calls, limit: this.settings.budget.providers[p] };
    }
    return { providers, global: { ...this.spent(null), limit: this.settings.budget.global } };
  }
}

function round(n) {
  return Math.round(n * 10000) / 10000;
}
