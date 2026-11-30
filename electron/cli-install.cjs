// Installs the `kestrel` terminal command. It runs cli/kestrel.cjs on Kestrel Code's own runtime
// (ELECTRON_RUN_AS_NODE), so nobody needs Node.js installed.
//   Windows: %LOCALAPPDATA%\Kestrel\bin\kestrel.cmd, with that folder added to the user's PATH.
//   macOS/Linux: ~/.local/bin/kestrel, with ~/.local/bin added to the shell profile if it isn't on PATH.
const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const script = () => (app.isPackaged
  ? path.join(process.resourcesPath, 'app.asar.unpacked', 'cli', 'kestrel.cjs')
  : path.join(__dirname, '..', 'cli', 'kestrel.cjs'));
const binDir = () => (process.platform === 'win32'
  ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Kestrel', 'bin')
  : path.join(os.homedir(), '.local', 'bin'));
const target = () => path.join(binDir(), process.platform === 'win32' ? 'kestrel.cmd' : 'kestrel');

function status() {
  const t = target();
  let installed = false;
  try { installed = fs.readFileSync(t, 'utf8').includes(script()); } catch {}
  return { installed, path: t, stale: fs.existsSync(t) && !installed };
}

const run = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, { windowsHide: true, timeout: 20000 }, (e, so) => (e ? reject(e) : resolve(String(so)))));

async function install() {
  const dir = binDir();
  fs.mkdirSync(dir, { recursive: true });
  const exe = process.execPath;
  const ver = app.getVersion();
  if (process.platform === 'win32') {
    fs.writeFileSync(target(), [
      '@echo off',
      'chcp 65001 >nul',
      'setlocal',
      'set ELECTRON_RUN_AS_NODE=1',
      `set KESTREL_VERSION=${ver}`,
      `"${exe}" "${script()}" %*`,
      '',
    ].join('\r\n'));
    // Add the folder to the user's PATH (registry, not setx — setx cuts long PATHs).
    const ps = `$d='${dir.replace(/'/g, "''")}'; $p=[Environment]::GetEnvironmentVariable('Path','User'); if (-not $p) { $p='' }; if (($p -split ';') -notcontains $d) { [Environment]::SetEnvironmentVariable('Path', ($p.TrimEnd(';') + ';' + $d).TrimStart(';'), 'User') }`;
    await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
    return { ...status(), note: 'Open a new terminal and type kestrel.' };
  }
  fs.writeFileSync(target(), `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 KESTREL_VERSION='${ver}' exec "${exe}" "${script()}" "$@"\n`, { mode: 0o755 });
  fs.chmodSync(target(), 0o755);
  let note = 'Open a new terminal and type kestrel.';
  const onPath = String(process.env.PATH || '').split(':').includes(dir);
  if (!onPath) {
    const profile = path.join(os.homedir(), process.platform === 'darwin' ? '.zprofile' : '.profile');
    const lineTxt = 'export PATH="$HOME/.local/bin:$PATH"';
    let cur = ''; try { cur = fs.readFileSync(profile, 'utf8'); } catch {}
    if (!cur.includes('.local/bin')) fs.appendFileSync(profile, `\n# Added by Kestrel Code for the kestrel command\n${lineTxt}\n`);
    note = `Open a new terminal and type kestrel. (Added ~/.local/bin to your PATH in ${path.basename(profile)}.)`;
  }
  return { ...status(), note };
}

module.exports = { status, install };
