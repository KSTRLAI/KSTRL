// Installs the `kestrel` terminal command (cli/kestrel.cjs), plus `cmdr`, its name while the app was called Command.
// (Not `command`: that's built into macOS and Linux shells, which would always run the built-in instead.)
//
// Windows: Kestrel's own runtime is a windowed app and can't read keyboard input in a terminal, so the command runs
// on real Node.js — the one already installed if there is one (18 or newer), otherwise a private copy downloaded once
// from nodejs.org (checked against its published SHA-256) into %LOCALAPPDATA%\Kestrel\node (the folder keeps its name from before the rename).
//   %LOCALAPPDATA%\Kestrel\bin\kestrel.cmd (and cmdr.cmd), with that folder added to the user's PATH.
// macOS/Linux: runs on Kestrel's own runtime (ELECTRON_RUN_AS_NODE), which works in a terminal there.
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
const kestrelDir = () => path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Kestrel'); // the same folder under every name the app has had: existing installs stay found
const binDir = () => (process.platform === 'win32' ? path.join(kestrelDir(), 'bin') : path.join(os.homedir(), '.local', 'bin'));
const NAMES = ['cmdr', 'kestrel'];
const targetFor = (n) => path.join(binDir(), process.platform === 'win32' ? `${n}.cmd` : n);
const target = () => targetFor('cmdr');
const run = (cmd, args, opts = {}) => new Promise((resolve, reject) => execFile(cmd, args, { windowsHide: true, timeout: 120000, ...opts }, (e, so) => (e ? reject(e) : resolve(String(so)))));

function status() {
  const t = target();
  let body = '';
  try { body = fs.readFileSync(t, 'utf8'); } catch {}
  if (!body) { try { body = fs.readFileSync(targetFor('kestrel'), 'utf8'); } catch {} return { installed: false, path: t, stale: !!body }; } // only the old name: install cmdr too
  // A Windows command from 2.7.0 ran on Kestrel's runtime, which can't read input there: needs reinstalling.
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
    for (const n of NAMES) fs.writeFileSync(targetFor(n), [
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
  for (const n of NAMES) {
    fs.writeFileSync(targetFor(n), `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 KESTREL_VERSION='${ver}' exec "${exe}" "${script()}" "$@"\n`, { mode: 0o755 });
    fs.chmodSync(targetFor(n), 0o755);
  }
  let note = 'Open a new terminal and type kestrel.';
  if (!String(process.env.PATH || '').split(':').includes(dir)) {
    const profile = path.join(os.homedir(), process.platform === 'darwin' ? '.zprofile' : '.profile');
    let cur = ''; try { cur = fs.readFileSync(profile, 'utf8'); } catch {}
    if (!cur.includes('.local/bin')) fs.appendFileSync(profile, '\n# Added by Kestrel for the kestrel command\nexport PATH="$HOME/.local/bin:$PATH"\n');
    note = `Open a new terminal and type kestrel. (Added ~/.local/bin to your PATH in ${path.basename(profile)}.)`;
  }
  return { ...status(), note };
}

// After an update: refresh an installed command (new app path, or the 2.7.0 Windows command that couldn't read input).
async function refresh() {
  try { if (status().stale) await install(); } catch {}
}

module.exports = { status, install, refresh };
