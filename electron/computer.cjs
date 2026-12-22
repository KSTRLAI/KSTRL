// Computer use for Agents: see the screen, move/click the mouse, type, press keys, scroll, open apps/files/links.
// Only agents the user gave computer access to get these tools, and the user approves the run (and, unless they
// chose otherwise, each action). No native modules: Windows uses a small PowerShell helper (user32 SendInput),
// macOS uses CoreGraphics through JavaScript for Automation plus System Events, Linux uses xdotool.
const { desktopCapturer, screen, shell, BrowserWindow, globalShortcut } = require('electron');
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAX_W = 1280; // screenshots are scaled down to this width for the model
let last = null;    // mapping from the last screenshot: { w, h, sx, sy }

const TOOLS = [
  { name: 'computer_screenshot', description: 'Take a screenshot of the main screen. Coordinates for the other computer_ tools are pixels in the latest screenshot. Take a new one after actions to see what changed.', input_schema: { type: 'object', properties: {} } },
  { name: 'computer_click', description: 'Click at a point of the latest screenshot.', input_schema: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, button: { type: 'string', enum: ['left', 'right', 'middle'] }, clicks: { type: 'number', description: '1 (default) or 2 for a double-click' } }, required: ['x', 'y'] } },
  { name: 'computer_move', description: 'Move the mouse to a point (hover).', input_schema: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] } },
  { name: 'computer_drag', description: 'Drag with the left button from one point to another.', input_schema: { type: 'object', properties: { from_x: { type: 'number' }, from_y: { type: 'number' }, to_x: { type: 'number' }, to_y: { type: 'number' } }, required: ['from_x', 'from_y', 'to_x', 'to_y'] } },
  { name: 'computer_scroll', description: 'Scroll at a point.', input_schema: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] }, amount: { type: 'number', description: 'Wheel steps, default 3' } }, required: ['x', 'y', 'direction'] } },
  { name: 'computer_type', description: 'Type text into whatever has keyboard focus.', input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  { name: 'computer_key', description: 'Press a key or shortcut, e.g. "enter", "tab", "escape", "ctrl+c", "cmd+space", "alt+f4", "ctrl+shift+t".', input_schema: { type: 'object', properties: { keys: { type: 'string' } }, required: ['keys'] } },
  { name: 'computer_open', description: 'Open an app by name (e.g. "Notepad", "Safari"), a file or folder path, or a https:// link.', input_schema: { type: 'object', properties: { target: { type: 'string' } }, required: ['target'] } },
  { name: 'computer_wait', description: 'Wait a few seconds for something to load.', input_schema: { type: 'object', properties: { seconds: { type: 'number' } }, required: ['seconds'] } },
];
const READ_ONLY = new Set(['computer_screenshot', 'computer_wait']);

// ---------- screenshots ----------
async function screenshot() {
  const d = screen.getPrimaryDisplay();
  const phys = { w: Math.round(d.size.width * d.scaleFactor), h: Math.round(d.size.height * d.scaleFactor) };
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: phys.w, height: phys.h } });
  const src = sources.find((s) => String(s.display_id) === String(d.id)) || sources[0];
  if (!src || src.thumbnail.isEmpty()) throw new Error(process.platform === 'darwin' ? 'Couldn’t capture the screen. Allow Kestrel in System Settings → Privacy & Security → Screen Recording, then restart it.' : 'Couldn’t capture the screen.');
  let img = src.thumbnail;
  const size = img.getSize();
  if (size.width > MAX_W) img = img.resize({ width: MAX_W, quality: 'good' });
  const out = img.getSize();
  // Where a screenshot pixel lands: macOS and xdotool use points/DIP-less coordinates differently, so keep both.
  const pointW = process.platform === 'win32' ? phys.w : process.platform === 'darwin' ? d.size.width : phys.w;
  const pointH = process.platform === 'win32' ? phys.h : process.platform === 'darwin' ? d.size.height : phys.h;
  last = { w: out.width, h: out.height, sx: pointW / out.width, sy: pointH / out.height };
  return { data: img.toJPEG(80).toString('base64'), mediaType: 'image/jpeg', width: out.width, height: out.height };
}

const pt = (x, y) => {
  if (!last) throw new Error('Take a screenshot first (computer_screenshot), then use its coordinates.');
  const nx = Number(x), ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny) || nx < 0 || ny < 0 || nx > last.w || ny > last.h) throw new Error(`(${x}, ${y}) is outside the screenshot (${last.w}×${last.h}).`);
  return [Math.round(nx * last.sx), Math.round(ny * last.sy)];
};

// ---------- Windows: one PowerShell helper for the whole run ----------
const PS = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices; using System.Threading;
public static class K {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int d, UIntPtr e);
  [StructLayout(LayoutKind.Sequential)] public struct KI { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit, Size = 40)] public struct IN { [FieldOffset(0)] public uint type; [FieldOffset(8)] public KI ki; }
  [DllImport("user32.dll")] public static extern uint SendInput(uint n, IN[] i, int size);
  static void Send(IN[] i) { SendInput((uint)i.Length, i, Marshal.SizeOf(typeof(IN))); }
  public static void Key(ushort vk, bool up, bool ext) { var i = new IN[1]; i[0].type = 1; i[0].ki.vk = vk; i[0].ki.flags = (up ? 2u : 0u) | (ext ? 1u : 0u); Send(i); }
  public static void Text(string s) { foreach (char c in s) { var i = new IN[2]; i[0].type = 1; i[0].ki.scan = c; i[0].ki.flags = 4; i[1].type = 1; i[1].ki.scan = c; i[1].ki.flags = 6; Send(i); Thread.Sleep(6); } }
}
"@
[K]::SetProcessDPIAware() | Out-Null
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  try {
    $c = $line | ConvertFrom-Json
    switch ($c.op) {
      'move'  { [K]::SetCursorPos($c.x, $c.y) | Out-Null }
      'down'  { [K]::SetCursorPos($c.x, $c.y) | Out-Null; [K]::mouse_event($c.f, 0, 0, 0, [UIntPtr]::Zero) }
      'wheel' { [K]::SetCursorPos($c.x, $c.y) | Out-Null; [K]::mouse_event($c.f, 0, 0, $c.d, [UIntPtr]::Zero) }
      'key'   { [K]::Key([uint16]$c.vk, [bool]$c.up, [bool]$c.ext) }
      'text'  { [K]::Text([string]$c.s) }
    }
    [Console]::Out.WriteLine('ok')
  } catch { [Console]::Out.WriteLine('err ' + $_.Exception.Message) }
  [Console]::Out.Flush()
}
`;
let ps = null;
function winHelper() {
  if (ps && !ps.killed && ps.exitCode == null) return ps;
  const file = path.join(os.tmpdir(), 'kestrel-computer.ps1');
  fs.writeFileSync(file, PS);
  ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  ps.queue = [];
  let buf = '';
  ps.stdout.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); const cb = ps.queue.shift(); if (cb) cb(line); }
  });
  ps.on('exit', () => { for (const cb of ps?.queue || []) cb('err helper stopped'); });
  return ps;
}
function win(cmd) {
  const p = winHelper();
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('The input helper didn’t answer.')), 20000);
    p.queue.push((line) => { clearTimeout(t); line.startsWith('ok') ? resolve() : reject(new Error(line.replace(/^err\s*/, '') || 'Input failed')); });
    p.stdin.write(JSON.stringify(cmd) + '\n');
  });
}
const VK = { enter: 0x0d, return: 0x0d, tab: 0x09, escape: 0x1b, esc: 0x1b, backspace: 0x08, delete: 0x2e, del: 0x2e, insert: 0x2d, space: 0x20, up: 0x26, down: 0x28, left: 0x25, right: 0x27, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, option: 0x12, win: 0x5b, windows: 0x5b, cmd: 0x5b, command: 0x5b, super: 0x5b, meta: 0x5b, capslock: 0x14, printscreen: 0x2c };
const EXT = new Set([0x2e, 0x2d, 0x26, 0x28, 0x25, 0x27, 0x24, 0x23, 0x21, 0x22, 0x5b]);
function vkOf(k) {
  if (VK[k] != null) return VK[k];
  const f = /^f(\d{1,2})$/.exec(k); if (f && +f[1] >= 1 && +f[1] <= 24) return 0x6f + +f[1];
  if (/^[a-z]$/.test(k)) return k.toUpperCase().charCodeAt(0);
  if (/^[0-9]$/.test(k)) return k.charCodeAt(0);
  const punct = { ';': 0xba, '=': 0xbb, ',': 0xbc, '-': 0xbd, '.': 0xbe, '/': 0xbf, '`': 0xc0, '[': 0xdb, '\\': 0xdc, ']': 0xdd, "'": 0xde };
  if (punct[k]) return punct[k];
  throw new Error(`Unknown key “${k}”.`);
}
const MOUSE = { left: [0x2, 0x4], right: [0x8, 0x10], middle: [0x20, 0x40] };

// ---------- macOS ----------
const jxa = (src) => new Promise((resolve, reject) => execFile('osascript', ['-l', 'JavaScript', '-e', src], { timeout: 20000 }, (e, _o, err) => (e ? reject(new Error(macErr(err || e.message))) : resolve())));
const osa = (src) => new Promise((resolve, reject) => execFile('osascript', ['-e', src], { timeout: 20000 }, (e, _o, err) => (e ? reject(new Error(macErr(err || e.message))) : resolve())));
const macErr = (m) => (/not allowed|1002|assistive|accessibility/i.test(m) ? 'macOS blocked it. Allow Kestrel in System Settings → Privacy & Security → Accessibility, then try again.' : String(m).trim().slice(0, 300));
const macMouse = (events) => jxa(`ObjC.import('CoreGraphics');\n${events.map(([type, x, y, btn, clicks]) => `{const e=$.CGEventCreateMouseEvent(null,${type},$.CGPointMake(${x},${y}),${btn || 0});${clicks ? `$.CGEventSetIntegerValueField(e,1,${clicks});` : ''}$.CGEventPost(0,e);delay(0.03);}`).join('\n')}`);
const MAC_KEY = { enter: 36, return: 36, tab: 48, space: 49, backspace: 51, delete: 117, del: 117, escape: 53, esc: 53, left: 123, right: 124, down: 125, up: 126, home: 115, end: 119, pageup: 116, pagedown: 121, f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111 };
const MAC_MOD = { cmd: 'command down', command: 'command down', meta: 'command down', super: 'command down', win: 'command down', ctrl: 'control down', control: 'control down', alt: 'option down', option: 'option down', shift: 'shift down' };
const asStr = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

// ---------- Linux ----------
const xdo = (...args) => new Promise((resolve, reject) => execFile('xdotool', args.map(String), { timeout: 20000 }, (e, _o, err) => (e ? reject(new Error(/ENOENT/.test(e.message) ? 'Install xdotool to let agents use this computer.' : String(err || e.message).slice(0, 300))) : resolve())));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function click(x, y, button = 'left', clicks = 1) {
  const [px, py] = pt(x, y);
  const n = Math.max(1, Math.min(3, Math.round(clicks || 1)));
  if (process.platform === 'win32') {
    const [down, up] = MOUSE[button] || MOUSE.left;
    await win({ op: 'move', x: px, y: py }); await sleep(40);
    for (let i = 0; i < n; i++) { await win({ op: 'down', x: px, y: py, f: down }); await win({ op: 'down', x: px, y: py, f: up }); }
  } else if (process.platform === 'darwin') {
    const [d, u, b] = button === 'right' ? [3, 4, 1] : button === 'middle' ? [25, 26, 2] : [1, 2, 0];
    const ev = [[5, px, py]];
    for (let i = 1; i <= n; i++) ev.push([d, px, py, b, i], [u, px, py, b, i]);
    await macMouse(ev);
  } else {
    await xdo('mousemove', px, py, 'click', '--repeat', n, button === 'right' ? 3 : button === 'middle' ? 2 : 1);
  }
}

async function move(x, y) {
  const [px, py] = pt(x, y);
  if (process.platform === 'win32') await win({ op: 'move', x: px, y: py });
  else if (process.platform === 'darwin') await macMouse([[5, px, py]]);
  else await xdo('mousemove', px, py);
}

async function drag(fx, fy, tx, ty) {
  const [ax, ay] = pt(fx, fy); const [bx, by] = pt(tx, ty);
  if (process.platform === 'win32') {
    await win({ op: 'down', x: ax, y: ay, f: 0x2 });
    for (let i = 1; i <= 12; i++) { await win({ op: 'move', x: Math.round(ax + ((bx - ax) * i) / 12), y: Math.round(ay + ((by - ay) * i) / 12) }); await sleep(15); }
    await win({ op: 'down', x: bx, y: by, f: 0x4 });
  } else if (process.platform === 'darwin') {
    const ev = [[5, ax, ay], [1, ax, ay, 0]];
    for (let i = 1; i <= 12; i++) ev.push([6, Math.round(ax + ((bx - ax) * i) / 12), Math.round(ay + ((by - ay) * i) / 12), 0]);
    ev.push([2, bx, by, 0]);
    await macMouse(ev);
  } else await xdo('mousemove', ax, ay, 'mousedown', 1, 'mousemove', bx, by, 'mouseup', 1);
}

async function scroll(x, y, direction = 'down', amount = 3) {
  const [px, py] = pt(x, y);
  const n = Math.max(1, Math.min(30, Math.round(amount || 3)));
  if (process.platform === 'win32') {
    const vertical = direction === 'up' || direction === 'down';
    await win({ op: 'wheel', x: px, y: py, f: vertical ? 0x800 : 0x1000, d: (direction === 'up' || direction === 'right' ? 1 : -1) * 120 * n });
  } else if (process.platform === 'darwin') {
    const dy = direction === 'up' ? n : direction === 'down' ? -n : 0;
    const dx = direction === 'left' ? n : direction === 'right' ? -n : 0;
    await jxa(`ObjC.import('CoreGraphics');{const m=$.CGEventCreateMouseEvent(null,5,$.CGPointMake(${px},${py}),0);$.CGEventPost(0,m);}{const e=$.CGEventCreateScrollWheelEvent2(null,1,2,${dy},${dx},0);$.CGEventPost(0,e);}`);
  } else await xdo('mousemove', px, py, 'click', '--repeat', n, { up: 4, down: 5, left: 6, right: 7 }[direction] || 5);
}

async function type(text) {
  const s = String(text || '');
  if (!s) return;
  if (s.length > 5000) throw new Error('That’s too much text to type at once (5,000 characters max).');
  if (process.platform === 'win32') { for (let i = 0; i < s.length; i += 200) await win({ op: 'text', s: s.slice(i, i + 200) }); }
  else if (process.platform === 'darwin') {
    const parts = s.split('\n');
    const lines = parts.map((p, i) => `${p ? `keystroke ${asStr(p)}` : ''}${i < parts.length - 1 ? '\nkey code 36' : ''}`).filter(Boolean).join('\n');
    await osa(`tell application "System Events"\n${lines}\nend tell`);
  } else await xdo('type', '--delay', 8, '--', s);
}

async function key(combo) {
  const parts = String(combo || '').toLowerCase().replace(/\s+/g, '').split('+').filter(Boolean).map((k) => ({ return: 'enter', esc: 'escape', del: 'delete', pgup: 'pageup', pgdn: 'pagedown', arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right' }[k] || k));
  if (!parts.length) throw new Error('Say which key to press.');
  if (process.platform === 'win32') {
    const vks = parts.map(vkOf);
    for (const vk of vks) await win({ op: 'key', vk, up: false, ext: EXT.has(vk) });
    for (const vk of [...vks].reverse()) await win({ op: 'key', vk, up: true, ext: EXT.has(vk) });
  } else if (process.platform === 'darwin') {
    const mods = parts.filter((p) => MAC_MOD[p]).map((p) => MAC_MOD[p]);
    const main = parts.filter((p) => !MAC_MOD[p]);
    if (!main.length) throw new Error('A shortcut needs a key besides the modifiers.');
    const using = mods.length ? ` using {${[...new Set(mods)].join(', ')}}` : '';
    const k = main[main.length - 1];
    await osa(`tell application "System Events" to ${MAC_KEY[k] != null ? `key code ${MAC_KEY[k]}` : `keystroke ${asStr(k)}`}${using}`);
  } else {
    const map = { enter: 'Return', escape: 'Escape', backspace: 'BackSpace', delete: 'Delete', tab: 'Tab', space: 'space', up: 'Up', down: 'Down', left: 'Left', right: 'Right', home: 'Home', end: 'End', pageup: 'Prior', pagedown: 'Next', cmd: 'super', win: 'super', meta: 'super', option: 'alt', control: 'ctrl' };
    await xdo('key', parts.map((p) => map[p] || p).join('+'));
  }
}

async function open(target) {
  const t = String(target || '').trim();
  if (!t) throw new Error('Say what to open.');
  if (/^https?:\/\//i.test(t)) { await shell.openExternal(t); return `Opened ${t}`; }
  const p = t.replace(/^~(?=$|[\\/])/, os.homedir());
  if (/[\\/]/.test(p) && fs.existsSync(p)) { const err = await shell.openPath(p); if (err) throw new Error(err); return `Opened ${p}`; }
  // An app by name.
  await new Promise((resolve, reject) => {
    const done = (e) => (e ? reject(new Error(`Couldn’t open “${t}”. Try its full name or path.`)) : resolve());
    if (process.platform === 'win32') {
      if (/["&|<>^%\r\n]/.test(t)) return done(new Error('bad name'));
      execFile('cmd.exe', [`/d /s /c start "" "${t}"`], { windowsHide: true, windowsVerbatimArguments: true, timeout: 15000 }, done);
    }
    else if (process.platform === 'darwin') execFile('open', ['-a', t], { timeout: 15000 }, done);
    else { const c = spawn(t, [], { detached: true, stdio: 'ignore' }); c.on('error', done); c.unref(); setTimeout(() => done(), 500); }
  });
  return `Opened ${t}`;
}

// One computer action. Returns { text, image? } — after an action, a fresh screenshot is attached so the agent sees the result.
async function run(name, input) {
  switch (name) {
    case 'computer_screenshot': { const s = await screenshot(); return { text: `Screenshot ${s.width}×${s.height}.`, image: s }; }
    case 'computer_wait': await sleep(Math.max(0.2, Math.min(30, Number(input.seconds) || 1)) * 1000); return { text: 'Waited.' };
    case 'computer_click': { const mine = screen.getCursorScreenPoint(); await glide(input.x, input.y, true); await click(input.x, input.y, input.button, input.clicks); await sleep(60); await restoreMouse(mine); break; }
    case 'computer_move': await glide(input.x, input.y); await move(input.x, input.y); break; // hovering needs the real mouse to stay
    case 'computer_drag': { const mine = screen.getCursorScreenPoint(); await glide(input.from_x, input.from_y); await drag(input.from_x, input.from_y, input.to_x, input.to_y); await glide(input.to_x, input.to_y); await restoreMouse(mine); break; }
    case 'computer_scroll': { const mine = screen.getCursorScreenPoint(); await glide(input.x, input.y); await scroll(input.x, input.y, input.direction, input.amount); await restoreMouse(mine); break; }
    case 'computer_type': await type(input.text); break;
    case 'computer_key': await key(input.keys); break;
    case 'computer_open': { const m = await open(input.target); await sleep(1500); const s = await screenshot().catch(() => null); return { text: m, image: s || undefined }; }
    default: throw new Error(`Unknown tool ${name}`);
  }
  await sleep(450);
  const s = await screenshot().catch(() => null);
  return { text: 'Done.', image: s || undefined };
}

// Plain-language description of an action, for the approval card.
function describe(name, i) {
  const at = (x, y) => `(${Math.round(x)}, ${Math.round(y)})`;
  switch (name) {
    case 'computer_click': return `${i.clicks === 2 ? 'Double-click' : i.button === 'right' ? 'Right-click' : 'Click'} at ${at(i.x, i.y)}`;
    case 'computer_move': return `Move the mouse to ${at(i.x, i.y)}`;
    case 'computer_drag': return `Drag from ${at(i.from_x, i.from_y)} to ${at(i.to_x, i.to_y)}`;
    case 'computer_scroll': return `Scroll ${i.direction} at ${at(i.x, i.y)}`;
    case 'computer_type': return `Type: ${String(i.text).length > 200 ? String(i.text).slice(0, 200) + '…' : i.text}`;
    case 'computer_key': return `Press ${i.keys}`;
    case 'computer_open': return `Open ${i.target}`;
    case 'computer_screenshot': return 'Take a screenshot';
    default: return name;
  }
}

// ---------- Kestrel's own cursor ----------
// A transparent, click-through window over the main screen shows Kestrel's glass cursor gliding to each spot before it
// acts, with a ripple on clicks. It's kept out of screenshots (content protection), so the model never sees it.
// After a click, drag or scroll, the real mouse goes back to where the user left it, so it feels like a second mouse.
let ghost = null;
const CURSOR_SVG = `<svg width="34" height="34" viewBox="0 0 64 64"><defs><linearGradient id="f" x1=".15" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#f3f1f7"/><stop offset="1" stop-color="#d9d4e4"/></linearGradient><linearGradient id="r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c7b8ff"/><stop offset=".45" stop-color="#ff9ad5"/><stop offset=".75" stop-color="#ffd9a8"/><stop offset="1" stop-color="#a99bff"/></linearGradient><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="2.5" stdDeviation="2.2" flood-color="#000" flood-opacity=".38"/></filter></defs><g filter="url(#s)"><path d="M13 7 L55 33 Q58 35 54.6 36.2 L36 39.5 Q34 40 33.2 41.8 L24.4 58 Q22.6 61 21.7 57.6 L11 10.6 Q10.4 6.4 13 7 Z" fill="url(#f)" stroke="url(#r)" stroke-width="3.2" stroke-linejoin="round"/><path d="M16.5 13.5 L23.8 45.5" stroke="#fff" stroke-opacity=".9" stroke-width="2" stroke-linecap="round"/></g></svg>`;
function showGhost() {
  if (ghost && !ghost.isDestroyed()) return;
  const d = screen.getPrimaryDisplay();
  ghost = new BrowserWindow({ x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height, frame: false, transparent: true, backgroundColor: '#00000000',
    resizable: false, movable: false, focusable: false, skipTaskbar: true, hasShadow: false, alwaysOnTop: true, show: false, enableLargerThanScreen: true,
    webPreferences: { contextIsolation: true, sandbox: true } });
  ghost.setAlwaysOnTop(true, 'screen-saver');
  ghost.setIgnoreMouseEvents(true);
  try { ghost.setContentProtection(true); } catch {}
  try { ghost.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch {}
  const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent;overflow:hidden}
    #c{position:fixed;left:0;top:0;transform:translate(${Math.round(d.size.width / 2)}px,${Math.round(d.size.height / 2)}px);transition:transform .38s cubic-bezier(.22,.8,.24,1),opacity .2s;opacity:0;will-change:transform}
    #c svg{position:absolute;left:-11px;top:-6px}
    .rip{position:fixed;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:2px solid rgba(255,154,213,.9);animation:r .55s ease-out forwards;pointer-events:none}
    @keyframes r{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}</style>
    <div id="c">${CURSOR_SVG}</div>
    <script>const c=document.getElementById('c');function go(x,y,click){c.style.opacity=1;c.style.transform='translate('+x+'px,'+y+'px)';
    if(click)setTimeout(()=>{const r=document.createElement('div');r.className='rip';r.style.left=x+'px';r.style.top=y+'px';document.body.appendChild(r);setTimeout(()=>r.remove(),600)},380)}</script>`;
  ghost.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  ghost.once('ready-to-show', () => ghost?.showInactive());
}
function hideGhost() { if (ghost && !ghost.isDestroyed()) ghost.destroy(); ghost = null; }
// Glide Kestrel's cursor to a screenshot point (and ripple on a click), then give the animation a moment.
async function glide(x, y, click = false) {
  if (!ghost || ghost.isDestroyed() || !last) return;
  const d = screen.getPrimaryDisplay();
  const gx = Math.round((Number(x) / last.w) * d.size.width), gy = Math.round((Number(y) / last.h) * d.size.height);
  await ghost.webContents.executeJavaScript(`go(${gx},${gy},${click ? 'true' : 'false'})`).catch(() => {});
  await sleep(click ? 420 : 380);
}
// Put the real mouse back where the user left it.
async function restoreMouse(p) {
  if (!p) return;
  try {
    const sf = screen.getPrimaryDisplay().scaleFactor || 1;
    if (process.platform === 'win32') await win({ op: 'move', x: Math.round(p.x * sf), y: Math.round(p.y * sf) });
    else if (process.platform === 'darwin') await macMouse([[5, p.x, p.y]]);
    else await xdo('mousemove', Math.round(p.x * sf), Math.round(p.y * sf));
  } catch {}
}

// ---------- the "agent is using your computer" bar ----------
let bar = null;
let hidden = [];
let pendingAsk = null;
// Ask the user on the bar (Kestrel's window is out of the way while the agent works).
function ask(text) {
  if (!bar || bar.isDestroyed()) return Promise.resolve(false);
  if (pendingAsk) pendingAsk(false);
  return new Promise((resolve) => {
    pendingAsk = resolve;
    bar.setSize(430, 160);
    bar.webContents.executeJavaScript(`ask(${JSON.stringify(String(text))})`).catch(() => {});
    bar.showInactive();
  });
}
function startSession(agentName, onStop) {
  endSession();
  // Get Kestrel's own windows out of the way so the agent sees the desktop.
  hidden = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.isVisible() && !w.isMinimized());
  for (const w of hidden) w.minimize();
  const d = screen.getPrimaryDisplay().workArea;
  bar = new BrowserWindow({ width: 430, height: 48, x: Math.round(d.x + d.width / 2 - 215), y: d.y + 12, frame: false, resizable: false, movable: true, alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, webPreferences: { contextIsolation: true, sandbox: true } });
  bar.setAlwaysOnTop(true, 'screen-saver');
  try { bar.setContentProtection(true); } catch {} // keep the bar out of the agent's screenshots
  const html = `<!doctype html><meta charset="utf-8"><style>
    html,body{margin:0;background:transparent;font:13px system-ui,-apple-system,Segoe UI,sans-serif;overflow:hidden;-webkit-user-select:none}
    .b{display:flex;align-items:center;gap:10px;height:40px;margin:4px;padding:0 6px 0 14px;border-radius:12px;background:#1d1d1d;border:1px solid #333;color:#eee;-webkit-app-region:drag;box-shadow:0 8px 24px rgba(0,0,0,.45)}
    .d{width:8px;height:8px;border-radius:50%;background:#fff;box-shadow:0 0 0 0 rgba(255,255,255,.7);animation:p 1.6s infinite}
    @keyframes p{70%{box-shadow:0 0 0 8px rgba(255,255,255,0)}100%{box-shadow:0 0 0 0 rgba(255,255,255,0)}}
    .t{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.k{color:#8a8a8a;font-size:11.5px}
    button{-webkit-app-region:no-drag;height:30px;padding:0 14px;border-radius:8px;border:0;background:#c0392b;color:#fff;font:600 13px system-ui,sans-serif;cursor:pointer}button:hover{background:#d64535}
    .a{display:none;margin:0 4px 4px;padding:10px 12px;border-radius:12px;background:#1d1d1d;border:1px solid #333;color:#eee}
    .a.on{display:block}.q{color:#9a9a9a;font-size:12px;margin-bottom:4px}.w{font-size:13.5px;line-height:1.4;max-height:58px;overflow:hidden;word-break:break-word}
    .r{display:flex;gap:8px;justify-content:flex-end;margin-top:10px}.r button{background:#2c2c2c;font-weight:500}.r button.y{background:#f2f2f2;color:#111}
  </style><div class="b"><span class="d"></span><span class="t">${String(agentName).replace(/[<>&"]/g, '')} is using your computer</span><span class="k">${process.platform === 'darwin' ? '⌘⌥Esc' : 'Ctrl+Alt+Esc'}</span><button onclick="document.title='stop-'+Date.now()">Stop</button></div>
  <div class="a" id="a"><div class="q">Allow this action?</div><div class="w" id="w"></div><div class="r"><button onclick="answer('deny')">Deny</button><button class="y" onclick="answer('allow')">Allow</button></div></div>
  <script>let n=0;function ask(t){document.getElementById('w').textContent=t;document.getElementById('a').classList.add('on')}
  function answer(v){document.getElementById('a').classList.remove('on');document.title=v+'-'+(++n)}</script>`;
  bar.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  // The bar talks back through its page title (a data: page has no preload).
  bar.on('page-title-updated', (e, title) => {
    e.preventDefault();
    if (title.startsWith('stop-')) { const p = pendingAsk; pendingAsk = null; if (p) p(false); onStop(); return; }
    const m = /^(allow|deny)-\d+$/.exec(title);
    if (m && pendingAsk) { const p = pendingAsk; pendingAsk = null; bar?.setSize(430, 48); p(m[1] === 'allow'); }
  });
  bar.once('ready-to-show', () => bar?.showInactive());
  showGhost();
  try { globalShortcut.register('CommandOrControl+Alt+Escape', onStop); } catch {}
}
function endSession() {
  if (pendingAsk) { const p = pendingAsk; pendingAsk = null; p(false); }
  try { globalShortcut.unregister('CommandOrControl+Alt+Escape'); } catch {}
  if (bar && !bar.isDestroyed()) bar.destroy();
  bar = null;
  hideGhost();
  for (const w of hidden) if (!w.isDestroyed()) w.restore();
  hidden = [];
  last = null;
  if (ps) { try { ps.stdin.end(); ps.kill(); } catch {} ps = null; }
}

module.exports = { TOOLS, READ_ONLY, run, describe, startSession, endSession, ask, screenshot, active: () => !!bar };
