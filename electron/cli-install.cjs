// Installs the `kestrel` terminal command (cli/kestrel.cjs).
//
// Windows: Kestrel Code's own runtime is a windowed app and can't read keyboard input in a terminal, so the command runs
// on real Node.js — the one already installed if there is one (18 or newer), otherwise a private copy downloaded once
// from nodejs.org (checked against its published SHA-256) into %LOCALAPPDATA%\Kestrel\node.
//   %LOCALAPPDATA%\Kestrel\bin\kestrel.cmd, with that folder added to the user's PATH.
// macOS/Linux: runs on Kestrel Code's own runtime (ELECTRON_RUN_AS_NODE), which works in a terminal there.
//   ~/.local/bin/kestrel, with ~/.local/bin added to the shell profile if it isn't on PATH.
const { app, net } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const NODE_VERSION = '22.20.0';
const script = () => (app.isPackaged
  ? path.join(process.resourcesPath, 'app.asar.unpacked', 'cli', 'kestrel.cjs')
  : path.join(__dirname, '..', 'cli', 'kestrel.cjs'));
const kestrelDir = () => path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Kestrel');
const binDir = () => (process.platform === 'win32' ? path.join(kestrelDir(), 'bin') : path.join(os.homedir(), '.local', 'bin'));
const target = () => path.join(binDir(), process.platform === 'win32' ? 'kestrel.cmd' : 'kestrel');
const run = (cmd, args, opts = {}) => new Promise((resolve, reject) => execFile(cmd, args, { windowsHide: true, timeout: 120000, ...opts }, (e, so) => (e ? reject(e) : resolve(String(so)))));

function status() {
  const t = target();
  let body = '';
  try { body = fs.readFileSync(t, 'utf8'); } catch {}
  // A Windows command from 2.7.0 ran on Kestrel Code's runtime, which can't read input there: needs reinstalling.
  const broken = process.platform === 'win32' && /ELECTRON_RUN_AS_NODE/.test(body);
  return { installed: !!body && body.includes(script()) && !broken, path: t, stale: !!body && (!body.includes(script()) || broken) };
}

// Node.js 18+ already on this PC?
async function systemNode() {
  try {
    const where = (await run('where.exe', ['node'])).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const exe of where) {
      const v = (await run(exe, ['-v']).catch(() => '')).trim();
      if (+(/^v(\d+)/.exec(v) || [])[1] >= 18) return exe;
    }
  } catch {}
  return null;
}

async function download(url) {
  const r = await net.fetch(url);
  if (!r.ok) throw new Error(`Download failed (${r.status}) — ${url}`);
  return Buffer.from(await r.arrayBuffer());
}

// A private Node.js for the kestrel command, downloaded once.
async function privateNode(onStep) {
  const dir = path.join(kestrelDir(), 'node');
  const exe = path.join(dir, 'node.exe');
  if (fs.existsSync(exe)) return exe;
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const name = `node-v${NODE_VERSION}-win-${arch}`;
  const baseUrl = `https://nodejs.org/dist/v${NODE_VERSION}/`;
  onStep?.('Downloading Node.js for the kestrel command (about 30 MB)…');
  const [zip, sums] = await Promise.all([download(baseUrl + name + '.zip'), download(baseUrl + 'SHASUMS256.txt')]);
  const want = (String(sums).split('\n').find((l) => l.trim().endsWith(` ${name}.zip`)) || '').trim().split(/\s+/)[0];
  const got = crypto.createHash('sha256').update(zip).digest('hex');
  if (!want || want !== got) throw new Error('The Node.js download didn’t match its published checksum, so it wasn’t used. Try again.');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kestrel-node-'));
  const zipPath = path.join(tmp, name + '.zip');
  fs.writeFileSync(zipPath, zip);
  onStep?.('Unpacking Node.js…');
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${tmp.replace(/'/g, "''")}' -Force`]);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(tmp, name, 'node.exe'), exe);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  return exe;
}

async function install(onStep) {
  const dir = binDir();
  fs.mkdirSync(dir, { recursive: true });
  const ver = app.getVersion();
  if (process.platform === 'win32') {
    const node = (await systemNode()) || (await privateNode(onStep));
    fs.writeFileSync(target(), [
      '@echo off',
      'chcp 65001 >nul',
      'setlocal',
      `set KESTREL_VERSION=${ver}`,
      `"${node}" "${script()}" %*`,
      '',
    ].join('\r\n'));
    // Add the folder to the user's PATH (registry, not setx — setx cuts long PATHs).
    const ps = `$d='${dir.replace(/'/g, "''")}'; $p=[Environment]::GetEnvironmentVariable('Path','User'); if (-not $p) { $p='' }; if (($p -split ';') -notcontains $d) { [Environment]::SetEnvironmentVariable('Path', ($p.TrimEnd(';') + ';' + $d).TrimStart(';'), 'User') }`;
    await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
    return { ...status(), note: 'Open a new terminal and type kestrel.' };
  }
  const exe = process.execPath;
  fs.writeFileSync(target(), `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 KESTREL_VERSION='${ver}' exec "${exe}" "${script()}" "$@"\n`, { mode: 0o755 });
  fs.chmodSync(target(), 0o755);
  let note = 'Open a new terminal and type kestrel.';
  if (!String(process.env.PATH || '').split(':').includes(dir)) {
    const profile = path.join(os.homedir(), process.platform === 'darwin' ? '.zprofile' : '.profile');
    let cur = ''; try { cur = fs.readFileSync(profile, 'utf8'); } catch {}
    if (!cur.includes('.local/bin')) fs.appendFileSync(profile, '\n# Added by Kestrel Code for the kestrel command\nexport PATH="$HOME/.local/bin:$PATH"\n');
    note = `Open a new terminal and type kestrel. (Added ~/.local/bin to your PATH in ${path.basename(profile)}.)`;
  }
  return { ...status(), note };
}

// After an update: refresh an installed command (new app path, or the 2.7.0 Windows command that couldn't read input).
async function refresh() {
  try { if (status().stale) await install(); } catch {}
}

// Kestrel Terminal: open a terminal window in `dir` with kestrel already running (installs the command first if needed).
async function openTerminal(dir, onStep) {
  if (!status().installed) await install(onStep);
  const cwd = dir && fs.existsSync(dir) ? dir : os.homedir();
  const cmd = target();
  if (process.platform === 'win32') {
    // `start` opens the user's default terminal (Windows Terminal on Windows 11, the console host otherwise).
    const bad = /["&|<>^%\r\n]/;
    if (bad.test(cwd) || bad.test(cmd)) throw new Error('The project path has characters the terminal can’t open. Open a terminal there and type kestrel.');
    await run('cmd.exe', [`/d /s /c start "Kestrel Terminal" /D "${cwd}" cmd.exe /k "${cmd}"`], { windowsVerbatimArguments: true, timeout: 15000 });
    return { ok: true };
  }
  if (process.platform === 'darwin') {
    const sh = `cd ${JSON.stringify(cwd)} && ${JSON.stringify(cmd)}`;
    await run('osascript', ['-e', `tell application "Terminal" to do script ${JSON.stringify(sh)}`, '-e', 'tell application "Terminal" to activate']);
    return { ok: true };
  }
  for (const [bin, args] of [['x-terminal-emulator', ['-e', cmd]], ['gnome-terminal', ['--', cmd]], ['konsole', ['-e', cmd]], ['xterm', ['-e', cmd]]]) {
    try {
      const { spawn } = require('node:child_process');
      await new Promise((resolve, reject) => { const c = spawn(bin, args, { cwd, detached: true, stdio: 'ignore' }); c.on('error', reject); c.on('spawn', resolve); c.unref(); });
      return { ok: true };
    } catch {}
  }
  throw new Error('No terminal app found. Open one in your project and type kestrel.');
}

module.exports = { status, install, refresh, openTerminal };
