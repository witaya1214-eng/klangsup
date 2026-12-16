// ตรวจสอบเครื่องแบบอ่านอย่างเดียว: ค้นหาโปรแกรมใน PATH และอ่านเลขเวอร์ชัน
// ไม่ติดตั้ง ไม่แก้ไข และไม่อ่านค่า API Key / Token ใด ๆ (นับเฉพาะชื่อ MCP Server)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

const EXTRA_PATHS = ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local/bin'), path.join(os.homedir(), '.npm-global/bin')];

function which(cmd) {
  const dirs = [...new Set([...(process.env.PATH || '').split(path.delimiter), ...EXTRA_PATHS])];
  for (const d of dirs) {
    if (!d) continue;
    const p = path.join(d, cmd);
    try {
      fs.accessSync(p, fs.constants.X_OK);
      if (fs.statSync(p).isFile()) return p;
    } catch { /* ไม่พบ */ }
  }
  return null;
}

function run(file, args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, env: { ...process.env, NO_COLOR: '1' } }, (err, stdout, stderr) => {
      const out = `${stdout || ''}${stderr || ''}`.trim().split('\n')[0] || '';
      resolve(err && !out ? null : out.slice(0, 160));
    });
  });
}

const TOOLS = [
  { key: 'node', label: 'Node.js', cmd: 'node', args: ['--version'] },
  { key: 'npm', label: 'npm', cmd: 'npm', args: ['--version'] },
  { key: 'python', label: 'Python 3', cmd: 'python3', args: ['--version'] },
  { key: 'git', label: 'Git', cmd: 'git', args: ['--version'] },
  { key: 'ffmpeg', label: 'FFmpeg', cmd: 'ffmpeg', args: ['-version'] },
  { key: 'ffprobe', label: 'FFprobe', cmd: 'ffprobe', args: ['-version'] },
  { key: 'brew', label: 'Homebrew', cmd: 'brew', args: ['--version'] },
  { key: 'remotion', label: 'Remotion CLI (global)', cmd: 'remotion', args: ['--version'] },
  { key: 'claude', label: 'Claude Code', cmd: 'claude', args: ['--version'] },
  { key: 'codex', label: 'Codex CLI', cmd: 'codex', args: ['--version'] },
  { key: 'gemini', label: 'Gemini CLI', cmd: 'gemini', args: ['--version'] },
  { key: 'playwright', label: 'Playwright CLI', cmd: 'playwright', args: ['--version'] },
  { key: 'gcloud', label: 'Google Cloud CLI', cmd: 'gcloud', args: ['--version'] },
];

const APPS = [
  { key: 'chrome', label: 'Google Chrome', p: '/Applications/Google Chrome.app' },
  { key: 'claude-desktop', label: 'Claude Desktop', p: '/Applications/Claude.app' },
  { key: 'chatgpt-desktop', label: 'ChatGPT Desktop', p: '/Applications/ChatGPT.app' },
  { key: 'capcut', label: 'CapCut', p: '/Applications/CapCut.app' },
];

// ไฟล์ตั้งค่า MCP ที่รู้จัก — อ่านเฉพาะ "ชื่อ" ของเซิร์ฟเวอร์
const MCP_FILES = [
  { label: 'Claude Code (~/.claude.json)', p: '.claude.json', key: 'mcpServers' },
  { label: 'Claude Desktop', p: 'Library/Application Support/Claude/claude_desktop_config.json', key: 'mcpServers' },
  { label: 'Gemini CLI (~/.gemini/settings.json)', p: '.gemini/settings.json', key: 'mcpServers' },
  { label: 'Cursor (~/.cursor/mcp.json)', p: '.cursor/mcp.json', key: 'mcpServers' },
];

function mcpServers() {
  const res = [];
  for (const f of MCP_FILES) {
    const full = path.join(os.homedir(), f.p);
    if (!fs.existsSync(full)) continue;
    try {
      const j = JSON.parse(fs.readFileSync(full, 'utf8'));
      const names = Object.keys(j[f.key] || {});
      // Claude Code เก็บ MCP ต่อโปรเจกต์ไว้ใน projects.*.mcpServers ด้วย
      if (j.projects) for (const pr of Object.values(j.projects)) names.push(...Object.keys(pr?.mcpServers || {}));
      res.push({ label: f.label, servers: [...new Set(names)] });
    } catch {
      res.push({ label: f.label, servers: [], error: 'อ่านไฟล์ไม่ได้' });
    }
  }
  const codexToml = path.join(os.homedir(), '.codex/config.toml');
  if (fs.existsSync(codexToml)) {
    try {
      const names = [...fs.readFileSync(codexToml, 'utf8').matchAll(/^\[mcp_servers\.([^\]]+)\]/gm)].map((m) => m[1]);
      res.push({ label: 'Codex CLI (~/.codex/config.toml)', servers: names });
    } catch { /* ข้าม */ }
  }
  return res;
}

export async function checkEnvironment() {
  const tools = await Promise.all(TOOLS.map(async (t) => {
    const p = which(t.cmd);
    const version = p ? await run(p, t.args) : null;
    return { key: t.key, label: t.label, found: !!p, path: p, version };
  }));
  const apps = process.platform === 'darwin'
    ? APPS.map((a) => ({ key: a.key, label: a.label, found: fs.existsSync(a.p) }))
    : [];
  let osInfo = `${os.type()} ${os.release()} (${os.arch()})`;
  if (process.platform === 'darwin') {
    const v = await run('/usr/bin/sw_vers', ['-productVersion']);
    if (v) osInfo = `macOS ${v} (${os.arch()})`;
  }
  return {
    checkedAt: new Date().toISOString(),
    host: os.hostname(),
    platform: process.platform,
    os: osInfo,
    cpu: os.cpus()[0]?.model || '',
    memoryGB: Math.round(os.totalmem() / 1024 ** 3),
    nodeRuntime: process.version,
    tools,
    apps,
    mcp: mcpServers(),
    notes: [
      'ผลนี้มาจากเครื่องที่รันเซิร์ฟเวอร์ BOSS AI Studio เท่านั้น',
      'การพบโปรแกรมไม่ได้แปลว่าล็อกอินหรือเชื่อมต่อกับบัญชีแล้ว — ยังไม่ได้ทดสอบเชื่อมต่อจริง',
      'Remotion ปกติติดตั้งต่อโปรเจกต์ (npx remotion) จึงอาจไม่พบแบบ global',
    ],
  };
}
