#!/usr/bin/env node
// Kestrel Code in the terminal: a coding agent that reads, searches and edits the files in the current folder and
// runs commands (it asks first). It talks to the same Kestrel Code server as the app (Launch), with its own key.
//
//   kestrel                 start a session in this folder
//   kestrel -p "question"   answer once and exit (no file changes or commands unless --yes)
//   kestrel --yes           don't ask before edits and commands
//   kestrel login | logout | --version | --help
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const readline = require('node:readline');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const VERSION = process.env.KESTREL_VERSION || (() => { try { return require('../package.json').version; } catch { return 'dev'; } })();
const CFG_DIR = path.join(os.homedir(), '.kestrel');
const CFG_FILE = path.join(CFG_DIR, 'config.json');
const POINTER = 'https://github.com/KSTRLAI/KSTRL/releases/download/kestrel-server/server.json';
const MODELS = [['colossus-2.1', 'Colossus 2.1', 'Fast, everyday coding'], ['colossus-2.2', 'Colossus 2.2', 'Stronger coding and reasoning'], ['colossus-3', 'Colossus 3', 'Deep reasoning · uses 4× usage'], ['colossus-4', 'Colossus 4', 'The flagship · uses 6× usage']];

// ---------- colours ----------
const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const rgb = (r, g, b) => (s) => (tty ? `\x1b[38;2;${r};${g};${b}m${s}\x1b[39m` : String(s));
const blue = rgb(74, 128, 255), deep = rgb(29, 80, 212), shade = rgb(22, 46, 110), soft = rgb(160, 186, 255);
const dim = (s) => (tty ? `\x1b[2m${s}\x1b[22m` : String(s));
const bold = (s) => (tty ? `\x1b[1m${s}\x1b[22m` : String(s));
const red = rgb(255, 110, 110), green = rgb(110, 220, 150), amber = rgb(240, 180, 90), gray = rgb(140, 140, 140);
const out = (s = '') => process.stdout.write(s);
const line = (s = '') => out(s + '\n');

// ---------- the title: KESTREL / CODE in blocky blue letters with a shadow ----------
const FONT = {
  K: ['#..#', '#.#.', '##..', '#.#.', '#..#'], E: ['####', '#...', '###.', '#...', '####'], S: ['.###', '#...', '.##.', '...#', '###.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..'], R: ['###.', '#..#', '###.', '#.#.', '#..#'], L: ['#...', '#...', '#...', '#...', '####'],
  C: ['.###', '#...', '#...', '#...', '.###'], O: ['.##.', '#..#', '#..#', '#..#', '.##.'], D: ['###.', '#..#', '#..#', '#..#', '###.'],
};
function bigWord(word) {
  const rows = [0, 1, 2, 3, 4].map((r) => word.split('').map((ch) => FONT[ch][r] + '.').join(''));
  const H = rows.length + 1, W = rows[0].length + 1;
  const on = (r, c) => r >= 0 && c >= 0 && r < rows.length && c < rows[0].length && rows[r][c] === '#';
  const lines = [];
  for (let r = 0; r < H; r++) {
    let s = '';
    for (let c = 0; c < W; c++) s += on(r, c) ? blue('██') : on(r - 1, c - 1) ? shade('██') : '  ';
    lines.push(s);
  }
  return lines;
}

// ---------- the mascot: Kestrel, a pixel kestrel on a branch ----------
// Two pixel rows per text line (upper half block: foreground = top pixel, background = bottom pixel), so pixels stay square.
const MASCOT = [
  '................NNNNNNNNNN....',
  '...............NDDDDDDDDDDN...',
  '...............NDDDDDDDDDDN...',
  '...............NDDBBBBBBBBNN..',
  '...............NBBBLPWKPPPYKN.',
  '...............NBBBLPKKPPPYKKN',
  '.............NNNBBBPPKPPPPNDKN',
  '............NBBBBBBPPKPPPPNNN.',
  '.........NNNNBBBBBBPKPPPPPN...',
  '......NNNDDDDDDDDDDBPPPPPPN...',
  '.....NBBBLDDLDDLDDLDPPPPPPN...',
  '.NNNNNBBBDDDDDDDDDDDPPLPPPN...',
  'NBDBBDBBBDLDDLDDLDDLPPPPLPN...',
  'NLDBBDBDDDDDDDDDDDDPPLPPPPN...',
  'NLDBBDBDDDDDLDDLDDLPPPPLPPN...',
  'NBDBBDBDDDBBBBBBBBPPLPPPPPN...',
  '.NNNNNNNNNNNNNBBBBPPPPLPNN....',
  '..............NNBBBPPPNN......',
  '................YNNNYN........',
  '................Y...Y.........',
  '................Y...Y.........',
  '...............OOO.OOO........',
  '....tTTTTTTTTTTTTTTTTTTTTTTT..',
  '.......ttttttttttttttttttt....',
];
const MPAL = {'N': [8, 30, 92], 'D': [14, 62, 172], 'B': [24, 96, 216], 'L': [88, 142, 242], 'P': [190, 212, 252], 'W': [255, 255, 255], 'K': [6, 18, 54], 'Y': [242, 184, 56], 'O': [214, 140, 30], 'T': [88, 64, 48], 't': [120, 90, 66]};
function sprite(px) {
  const lines = [];
  for (let r = 0; r < px.length; r += 2) {
    let s = '';
    for (let c = 0; c < px[0].length; c++) {
      const t = MPAL[px[r][c]], b = MPAL[(px[r + 1] || '')[c]];
      if (!tty) { s += t || b ? '#' : ' '; continue; }
      if (!t && !b) s += ' ';
      else if (t && b) s += `\x1b[38;2;${t.join(';')}m\x1b[48;2;${b.join(';')}m▀\x1b[0m`;
      else if (t) s += `\x1b[38;2;${t.join(';')}m▀\x1b[0m`;
      else s += `\x1b[38;2;${b.join(';')}m▄\x1b[0m`;
    }
    lines.push(s);
  }
  return lines;
}

function welcome(cfg) {
  const cols = process.stdout.columns || 80;
  line();
  const box = '✱ Welcome to ' + 'Kestrel Code';
  line('  ' + deep('╭' + '─'.repeat(box.length + 4) + '╮'));
  line('  ' + deep('│') + '  ' + blue('✱') + ' Welcome to ' + bold('Kestrel Code') + '  ' + deep('│'));
  line('  ' + deep('╰' + '─'.repeat(box.length + 4) + '╯'));
  line();
  if (cols >= 76) {
    for (const l of bigWord('KESTREL')) line('  ' + l);
    line();
    for (const l of bigWord('CODE')) line('  ' + l);
  } else line('  ' + bold(blue('KESTREL CODE')));
  line();
  const m = sprite(MASCOT);
  const info = [
    dim(`v${VERSION}`) + '  ' + gray(cfg.account?.email || (cfg.key ? 'API key' : 'no account')) + (cfg.account?.plan ? gray(` · ${cfg.account.plan === 'max' ? 'Kestrel MAX' : 'Free'}`) : ''),
    gray(shortPath(process.cwd())),
    gray(`${(MODELS.find((x) => x[0] === cfg.model) || MODELS[1])[1]} · /help for commands`),
  ];
  const top = Math.max(0, Math.floor((m.length - info.length) / 2));
  for (let i = 0; i < m.length; i++) line('  ' + m[i] + '    ' + (info[i - top] || ''));
  line();
}
const shortPath = (p) => (p.startsWith(os.homedir()) ? '~' + p.slice(os.homedir().length) : p);

// ---------- config ----------
function loadCfg() { try { return JSON.parse(fs.readFileSync(CFG_FILE, 'utf8')); } catch { return {}; } }
function saveCfg(c) { fs.mkdirSync(CFG_DIR, { recursive: true }); fs.writeFileSync(CFG_FILE, JSON.stringify(c, null, 2), { mode: 0o600 }); }
const base = (u) => { let s = String(u || '').trim().replace(/\/+$/, ''); if (!/\/v1$/.test(s)) s += '/v1'; return s; };

// Finds a Launch, like the app: this PC, then the local network (Launch announces itself), then the shared server.
let seenPublic = null; // a Launch's internet address, from its /health
async function health(url, ms = 2500) {
  try {
    const r = await fetch(url.replace(/\/v1$/, '') + '/health', { signal: AbortSignal.timeout(ms) });
    const j = r.ok ? await r.json() : null;
    if (j && j.ok && typeof j.public === 'string' && /^https:\/\//.test(j.public)) seenPublic = base(j.public);
    return !!(j && j.ok);
  } catch { return false; }
}
function lanLaunch(ms = 1500) {
  return new Promise((resolve) => {
    const dgram = require('node:dgram');
    const found = [];
    let sock;
    try { sock = dgram.createSocket({ type: 'udp4', reuseAddr: true }); } catch { return resolve([]); }
    const done = () => { try { sock.close(); } catch {} resolve(found); };
    sock.on('message', (buf, r) => { try { const j = JSON.parse(buf); if (j.kestrel === 'launch' && Number.isInteger(j.port)) found.push(`http://${r.address}:${j.port}/v1`); } catch {} });
    sock.on('error', done);
    sock.bind(() => {
      try { sock.setBroadcast(true); } catch {}
      for (const to of ['127.0.0.1', '255.255.255.255']) sock.send('kestrel?', 41235, to, () => {});
      setTimeout(done, ms);
    });
  });
}
async function serverUrl(cfg) {
  if (process.env.KESTREL_URL) return base(process.env.KESTREL_URL);
  if (cfg.url) return base(cfg.url);
  if (await health('http://127.0.0.1:8000/v1', 1500)) return 'http://127.0.0.1:8000/v1'; // a Launch on this computer
  for (const u of await lanLaunch()) if (await health(u)) return u;                       // on the network
  for (const u of cfg.launches || []) if (await health(u, 6000)) return u;                 // Launches met before, from anywhere
  try { // the shared Kestrel Code server
    const r = await fetch(POINTER, { signal: AbortSignal.timeout(8000) });
    if (r.ok) { const j = await r.json(); if (/^https:\/\//.test(j.url || '') && await health(base(j.url), 6000)) return base(j.url); }
  } catch {}
  return null;
}
// Keeps looking until a server answers (Ctrl+C to quit).
async function findServer(cfg) {
  const keep = (u) => { // remember the Launch's internet address so it's found again away from home
    if (seenPublic && !(cfg.launches || []).includes(seenPublic)) { cfg.launches = [seenPublic, ...(cfg.launches || [])].slice(0, 5); saveCfg(cfg); }
    return u;
  };
  let u = await serverUrl(cfg);
  if (u) return keep(u);
  const spin = spinner('Couldn’t locate server. Still looking — open Launch on this PC or your network, or run kestrel with KESTREL_URL=<its internet address>');
  while (!u) { await new Promise((r) => setTimeout(r, 5000)); u = await serverUrl(cfg); }
  spin.stop();
  line(green('✓ ') + gray(`Found a server.`));
  return keep(u);
}
// Who this is to the server: the account's key if logged in, otherwise this install (no key needed).
function authHeaders(cfg) {
  if (cfg.key) return { authorization: `Bearer ${cfg.key}` };
  if (!cfg.installId) { cfg.installId = crypto.randomUUID(); saveCfg(cfg); }
  return { 'X-Kestrel-Install': cfg.installId };
}

// ---------- input helpers ----------
let rl = null;
let IN = process.stdin;
// Kestrel Code's own runtime on Windows is a windowed app: its stdin may not be the console. Read the console directly then.
function consoleInput() {
  if (process.stdin.isTTY || process.platform !== 'win32') return process.stdin;
  try {
    const tty = require('node:tty');
    const fd = fs.openSync('CONIN$', 'r+');
    if (tty.isatty(fd)) return new tty.ReadStream(fd);
  } catch {}
  return process.stdin;
}
const ask = (q) => new Promise((res) => {
  try { rl.question(q, res); }
  catch { line(gray('\n  Input closed — bye.')); process.exit(0); }
});
// The line prompt (readline) and the key-by-key readers below can't share the keyboard: a paused prompt also pauses the
// input, so keys never arrive. Menus and password entry close the prompt, read keys themselves, then open a new prompt.
let onSigint = null;
function makeRl() {
  rl = readline.createInterface({ input: IN, output: process.stdout, terminal: !!IN.isTTY });
  if (onSigint) rl.on('SIGINT', onSigint);
}
function rawKeys(handler) {
  return new Promise((resolve) => {
    if (rl) { rl.removeAllListeners('SIGINT'); rl.close(); }
    if (IN.isTTY) IN.setRawMode(true);
    IN.resume();
    const on = (d) => handler(d.toString('utf8'), (v) => {
      IN.off('data', on);
      if (IN.isTTY) IN.setRawMode(false);
      makeRl();
      resolve(v);
    });
    IN.on('data', on);
  });
}

function askHidden(q) {
  if (!IN.isTTY) return ask(q); // piped input: nothing to hide
  out(q);
  let buf = '';
  return rawKeys((chunk, done) => {
    for (const ch of chunk) {
      if (ch === '\r' || ch === '\n') { out('\n'); return done(buf); }
      if (ch === '\u0003') { out('\n'); process.exit(130); }
      if (ch === '\u007f' || ch === '\b') { buf = buf.slice(0, -1); continue; }
      if (ch >= ' ') buf += ch;
    }
  });
}

function choose(title, items, fallback = 0) { // arrow-key menu; returns index
  if (!IN.isTTY) return Promise.resolve(fallback);
  let sel = 0;
  const draw = (first) => {
    if (!first) out(`\x1b[${items.length}A`);
    items.forEach(([t, d], i) => out(`\x1b[2K ${i === sel ? blue('❯') : ' '} ${dim(i + 1 + '.')} ${i === sel ? soft(t) : t}${d ? gray(' · ' + d) : ''}\n`));
  };
  line(title); line(); draw(true);
  out(dim('   ↑/↓ to move · Enter to pick · Esc to cancel\n'));
  return rawKeys((k, done) => {
    const finish = (v) => { out('\x1b[1A\x1b[2K'); line(); done(v); };
    if (k === '\u001b[A' || k === '\u001bOA' || k === 'k') sel = (sel + items.length - 1) % items.length;
    else if (k === '\u001b[B' || k === '\u001bOB' || k === 'j') sel = (sel + 1) % items.length;
    else if (/^[1-9]$/.test(k) && +k <= items.length) { sel = +k - 1; out('\x1b[1A'); draw(false); out('\n'); return finish(sel); }
    else if (k === '\r' || k === '\n') return finish(sel);
    else if (k === '\u0003') { out('\n'); process.exit(130); }
    else if (k === '\u001b') return finish(-1); // Esc: cancel
    else return;
    out('\x1b[1A'); draw(false); out('\n');
  });
}

// ---------- the follow-up box ----------
// ┌──────────────────────────────┐
// │ → Add a follow-up             │
// └──────────────────────────────┘
//   Colossus 2.2 · 4% context
//   / for commands · @ for files · ! shell
// A small line editor (not readline, which would wipe the lines under the cursor as you type).
const history = [];
function inputBox(status, hint = 'Add a follow-up') {
  if (!IN.isTTY) return ask('> ');
  const cols = process.stdout.columns || 80;
  const w = Math.max(30, Math.min(cols - 1, 110));
  const room = w - 6; // "│ → " + text + " │"
  let text = '', pos = 0, hi = history.length, ph = hint, warned = false;
  out('\n' + gray('┌' + '─'.repeat(w - 2) + '┐') + '\n\n' + gray('└' + '─'.repeat(w - 2) + '┘') + '\n');
  for (const s of status) out('  ' + s + '\n');
  const below = 1 + status.length; // lines between the input row and where the cursor rests
  out(`\x1b[${below + 1}A`);
  const draw = () => {
    const start = Math.max(0, pos - room + 1);
    const shown = text.slice(start, start + room);
    const body = text ? shown : dim(ph.slice(0, room));
    const pad = ' '.repeat(Math.max(0, room - (text ? shown.length : Math.min(ph.length, room))));
    out(`\r\x1b[2K${gray('│')} ${blue('→')} ${body}${pad} ${gray('│')}\r\x1b[${4 + (pos - start)}C`);
  };
  draw();
  return rawKeys((chunk, done) => {
    const finish = (v) => { out(`\r\x1b[${below + 1}B`); done(v); };
    for (let i = 0; i < chunk.length; i++) {
      const rest = chunk.slice(i);
      const seq = /^\x1b(\[[0-9;]*[A-Za-z~]|O[A-Za-z])/.exec(rest);
      if (seq) {
        const k = seq[1]; i += seq[0].length - 1;
        if (k === '[D' || k === 'OD') pos = Math.max(0, pos - 1);
        else if (k === '[C' || k === 'OC') pos = Math.min(text.length, pos + 1);
        else if (k === '[H' || k === '[1~' || k === 'OH') pos = 0;
        else if (k === '[F' || k === '[4~' || k === 'OF') pos = text.length;
        else if (k === '[3~') text = text.slice(0, pos) + text.slice(pos + 1);
        else if ((k === '[A' || k === 'OA') && hi > 0) { text = history[--hi]; pos = text.length; }
        else if ((k === '[B' || k === 'OB') && hi < history.length) { hi++; text = history[hi] || ''; pos = text.length; }
        continue;
      }
      const ch = chunk[i];
      if (ch === '\r' || (ch === '\n' && chunk.length === 1)) { if (text.trim()) history.push(text); return finish(text); }
      if (ch === '\u0003') {
        if (text) { text = ''; pos = 0; continue; }
        if (Date.now() - lastInt < 2000) { out(`\r\x1b[${below + 1}B\n`); line(gray('  Bye.')); process.exit(0); }
        lastInt = Date.now(); warned = true; continue;
      }
      if (ch === '\u007f' || ch === '\b') { if (pos > 0) { text = text.slice(0, pos - 1) + text.slice(pos); pos--; } continue; }
      if (ch === '\u0015') { text = ''; pos = 0; continue; }                    // Ctrl+U
      if (ch === '\u0017') { const b = text.slice(0, pos).replace(/\S+\s*$/, ''); text = b + text.slice(pos); pos = b.length; continue; } // Ctrl+W
      if (ch === '\u0001') { pos = 0; continue; }                               // Ctrl+A
      if (ch === '\u0005') { pos = text.length; continue; }                     // Ctrl+E
      if (ch === '\u001b') continue;
      const c = ch === '\n' || ch === '\t' ? ' ' : ch;                         // pasted newlines become spaces
      if (c < ' ') continue;
      text = text.slice(0, pos) + c + text.slice(pos); pos++;
    }
    ph = warned ? 'Press Ctrl+C again to exit' : hint;
    warned = false;
    draw();
  });
}

// ---------- login ----------
async function login(cfg) {
  const url = await serverUrl(cfg);
  line(`Kestrel Code can be used with your ${bold('Kestrel Code account')} or with a key for this computer.`); line();
  const pick = await choose('Select login method:', [
    ['Kestrel Code account', 'email and password, same as the app'],
    ['Create an account', 'Free plan included'],
    ['No account', 'just use it — no key needed'],
    ['API key', 'from Launch, or your own server'],
  ], 2); // not a terminal (scripts): take a free key
  if (pick < 0) { line(gray('  Cancelled.')); line(); return !!cfg.key; }
  try {
    if (pick === 3) {
      const key = (await askHidden('API key: ')).trim();
      const u = (await ask(`Server address ${dim('(Enter for ' + (url || 'none found') + ')')}: `)).trim();
      if (!key) throw new Error('No key entered.');
      Object.assign(cfg, { key, url: u || cfg.url || '', account: null });
    } else {
      if (!url) throw new Error('The Kestrel Code server isn’t reachable. Check your internet, or set KESTREL_URL to your Launch address.');
      if (!cfg.installId) cfg.installId = crypto.randomUUID();
      let j;
      if (pick === 2) {
        delete cfg.key; delete cfg.account; saveCfg(cfg);
        line(green('✓ ') + 'Using Kestrel without an account (Free plan).'); line();
        return true;
      } else {
        const name = pick === 1 ? (await ask('Name: ')).trim() : '';
        const email = (await ask('Email: ')).trim();
        const password = await askHidden('Password: ');
        j = await post(url, pick === 1 ? '/kstrl/auth/signup' : '/kstrl/auth/login', { name, email, password, install_id: cfg.installId });
      }
      if (!j?.key) throw new Error('The server didn’t send a key.');
      Object.assign(cfg, { key: j.key, account: { email: j.email || '', name: j.name || '', plan: j.plan === 'max' ? 'max' : 'free' } });
    }
    saveCfg(cfg);
    line(green('✓ ') + (cfg.account?.email ? `Logged in as ${cfg.account.email}` : 'Key saved') + gray(` (${CFG_FILE})`));
    line();
    return true;
  } catch (e) { line(red('✗ ' + e.message)); line(); return false; }
}
async function post(url, p, body) {
  const r = await fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || j.error || `Server error ${r.status}`);
  return j;
}

// ---------- tools ----------
const IGNORE = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.venv', 'venv', '__pycache__', '.cache', 'target', '.idea', '.vscode']);
const ROOT = process.cwd();
function inside(p) {
  const full = path.resolve(ROOT, String(p || '.'));
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) throw new Error(`${p} is outside this folder.`);
  return full;
}
function walk(dir, limit = 2000, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (acc.length >= limit) break;
    if (IGNORE.has(e.name) || (e.name.startsWith('.') && e.name !== '.github')) continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, limit, acc); else acc.push(path.relative(ROOT, f).split(path.sep).join('/'));
  }
  return acc;
}
const TOOLS = [
  { name: 'list_files', description: 'List files under a folder (recursive, skips node_modules/.git).', parameters: { type: 'object', properties: { path: { type: 'string' } } } },
  { name: 'read_file', description: 'Read a text file, optionally a line range.', parameters: { type: 'object', properties: { path: { type: 'string' }, start_line: { type: 'number' }, end_line: { type: 'number' } }, required: ['path'] } },
  { name: 'search', description: 'Search file contents for text (case-insensitive). Returns path:line: text.', parameters: { type: 'object', properties: { query: { type: 'string' }, path: { type: 'string' } }, required: ['query'] } },
  { name: 'write_file', description: 'Create or overwrite a file with the full content.', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } },
  { name: 'edit_file', description: 'Replace one exact snippet in a file. old_text must appear exactly once.', parameters: { type: 'object', properties: { path: { type: 'string' }, old_text: { type: 'string' }, new_text: { type: 'string' } }, required: ['path', 'old_text', 'new_text'] } },
  { name: 'run_command', description: `Run a shell command in the project folder (${process.platform === 'win32' ? 'PowerShell' : 'sh'}). Returns exit code and output.`, parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } },
];
const ACTIONS = new Set(['write_file', 'edit_file', 'run_command']);

let allowAll = process.argv.includes('--yes') || process.argv.includes('-y');
async function approve(desc) {
  if (allowAll) return true;
  if (!IN.isTTY) return false;
  const a = (await ask(`  ${amber('?')} ${desc}  ${dim('[y]es / [n]o / [a]lways')} `)).trim().toLowerCase();
  if (a === 'a' || a === 'always') { allowAll = true; return true; }
  return a === 'y' || a === 'yes' || a === '';
}

async function runTool(name, a, signal) {
  switch (name) {
    case 'list_files': { const f = walk(inside(a.path || '.')); return { text: f.join('\n') || '(empty)', note: `${f.length} files` }; }
    case 'read_file': {
      const t = fs.readFileSync(inside(a.path), 'utf8');
      const lines = t.split('\n');
      const s = Math.max(1, a.start_line || 1), e = Math.min(lines.length, a.end_line || lines.length);
      const body = lines.slice(s - 1, e).map((l, i) => `${s + i}\t${l}`).join('\n');
      return { text: body.length > 60000 ? body.slice(0, 60000) + '\n…(cut — read a smaller range)' : body, note: `${e - s + 1} lines` };
    }
    case 'search': {
      const q = String(a.query || '').toLowerCase(); const hits = [];
      for (const f of walk(inside(a.path || '.'), 5000)) {
        let t; try { t = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { continue; }
        if (t.length > 2e6 || t.includes('\u0000')) continue;
        t.split('\n').forEach((l, i) => { if (hits.length < 120 && l.toLowerCase().includes(q)) hits.push(`${f}:${i + 1}: ${l.trim().slice(0, 200)}`); });
        if (hits.length >= 120) break;
      }
      return { text: hits.join('\n') || 'No matches.', note: `${hits.length} matches` };
    }
    case 'write_file': {
      const full = inside(a.path); const exists = fs.existsSync(full);
      if (!(await approve(`${exists ? 'Overwrite' : 'Create'} ${bold(a.path)} ${dim(`(${String(a.content).split('\n').length} lines)`)}?`))) return { text: 'The user declined.', note: 'declined' };
      fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, String(a.content));
      return { text: `Wrote ${a.path}.`, note: exists ? 'updated' : 'created' };
    }
    case 'edit_file': {
      const full = inside(a.path); const t = fs.readFileSync(full, 'utf8');
      const n = t.split(String(a.old_text)).length - 1;
      if (n !== 1) return { text: n ? `old_text appears ${n} times; include more context.` : 'old_text not found; read the file again.', note: 'no match', error: true };
      const add = String(a.new_text).split('\n').length, del = String(a.old_text).split('\n').length;
      if (!(await approve(`Edit ${bold(a.path)} ${green('+' + add)} ${red('-' + del)}?`))) return { text: 'The user declined.', note: 'declined' };
      fs.writeFileSync(full, t.replace(String(a.old_text), String(a.new_text)));
      return { text: `Edited ${a.path}.`, note: `+${add} -${del}` };
    }
    case 'run_command': {
      if (!(await approve(`Run ${bold(a.command)}?`))) return { text: 'The user declined.', note: 'declined' };
      return await new Promise((res) => {
        const win = process.platform === 'win32';
        const p = spawn(win ? 'powershell.exe' : '/bin/sh', win ? ['-NoProfile', '-Command', a.command] : ['-c', a.command], { cwd: ROOT, env: process.env });
        let o = '';
        const take = (d) => { o += d; out(gray(String(d).replace(/\n(?=.)/g, '\n    '))); };
        out('    '); p.stdout.on('data', take); p.stderr.on('data', take);
        const stop = () => { try { p.kill(); } catch {} };
        signal?.addEventListener('abort', stop);
        const t = setTimeout(stop, 10 * 60 * 1000);
        p.on('close', (code) => { clearTimeout(t); if (!o.endsWith('\n')) out('\n'); res({ text: `Exit code: ${code}\n${o.length > 30000 ? '…' + o.slice(-30000) : o}`, note: `exit ${code}` }); });
        p.on('error', (e) => res({ text: e.message, note: 'failed', error: true }));
      });
    }
    default: return { text: `Unknown tool ${name}`, error: true };
  }
}
const toolLabel = (n, a) => ({ list_files: ['List', a.path || '.'], read_file: ['Read', a.path], search: ['Search', `"${a.query}"`], write_file: ['Write', a.path], edit_file: ['Edit', a.path], run_command: ['Run', a.command] }[n] || [n, '']);

// ---------- the model ----------
function systemPrompt(readOnly) {
  return [
    `You are Kestrel, the AI coding agent of Kestrel Code, working in a terminal. The user's project is the current folder: ${ROOT} (${os.type()} ${os.release()}). Tool paths are relative to it.`,
    readOnly ? 'Answer the question. You can read and search the project but this run cannot change files or run commands.'
      : 'Use the tools to look at the code before changing it, make focused edits with edit_file, and verify your work (run the build or tests) when practical. The user approves edits and commands.',
    'Write for a terminal: short paragraphs, plain Markdown, code in fenced blocks. Finish with a brief summary of what you did.',
  ].join('\n\n');
}

async function turn(cfg, url, messages, readOnly, signal) {
  const res = await fetch(url + '/chat/completions', {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', ...authHeaders(cfg), 'X-KSTRL-Mode': readOnly ? 'ask' : 'build', 'X-KSTRL-Model': cfg.model || 'colossus-2.2' },
    body: JSON.stringify({ model: cfg.model || 'colossus-2.2', stream: true, stream_options: { include_usage: true }, messages, tools: (readOnly ? TOOLS.filter((t) => !ACTIONS.has(t.name)) : TOOLS).map((t) => ({ type: 'function', function: t })) }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    let m = t; try { const j = JSON.parse(t); m = j.error?.message || j.error || t; } catch {}
    const e = new Error(res.status === 401 ? 'The server didn’t accept this computer. Run /login.' : res.status === 429 ? String(m || 'You ran out of usage for today.') : `Server error ${res.status}: ${String(m).slice(0, 300)}`);
    e.status = res.status; throw e;
  }
  let text = '', started = false, pending = '';
  const st = { code: false };
  const calls = [];
  const dec = new TextDecoder(); let buf = '';
  const think = spinner('Thinking');
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!l.startsWith('data:')) continue;
      const d = l.slice(5).trim(); if (d === '[DONE]') continue;
      let j; try { j = JSON.parse(d); } catch { continue; }
      const delta = j.choices?.[0]?.delta || j.choices?.[0]?.message || {};
      if (delta.content) {
        if (!started) { think.stop(); started = true; out('\n'); }
        text += delta.content; pending += delta.content;
        let n;
        while ((n = pending.indexOf('\n')) >= 0) { line(mdLine(pending.slice(0, n), st)); pending = pending.slice(n + 1); }
      }
      for (const tc of delta.tool_calls || []) {
        const k = tc.index ?? calls.length;
        calls[k] = calls[k] || { id: tc.id || 'call_' + k, name: '', args: '' };
        if (tc.id) calls[k].id = tc.id;
        if (tc.function?.name) calls[k].name += tc.function.name;
        if (tc.function?.arguments) calls[k].args += tc.function.arguments;
      }
    }
  }
  think.stop();
  if (pending) line(mdLine(pending, st));
  if (started) out('\n');
  return { text, calls: calls.filter(Boolean) };
}

// One line of Markdown for the terminal: **bold**, `code`, headings, bullets, fenced code.
function mdLine(l, st) {
  if (/^\s*```/.test(l)) { st.code = !st.code; return gray(l.trim() === '```' ? '' : l.replace(/```/, '').trim()); }
  if (st.code) return soft(l);
  let s = l.replace(/^#{1,6}\s+(.*)$/, (_, t) => bold(t));
  s = s.replace(/\*\*([^*]+)\*\*/g, (_, t) => bold(t)).replace(/`([^`]+)`/g, (_, t) => soft(t));
  return s.replace(/^(\s*)[-*] /, '$1• ');
}

function spinner(label) {
  if (!tty) return { stop() {} };
  const frames = ['⬡', '⬢', '⬢', '⬡'];
  let i = 0, stopped = false;
  const t = setInterval(() => { out(`\r\x1b[2K${blue(frames[i++ % frames.length])} ${soft(label + '…')} ${dim('(Ctrl+C to stop)')}`); }, 120);
  return { stop() { if (stopped) return; stopped = true; clearInterval(t); out('\r\x1b[2K'); } };
}

// @path in a message attaches that file (inside this folder, text, up to 200 KB).
function withFiles(prompt) {
  const parts = [];
  for (const m of prompt.matchAll(/(^|\s)@([^\s]+)/g)) {
    try {
      const f = inside(m[2]);
      const st = fs.statSync(f);
      if (!st.isFile() || st.size > 200000) continue;
      const t = fs.readFileSync(f, 'utf8');
      if (t.includes('\u0000')) continue;
      parts.push(`<file path="${m[2]}">\n${t}\n</file>`);
      line(`⬢ ${bold('Attached')} ${gray(m[2])}`);
    } catch {}
  }
  return parts.length ? `${prompt}\n\n${parts.join('\n\n')}` : prompt;
}

async function ask_(cfg, url, messages, prompt, readOnly) {
  line();
  messages.push({ role: 'user', content: withFiles(prompt) });
  const ctrl = new AbortController();
  current = ctrl;
  try {
    for (let step = 0; step < 60; step++) {
      const { text, calls } = await turn(cfg, url, messages, readOnly, ctrl.signal);
      messages.push({ role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args || '{}' } })) } : {}) });
      if (!calls.length) break;
      for (const c of calls) {
        let a = {}; try { a = JSON.parse(c.args || '{}'); } catch {}
        const [verb, arg] = toolLabel(c.name, a);
        const t0 = Date.now();
        if (c.name === 'run_command') line(`${blue('⬡')} ${bold(verb)} ${gray(String(arg || '').slice(0, 90))}`);
        let r;
        try { r = await runTool(c.name, a, ctrl.signal); } catch (e) { r = { text: String(e.message || e), note: e.message, error: true }; }
        const secs = ((Date.now() - t0) / 1000).toFixed(1) + 's';
        line(`${r.error ? red('⬢') : '⬢'} ${bold(verb)} ${gray(String(arg || '').slice(0, 70))}  ${gray((r.error ? '' : (r.note || 'done') + ' · ') + secs)}${r.error ? '  ' + red(r.note || 'failed') : ''}`);
        messages.push({ role: 'tool', tool_call_id: c.id, content: r.text });
      }
      if (ctrl.signal.aborted) break;
    }
  } catch (e) {
    if (ctrl.signal.aborted) line(gray('\n  Stopped.'));
    else if (e.status === 401 && cfg.key) { delete cfg.key; delete cfg.account; saveCfg(cfg); line('\n' + amber('  That key was revoked, so it was removed. Send your message again — it works without one.')); }
    else line('\n' + red('✗ ' + (e.cause?.code ? `Couldn’t reach the server (${e.cause.code}).` : e.message)));
  } finally { current = null; }
  line();
}
let current = null;
let lastInt = 0;

// ---------- main ----------
async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--version') || argv.includes('-v')) return line(`Kestrel Code ${VERSION} (CLI)`);
  if (argv.includes('--help') || argv.includes('-h')) {
    return line(`\n  ${bold('kestrel')}                 start a session in this folder\n  ${bold('kestrel -p "…"')}          answer once and exit\n  ${bold('kestrel --yes')}           don't ask before edits and commands\n  ${bold('kestrel login')} / ${bold('logout')}   manage your key\n`);
  }
  IN = consoleInput();
  makeRl();
  const cfg = loadCfg();
  if (process.env.KESTREL_API_KEY) cfg.key = process.env.KESTREL_API_KEY;
  if (argv[0] === 'logout') { delete cfg.key; delete cfg.account; saveCfg(cfg); line('Logged out.'); return rl.close(); }
  const pIdx = argv.indexOf('-p');
  if (pIdx < 0) welcome(cfg);
  if (argv[0] === 'login') { if (!(await login(cfg))) return rl.close(); }
  const url = await findServer(cfg);
  const messages = [{ role: 'system', content: systemPrompt(pIdx >= 0 && !allowAll) }];

  if (pIdx >= 0) { await ask_(cfg, url, messages, argv.slice(pIdx + 1).join(' '), !allowAll); return rl.close(); }

  onSigint = () => {
    if (current) { current.abort(); return; }
    if (rl.line) { rl.write(null, { ctrl: true, name: 'u' }); return; }
    if (Date.now() - lastInt < 2000) { line(gray('\n  Bye.')); process.exit(0); }
    lastInt = Date.now(); out(gray('\n  Press Ctrl+C again to exit.\n')); rl.prompt();
  };
  rl.on('SIGINT', onSigint);
  while (true) {
    const pct = Math.min(99, Math.round((JSON.stringify(messages).length / 3.5 / 32000) * 100));
    const mname = (MODELS.find((x) => x[0] === cfg.model) || MODELS[1])[1];
    const q = (await inputBox([gray(`${mname}${allowAll ? ' · auto-approve' : ''}${pct > 1 ? ` · ${pct}% context` : ''}`), dim('/ for commands · @ for files · ! shell')])).trim();
    if (!q) continue;
    if (q === '/exit' || q === '/quit') break;
    if (q === '/help') { line(`\n  ${bold('/model')}   pick the Colossus model\n  ${bold('/clear')}   start over\n  ${bold('/login')}   log in again   ${bold('/logout')}\n  ${bold('/yes')}     stop asking before edits and commands\n  ${bold('/exit')}    quit (or Ctrl+C twice)\n  ${bold('@file')}    attach a file to your message\n  ${bold('!cmd')}     run a shell command\n`); continue; }
    if (q === '/clear') { messages.splice(1); console.clear(); welcome(cfg); continue; }
    if (q === '/yes') { allowAll = true; line(gray('  Edits and commands won’t ask any more this session.\n')); continue; }
    if (q === '/login') { await login(cfg); continue; }
    if (q === '/logout') { delete cfg.key; delete cfg.account; saveCfg(cfg); line('Logged out.'); break; }
    if (q === '/model') {
      const i = await choose('Model:', MODELS.map(([, n, d]) => [n, d]));
      if (i >= 0) { cfg.model = MODELS[i][0]; saveCfg(cfg); line(gray(`  Using ${MODELS[i][1]}.\n`)); }
      continue;
    }
    if (q.startsWith('/')) { line(gray('  Unknown command — /help lists them.\n')); continue; }
    if (q.startsWith('!')) { // run a shell command yourself
      const cmd = q.slice(1).trim();
      if (cmd) { const was = allowAll; allowAll = true; const r = await runTool('run_command', { command: cmd }); allowAll = was; line(gray(`  ${r.note}`)); }
      continue;
    }
    await ask_(cfg, url, messages, q, false);
  }
  rl.close();
}

if (require.main === module) main().catch((e) => { line(red('✗ ' + (e.code === 'ERR_USE_AFTER_CLOSE' ? 'The terminal closed the input.' : e.message || e))); if (process.env.KESTREL_DEBUG) line(gray(e.stack || '')); process.exit(1); });
module.exports = { bigWord, sprite, MASCOT, welcome };
