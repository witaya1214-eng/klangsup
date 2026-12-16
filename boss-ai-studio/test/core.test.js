import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseMentions, detectProductionCommand, complianceCheck } from '../server/text.js';
import { Store } from '../server/store.js';
import { Budget, BudgetError } from '../server/budget.js';
import { Orchestrator } from '../server/orchestrator.js';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boss-test-'));
  const store = new Store(dir);
  store.data.settings.mockDelayMs = 0;
  const budget = new Budget(store);
  const events = [];
  const orch = new Orchestrator({ store, budget, emit: (t, p) => events.push([t, p]) });
  return { dir, store, budget, orch, events };
}
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));

test('parseMentions: aliases, Thai names, team tag, order, dedupe', () => {
  assert.deepEqual(parseMentions('@Claude ช่วยเขียน @แสนรู้ด้วย @claude').agents, ['claude', 'chatgpt']);
  assert.equal(parseMentions('@ทีม ประชุม').all, true);
  assert.deepEqual(parseMentions('@veo ทำฉาก @Codex').agents, ['flow', 'codex']);
  assert.deepEqual(parseMentions('ไม่มีการเรียก').agents, []);
});

test('detectProductionCommand: the example command', () => {
  assert.deepEqual(detectProductionCommand('วันนี้ผลิตคลิปโฆษณา Yumiko จำนวน 4 คลิป'), { kind: 'video', count: 4, brand: 'yumiko' });
  assert.deepEqual(detectProductionCommand('ทำภาพโฆษณา เลอริช ๒ ภาพ'), { kind: 'image', count: 2, brand: 'leriche' });
  assert.equal(detectProductionCommand('สวัสดีครับ'), null);
  assert.equal(detectProductionCommand('ผลิตคลิป 99 คลิป').count, 12); // capped
  assert.equal(detectProductionCommand('ทำคลิปสั้น', 'leriche').brand, 'leriche');
});

test('complianceCheck flags health claims but not neutral words', () => {
  assert.ok(complianceCheck('น้ำมันนี้รักษาโรคเบาหวานได้ หายขาด').length >= 2);
  assert.equal(complianceCheck('รักษาคุณภาพสินค้า กลิ่นหอม').length, 0);
});

test('pipeline runs in order, hands off context, awaits approval, outputs are compliant', async () => {
  const { orch, store } = setup();
  const r = await orch.handleBoss('yumiko', { text: 'วันนี้ผลิตคลิปโฆษณา Yumiko จำนวน 4 คลิป' });
  assert.equal(r.job.status, 'draft'); // detected command needs confirmation
  await orch.startJob(r.job.id);
  const job = orch.job(r.job.id);
  assert.equal(job.status, 'awaiting_approval');
  assert.deepEqual(job.steps.map((s) => s.agent), ['chatgpt', 'grok', 'claude', 'gemini', 'flow', 'codex']);
  assert.ok(job.steps.every((s) => s.status === 'done'));
  assert.equal(job.steps[2].summary.items.length, 4);
  assert.equal(job.steps[3].files.length, 4); // 4 placeholder images
  assert.deepEqual(job.compliance, []);
  const agentMsgs = store.messages('yumiko').filter((m) => m.jobId === job.id && m.mock);
  assert.equal(agentMsgs.length, 6);
  assert.match(agentMsgs[0].text, /ส่งต่อให้ @Grok/);
  orch.approve(job.id);
  assert.equal(job.status, 'approved');
  assert.ok(store.data.files.filter((f) => f.jobId === job.id).every((f) => f.approved));
});

test('steps for agents not in the room are skipped', async () => {
  const { orch, store } = setup();
  store.room('creative').members = ['claude', 'gemini'];
  const r = await orch.handleBoss('creative', { text: 'ผลิตคลิป 2 คลิป', mode: 'pipeline' });
  await r.job._promise;
  const job = orch.job(r.job.id);
  assert.equal(job.status, 'awaiting_approval');
  assert.deepEqual(job.steps.filter((s) => s.status === 'done').map((s) => s.agent), ['claude', 'gemini']);
});

test('revision limit stops endless loops', async () => {
  const { orch } = setup();
  const r = await orch.handleBoss('general', { text: 'x', mode: 'pipeline' });
  await r.job._promise;
  for (let i = 0; i < 2; i++) {
    const j = orch.reject(r.job.id, { feedback: 'แก้อีก' });
    await j._promise;
    assert.equal(j.status, 'awaiting_approval');
  }
  const j = orch.reject(r.job.id, { feedback: 'แก้อีก' });
  assert.equal(j.status, 'rejected');
  assert.equal(j.revisions, 2);
});

test('budget gate blocks the job when the limit is reached and resumes after raising it', async () => {
  const { orch, store, budget } = setup();
  store.data.settings.simulateCost = true;
  store.data.settings.simulatedCostPerCall = 1;
  store.data.settings.budget.global = { daily: 100, monthly: 100 };
  store.data.settings.budget.providers.openai = { daily: 100, monthly: 100 };
  store.data.settings.budget.providers.xai = { daily: 0, monthly: 0 }; // Grok not approved
  const r = await orch.handleBoss('yumiko', { text: 'ผลิตคลิป 1 คลิป', mode: 'pipeline' });
  await r.job._promise;
  const job = orch.job(r.job.id);
  assert.equal(job.status, 'blocked_budget');
  assert.equal(job.steps[0].status, 'done');
  assert.equal(job.steps[1].status, 'pending');
  assert.equal(budget.spent('xai').daily, 0); // never called
  assert.equal(budget.spent('openai').daily, 1);
  for (const p of ['xai', 'anthropic', 'google']) store.data.settings.budget.providers[p] = { daily: 100, monthly: 100 };
  await orch.startJob(job.id);
  assert.equal(job.status, 'awaiting_approval');
  assert.throws(() => { store.data.settings.budget.global.daily = 0; budget.check('openai', 1); }, BudgetError);
});

test('no mention → no AI call (cost saving); agents never trigger each other', async () => {
  const { orch, store } = setup();
  await orch.handleBoss('general', { text: 'สวัสดีครับ' });
  assert.equal(store.data.ledger.length, 0);
  await orch.handleBoss('general', { text: '@Claude สวัสดี' });
  await wait();
  assert.equal(store.data.ledger.length, 1);
  assert.equal(store.messages('general').filter((m) => m.sender === 'claude').length, 1);
});

test('meeting: one round for every room member', async () => {
  const { orch, store } = setup();
  await orch.handleBoss('fbads', { text: 'แผนโฆษณาเดือนหน้า', mode: 'meeting' });
  await wait(50);
  const senders = store.messages('fbads').filter((m) => m.mock).map((m) => m.sender);
  assert.deepEqual(senders, ['chatgpt', 'grok', 'claude']);
});

test('emergency stop cancels work and blocks calls; duplicate guard', async () => {
  const { orch, store } = setup();
  orch.setEmergencyStop(true);
  await orch.handleBoss('general', { text: '@Claude ทำงาน' });
  await wait();
  assert.equal(store.data.ledger.length, 0);
  orch.setEmergencyStop(false);
  await orch.handleBoss('general', { text: 'ซ้ำ' });
  await assert.rejects(orch.handleBoss('general', { text: 'ซ้ำ' }), /ซ้ำ/);
});

test('store persists and restores data', async () => {
  const { dir, orch, store } = setup();
  await orch.handleBoss('general', { text: 'บันทึกไว้' });
  store.flush();
  const again = new Store(dir);
  assert.ok(again.messages('general').some((m) => m.text === 'บันทึกไว้'));
});
