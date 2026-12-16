// ตรวจสอบเครื่องแบบอ่านอย่างเดียว — ใช้: npm run check-env
import { checkEnvironment } from '../server/envcheck.js';
import { CONNECTIONS, CATEGORIES } from '../server/connections.js';
import { AGENTS } from '../server/agents.js';

const r = await checkEnvironment();
console.log(`\nBOSS AI Studio — ตรวจสอบเครื่อง (อ่านอย่างเดียว)\n${r.os} · ${r.cpu} · RAM ${r.memoryGB} GB\n`);
for (const t of r.tools) console.log(`${t.found ? '✓' : '✗'} ${t.label.padEnd(24)} ${t.found ? (t.version || '') : 'ไม่พบ'}`);
for (const a of r.apps) console.log(`${a.found ? '✓' : '✗'} ${(a.label + ' (แอป)').padEnd(24)} ${a.found ? 'พบ' : 'ไม่พบ'}`);
console.log('\nMCP Servers:');
if (!r.mcp.length) console.log('  ไม่พบไฟล์ตั้งค่า MCP');
for (const m of r.mcp) console.log(`  ${m.label}: ${m.servers.join(', ') || '(ไม่มี)'}`);
console.log('\nช่องทางเชื่อมต่อ AI (ยังไม่ได้ทดสอบจริง):');
for (const a of AGENTS) {
  console.log(`  ${a.name} (${a.vendor})`);
  for (const c of CONNECTIONS[a.id]) console.log(`    [${c.category}] ${CATEGORIES[c.category]} — ${c.channel}`);
}
console.log('\n' + r.notes.map((n) => '• ' + n).join('\n') + '\n');
