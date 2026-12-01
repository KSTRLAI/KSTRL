// Finds a Launch server for Kestrel Code — no address or key needed. In order:
//   1. the user's own server address (Settings → Models → Use a different server)
//   2. a Launch on this PC (its server.json, or the default port)
//   3. a Launch on the local network (it announces itself over UDP; Kestrel Code also asks "kestrel?")
//   4. Launches this install has met before, at their internet address (Launch's Cloudflare tunnel) — from anywhere
//   5. the shared Kestrel Code server (its address is published by its Launch; see auth.cjs → hosted)
// If none answers: "Couldn't locate server", and it keeps looking every few seconds until one does.
const dgram = require('node:dgram');
const settings = require('./settings.cjs');
const oai = require('./providers/openai-compat.cjs');

const ANNOUNCE_PORT = 41234;
const PROBE_PORT = 41235;
let state = { status: 'searching', url: null, via: null, name: null, at: 0 };
let notify = () => {};
let timer = null;
let looking = null;
const lan = new Map(); // url -> { name, seen }
let listener = null;

const get = () => state;

function set(patch) {
  const before = JSON.stringify({ ...state, at: 0 });
  state = { ...state, ...patch, at: Date.now() };
  settings.setServerState(state);
  if (state.status === 'searching' && !settings.load().unslothURL && settings.load().hostedURL) settings.update({ hostedURL: '' });
  if (JSON.stringify({ ...state, at: 0 }) !== before) notify();
}

// Listen for Launch announcements on the network (and send a probe so we hear back right away).
function listen() {
  if (listener) return;
  try {
    listener = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    listener.on('message', (buf, rinfo) => {
      try {
        const j = JSON.parse(buf.toString('utf8'));
        if (j.kestrel !== 'launch' || !Number.isInteger(j.port)) return;
        const host = rinfo.address === '127.0.0.1' ? '127.0.0.1' : rinfo.address;
        lan.set(`http://${host}:${j.port}/v1`, { name: String(j.name || host).slice(0, 64), seen: Date.now(), local: host === '127.0.0.1' });
      } catch {}
    });
    listener.on('error', () => { try { listener.close(); } catch {} listener = null; });
    listener.bind(ANNOUNCE_PORT, () => { try { listener.setBroadcast(true); } catch {} });
  } catch { listener = null; }
}
function probe() {
  try {
    const s = dgram.createSocket('udp4');
    s.on('message', (buf, rinfo) => listener?.emit('message', buf, rinfo));
    s.bind(() => {
      try { s.setBroadcast(true); } catch {}
      for (const to of ['255.255.255.255', '127.0.0.1']) s.send('kestrel?', PROBE_PORT, to, () => {});
      setTimeout(() => { try { s.close(); } catch {} }, 1500);
    });
  } catch {}
}

async function health(url, ms = 2500) {
  try {
    const r = await fetch(oai.normalizeBase(url).replace(/\/v1$/, '') + '/health', { signal: AbortSignal.timeout(ms) });
    const j = r.ok ? await r.json() : null;
    return j && j.ok === true ? j : null;
  } catch { return null; }
}

// One look around. Returns the server found (and remembers it), or null.
async function locate() {
  if (looking) return looking;
  looking = (async () => {
    const s = settings.load();
    if (s.provider !== 'unsloth') { set({ status: 'connected', url: null, via: s.provider }); return null; }
    if (process.env.KSTRL_UNSLOTH_URL) { set({ status: 'connected', url: oai.normalizeBase(process.env.KSTRL_UNSLOTH_URL), via: 'custom' }); return state.url; }
    // 1. the user's own address
    if (s.unslothURL) {
      const ok = await health(s.unslothURL, 4000) || await oai.listModels({ baseURL: s.unslothURL, apiKey: settings.getUnsloth().key }).then(() => true).catch(() => false);
      if (ok) { set({ status: 'connected', url: oai.normalizeBase(s.unslothURL), via: 'custom', name: null }); return state.url; }
      set({ status: 'searching', url: null, via: 'custom' });
      return null;
    }
    // 2. this PC, 3. the network
    listen(); probe();
    const auth = require('./auth.cjs');
    const local = await auth.discover().catch(() => null);
    if (local) return found(local, 'local', require('node:os').hostname(), await health(local));
    await new Promise((r) => setTimeout(r, 1200)); // give network replies a moment
    const recent = [...lan.entries()].filter(([, v]) => Date.now() - v.seen < 15000).sort((a, b) => (b[1].local ? 1 : 0) - (a[1].local ? 1 : 0));
    for (const [url, v] of recent) { const h = await health(url); if (h) return found(url, v.local ? 'local' : 'lan', v.name, h); }
    // 4. Launches met before, over the internet
    for (const k of s.knownLaunches || []) { const h = k.public && await health(k.public, 6000); if (h) return found(k.public, 'internet', k.name, h); }
    // 5. the shared server
    const shared = await auth.hosted().catch(() => null);
    if (shared && await health(shared, 6000)) return found(shared, 'shared', null);
    // nothing: keep looking
    set({ status: 'searching', url: null, via: null, name: null });
    return null;
  })().finally(() => { looking = null; });
  return looking;
}

function found(url, via, name, h) {
  const u = oai.normalizeBase(url);
  remember(h, name);
  if (settings.load().hostedURL !== u) settings.update({ hostedURL: u });
  set({ status: 'connected', url: u, via, name });
  return u;
}

// A Launch that has an internet address: keep it (newest first, up to 5) so it can be found again from anywhere.
function remember(h, name) {
  if (!h || typeof h.public !== 'string' || !/^https:\/\//.test(h.public)) return;
  const pub = oai.normalizeBase(h.public);
  const nm = String(h.name || name || 'Launch').slice(0, 64);
  const list = (settings.load().knownLaunches || []).filter((k) => k.public !== pub && k.name !== nm);
  settings.update({ knownLaunches: [{ name: nm, public: pub, seen: Date.now() }, ...list].slice(0, 5) });
}

// Keep looking while nothing is found; re-check now and then once connected (servers come and go).
function loop() {
  clearTimeout(timer);
  const again = () => { timer = setTimeout(async () => { await locate().catch(() => {}); loop(); }, state.status === 'connected' ? 60000 : 5000); };
  again();
}

function init(onChange) {
  notify = onChange || (() => {});
  locate().catch(() => {}).finally(loop);
}

// The current server stopped answering: look again right away.
async function lost() {
  set({ status: 'searching', url: null });
  return locate();
}

module.exports = { init, locate, lost, get };
