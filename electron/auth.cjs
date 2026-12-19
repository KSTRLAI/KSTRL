// Kestrel Code account: log in through the website and get the plan and daily usage from the server.
//
// 1. Log in opens  {SITE}app-login?state=…&redirect_uri=kstrl://auth
// 2. The website (if the user is logged in there) redirects to  kstrl://auth?state=…&key=<api key>
// 3. Kestrel Code checks the state, stores the key (encrypted) and asks the API who this is:
//      GET {api}/v1/kstrl/account  (Authorization: Bearer <key>)
//      → { name, email, plan: 'free'|'max', usage: { used, limit, resetsAt } }
// See docs/website-login.md for the full contract.
const crypto = require('node:crypto');
const { shell } = require('electron');
const settings = require('./settings.cjs');
const oai = require('./providers/openai-compat.cjs');

const SITE = 'https://kstrlsi.base44.app/';
const LOGIN_URL = SITE + 'app-login';
const STATE_TTL = 15 * 60 * 1000;

let pending = null; // { state, at }
let lastReRegister = 0;
let notify = () => {};

function init(send) { notify = () => send('settings:changed', settings.publicView()); }

function login() {
  pending = { state: crypto.randomBytes(16).toString('hex'), at: Date.now() };
  const url = `${LOGIN_URL}?state=${pending.state}&redirect_uri=${encodeURIComponent('kstrl://auth')}&app=desktop`;
  shell.openExternal(url);
  return { url };
}

// Handles kstrl://auth?… from the browser. Returns a short status for the UI.
async function handleUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return { ok: false, error: 'Bad login link' }; }
  if (u.protocol !== 'kstrl:' || (u.hostname !== 'auth' && u.pathname.replace(/^\/+/, '') !== 'auth')) return { ok: false, error: 'Unknown link' };
  const state = u.searchParams.get('state');
  // Only accept a login the user started in this app, recently — a link from anywhere else is ignored.
  if (!pending || !state || state !== pending.state || Date.now() - pending.at > STATE_TTL) return { ok: false, error: 'This login link has expired. Click Log in again.' };
  pending = null;
  const key = (u.searchParams.get('key') || u.searchParams.get('token') || '').trim();
  if (!key) return { ok: false, error: u.searchParams.get('error') || 'The website did not send a key.' };
  const patch = { provider: 'unsloth', unslothKey: key, account: { name: u.searchParams.get('name') || '', email: u.searchParams.get('email') || '', plan: null, usage: null, source: 'link', fetchedAt: 0 } };
  // The website may tell a fresh install where the API lives — https only, and only if none is set.
  const apiUrl = u.searchParams.get('api_url');
  if (apiUrl && /^https:\/\//i.test(apiUrl) && !settings.getUnsloth().url) patch.unslothURL = apiUrl;
  settings.update(patch);
  await refresh();
  notify();
  return { ok: true };
}

// Pulls name, plan and today's usage from the server. Falls back to local tracking when the server has no account endpoint.
async function refresh() {
  const { url, key } = settings.getUnsloth();
  if (!url) return null;
  let base;
  try { base = oai.normalizeBase(url); } catch { return null; }
  try {
    const res = await fetch(`${base}/kstrl/account`, { headers: oai.headers(key), signal: AbortSignal.timeout(10000) });
    if (res.status === 401) {
      // The shared server may have moved and something else now answers at the old address: look it up again first,
      // so a moved server never signs anyone out.
      if (key && !refresh.retried && await rehost()) { refresh.retried = true; try { return await refresh(); } finally { refresh.retried = false; } }
      const why = await res.json().catch(() => null);
      // Only a key the server says is revoked or unknown is forgotten; any other 401 keeps the sign-in.
      if (key && !(why && why.error && why.error.code === 'invalid_key')) return null;
      // A revoked (deleted) key: delete it here too. Kestrel Code carries on without a key, as this install.
      if (key) { settings.update({ unslothKey: '', account: null, username: '' }); notify(); return refresh(); }
      // An older Launch that still wants keys: get this install a Free key (at most every 10 minutes).
      if (Date.now() - lastReRegister > 600_000) { lastReRegister = Date.now(); return ensureKey(); }
      return null;
    }
    if (!res.ok) return null; // 404 etc.: the server doesn't do accounts — keep counting locally
    const j = await res.json();
    const prev = settings.load().account || {};
    // The account's plan changed (Free ↔ MAX): Launch hands over the key for the new plan — switch to it.
    if (typeof j.key === 'string' && j.key.trim() && j.key.trim() !== key) settings.update({ unslothKey: j.key.trim() });
    const usage = j.usage && Number.isFinite(+j.usage.used) && Number.isFinite(+j.usage.limit)
      ? { used: +j.usage.used, limit: +j.usage.limit, resetsAt: Number.isFinite(+j.usage.resetsAt) ? +j.usage.resetsAt : null }
      : null;
    // A username the server knows fills in an empty one here (e.g. after signing in on another computer).
    if (!settings.load().username && validUsername(j.name)) settings.update({ username: String(j.name).trim() });
    // The test account keeps itself: it has no key, so the server only knows this install.
    if (prev.test) { settings.update({ account: { ...prev, plan: j.plan === 'max' ? 'max' : 'free', usage: j.usage && Number.isFinite(+j.usage.used) ? { used: +j.usage.used, limit: +j.usage.limit, resetsAt: +j.usage.resetsAt || null } : prev.usage, fetchedAt: Date.now() } }); notify(); return settings.load().account; }
    settings.update({ account: { name: String(j.name || prev.name || ''), email: String(j.email || prev.email || ''), plan: j.plan === 'max' ? 'max' : 'free', usage, source: 'server', auto: !key || !!prev.auto, fetchedAt: Date.now(), expired: false } });
    notify();
    return settings.load().account;
  } catch { return null; }
}

// Automatic key: a fresh install asks the API for its own Free key — no website visit needed.
// POST {api}/v1/kstrl/register { install_id, platform, version } → { key, plan? }
let registering = null;
async function ensureKey() {
  if (registering) return registering;
  registering = (async () => {
    const s = settings.load();
    const { url, key } = settings.getUnsloth();
    if (!url || key || s.provider === 'anthropic' || s.autoKeyDisabled || (s.account && s.account.test)) return false;
    let installId = s.installId;
    if (!installId) { installId = crypto.randomUUID(); settings.update({ installId }); }
    let base;
    try { base = oai.normalizeBase(url); } catch { return false; }
    try {
      const res = await fetch(`${base}/kstrl/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ install_id: installId, platform: process.platform, version: require('electron').app.getVersion() }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) return false; // 404: the server doesn't hand out keys; 403/429: banned or rate limited
      const j = await res.json();
      if (!j || typeof j.key !== 'string' || !j.key.trim()) return false;
      settings.update({ unslothKey: j.key.trim(), account: { name: '', email: '', plan: j.plan === 'max' ? 'max' : 'free', usage: null, source: 'auto', auto: true, fetchedAt: 0 } });
      await refresh();
      notify();
      return true;
    } catch (e) { if (process.env.KSTRL_DEBUG) console.error('register failed', e); return false; }
  })().finally(() => { registering = null; });
  return registering;
}

// ---- The shared Kestrel Code server ----
// Everyone connects to one Launch server. Its owner's Launch publishes the server's current public address
// (it changes whenever a quick Cloudflare tunnel restarts) as server.json on the "kestrel-server" release:
//   { "url": "https://….trycloudflare.com/v1", "updated": <unix seconds> }
// Kestrel Code reads it at startup, every 30 minutes, and again when the server stops answering.
const POINTER = 'https://github.com/KSTRLAI/KSTRL/releases/download/kestrel-server/server.json';
let hostedCheck = null;
async function hosted() {
  if (hostedCheck) return hostedCheck;
  hostedCheck = (async () => {
    try {
      const r = await fetch(process.env.KESTREL_SERVER_POINTER || POINTER, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000), cache: 'no-store' });
      if (!r.ok) return settings.load().hostedURL || null;
      const j = await r.json();
      const raw = String(j && j.url || '').trim();
      // https only — the server carries people's chats, so a plain-http or odd address is never accepted.
      if (!/^https:\/\/[^\s/?#]+/i.test(raw)) return settings.load().hostedURL || null;
      const url = oai.normalizeBase(raw);
      if (url !== settings.load().hostedURL) { settings.update({ hostedURL: url }); notify(); }
      return url;
    } catch { return settings.load().hostedURL || null; }
  })().finally(() => { hostedCheck = null; });
  return hostedCheck;
}

// The server stopped answering: if it was the shared one, look up its address again. True when it moved.
async function rehost() {
  const before = settings.getUnsloth();
  if (!before.hosted) return false;
  const now = await hosted();
  return !!now && now !== before.url;
}

// ---- Finding Launch by itself ----
// Launch writes its addresses to <Launch folder>/server.json while its server runs; else try its default port.
// A server counts as Launch when /health answers {"ok": true, "launch": "<version>"}.
async function discover() {
  const path = require('node:path');
  const fs = require('node:fs');
  const os = require('node:os');
  const dir = process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Launch')
    : path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'Launch');
  const urls = [];
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'server.json'), 'utf8'));
    if (j.local) urls.push(j.local);
    if (j.public) urls.push(j.public);
  } catch {}
  urls.push('http://127.0.0.1:8000/v1');
  for (const u of [...new Set(urls)]) {
    try {
      const r = await fetch(oai.normalizeBase(u).replace(/\/v1$/, '') + '/health', { signal: AbortSignal.timeout(2500) });
      const j = r.ok ? await r.json() : {};
      if (j.ok === true && j.launch) return oai.normalizeBase(u);
    } catch {}
  }
  return null;
}

// At startup: pick up the shared server's address (nothing to install — no Launch needed on this PC).
// From Settings → Find Launch (force): connect to a Launch running on this PC instead.
async function autoConnect(force = false) {
  const s = settings.load();
  if (s.provider !== 'unsloth' && !force) return null;
  if (!force) {
    const shared = await hosted();
    if (settings.getUnsloth().url) return settings.getUnsloth().url;
    if (shared) return shared;
  }
  const url = await discover();
  if (url && (force || !settings.getUnsloth().url)) {
    settings.update({ unslothURL: url, ...(force ? { provider: 'unsloth' } : {}) });
    notify();
    if (!settings.getUnsloth().key) await ensureKey();
  }
  return url;
}

// ---- Kestrel Code's own sign-up / log-in screen ----
//   POST {api}/v1/kstrl/auth/signup  { name, email, password, install_id } → { key, name, email, plan }
//   POST {api}/v1/kstrl/auth/login   { email, password, install_id }       → { key, name, email, plan }
// The password goes straight to the API over the network and is never stored by Kestrel Code; only the returned key is (encrypted).
// Usernames: 3 to 20 letters, digits, dots, dashes or underscores, starting with a letter or digit.
const USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{2,19}$/;
const validUsername = (u) => typeof u === 'string' && USERNAME_RE.test(u.trim());

async function account(kind, { name = '', email = '', password = '', url = '' } = {}) {
  const s = settings.load();
  email = String(email).trim();
  name = String(name).trim();
  if (kind === 'signup' && !validUsername(name)) return { ok: false, error: 'Pick a username: 3 to 20 letters, numbers, dots, dashes or underscores.' };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: 'Enter a valid email address.' };
  if (!password) return { ok: false, error: 'Enter your password.' };
  if (kind === 'signup' && String(password).length < 8) return { ok: false, error: 'Use a password with at least 8 characters.' };
  const typed = String(url || '').trim();
  let apiUrl = typed || settings.getUnsloth().url;
  let found = false;
  // Kestrel connects by itself: give the search up to about 20 seconds before saying anything.
  for (let i = 0; !apiUrl && i < 8; i++) {
    apiUrl = await require('./locator.cjs').locate().catch(() => null) || settings.getUnsloth().url || '';
    if (!apiUrl) await new Promise((r) => setTimeout(r, 2500));
  }
  if (!apiUrl) return { ok: false, error: 'Couldn\'t connect. Check your internet connection and try again.' };
  let base;
  try { base = oai.normalizeBase(apiUrl); } catch { return { ok: false, error: 'That server address isn\'t valid.' }; }
  let installId = s.installId;
  if (!installId) { installId = crypto.randomUUID(); settings.update({ installId }); }
  let res;
  try {
    res = await fetch(`${base}/kstrl/auth/${kind === 'signup' ? 'signup' : 'login'}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ name: String(name).trim().slice(0, 80), email, password: String(password), install_id: installId }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    // The shared server may have moved: look its address up again and retry once.
    if (!typed && !account.retried && await require('./locator.cjs').lost()) {
      account.retried = true;
      try { return await account(kind, { name, email, password }); } finally { account.retried = false; }
    }
    return { ok: false, error: 'Couldn\'t connect. Check your internet connection and try again in a minute.' };
  }
  let j = null;
  try { j = await res.json(); } catch {}
  if (!res.ok) {
    if (res.status === 404 || res.status === 405) return { ok: false, error: 'Signing in isn\'t available right now. Try again in a few minutes.' };
    return { ok: false, error: (j && j.error && (j.error.message || j.error)) || `Server error (${res.status})`, code: j && j.error && j.error.code };
  }
  if (!j || typeof j.key !== 'string' || !j.key.trim()) return { ok: false, error: 'The server didn\'t send a key.' };
  const prevEmail = String(s.lastEmail || '').toLowerCase();
  const sameUser = prevEmail && prevEmail === String(j.email || email).toLowerCase();
  const username = kind === 'signup' ? name : validUsername(j.name) ? String(j.name).trim() : sameUser ? (s.username || '') : '';
  settings.update({
    username,
    lastEmail: String(j.email || email),
    provider: 'unsloth',
    unslothKey: j.key.trim(),
    // Remember an address the user typed or a Launch found on this PC; the shared server's address keeps following its published file.
    ...((typed || found) && settings.load().unslothURL !== apiUrl ? { unslothURL: apiUrl } : {}),
    account: { name: String(j.name || name || ''), email: String(j.email || email), plan: j.plan === 'max' ? 'max' : 'free', usage: null, source: 'login', auto: false, fetchedAt: 0 },
  });
  await refresh();
  notify();
  return { ok: true, account: settings.load().account };
}

function logout() {
  pending = null;
  const { url, key } = settings.getUnsloth();
  const acct = settings.load().account;
  if (url && key && acct && !acct.auto) { // end the session on the server too (best effort)
    try { fetch(`${oai.normalizeBase(url)}/kstrl/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000) }).catch(() => {}); } catch {}
  }
  settings.update({ unslothKey: '', account: null, username: '' });
  notify();
  setTimeout(() => refresh().catch(() => {}), 500); // carry on without a key, as this install
  return true;
}

// Testing: a built-in test account, no details needed. It has no key: chats use this install's free access to the server.
function testAccount() {
  pending = null;
  settings.update({ unslothKey: '', username: 'tester', account: { name: 'tester', email: 'test@kestrel.local', plan: 'free', usage: null, source: 'test', test: true, auto: false, fetchedAt: 0 } });
  notify();
  refresh().catch(() => {});
  return { ok: true, account: settings.load().account };
}

// Sets the account's username here, and on the server when it supports that (Launch 0.9.12 and newer).
async function setUsername(raw) {
  const u = String(raw || '').trim();
  if (!validUsername(u)) return { ok: false, error: 'Use 3 to 20 letters, numbers, dots, dashes or underscores.' };
  const acct = settings.load().account;
  settings.update({ username: u, ...(acct ? { account: { ...acct, name: u } } : {}) });
  notify();
  const { url, key } = settings.getUnsloth();
  if (url && key) {
    try { await fetch(`${oai.normalizeBase(url)}/kstrl/account`, { method: 'POST', headers: { ...oai.headers(key), 'content-type': 'application/json' }, body: JSON.stringify({ name: u }), signal: AbortSignal.timeout(10000) }); } catch {}
  }
  return { ok: true, username: u };
}

// The account's own API keys (Settings → API): asked of the Kestrel server with the account's key.
async function api(method, p, body) {
  const { url, key } = settings.getUnsloth();
  if (!url) throw new Error('Still connecting. Try again in a moment.');
  if (!key || !settings.load().account || settings.load().account.auto) throw new Error('Log in to a Kestrel Code account to use the API.');
  const res = await fetch(`${oai.normalizeBase(url)}/kstrl/api${p}`, {
    method, headers: { ...oai.headers(key), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000),
  });
  const j = await res.json().catch(() => ({}));
  if (res.status === 404 && !j.error) throw new Error('The API isn’t available on this server yet (it needs Kestrel Server 0.9.9 or newer).');
  if (!res.ok) throw new Error(j.error?.message || `Server error ${res.status}`);
  return { ...j, base: oai.normalizeBase(url) };
}

module.exports = { api, testAccount, setUsername, validUsername, init, hosted, rehost, discover, autoConnect, login, handleUrl, refresh, logout, ensureKey, signup: (a) => account('signup', a), signin: (a) => account('login', a), SITE };
