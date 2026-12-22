const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { MODELS, MODES, PLANS, EXTRA_WEIGHTS } = require('./models.cjs');

const file = () => path.join(app.getPath('userData'), 'kstrl-settings.json');

// Built-in server connection, written at build time from GitHub Actions secrets
// (KSTRL_UNSLOTH_URL / KSTRL_UNSLOTH_KEY). Every installed copy connects with it
// automatically unless the user enters their own server in Settings.
let BUILTIN = {};
try { BUILTIN = JSON.parse(fs.readFileSync(path.join(__dirname, 'build-config.json'), 'utf8')) || {}; } catch {}

const DEFAULTS = {
  provider: 'unsloth', // 'unsloth' (any OpenAI-compatible server, e.g. Launch) | 'grok' (xAI) | 'anthropic'
  // OpenAI (api.openai.com)
  openaiKeyEnc: null,
  openaiModels: {}, // { [colossusId]: OpenAI model id } — empty = picked automatically
  // Grok (xAI)
  grokKeyEnc: null,
  grokModels: {}, // { [colossusId]: xAI model id }
  // Unsloth server
  unslothURL: '',
  knownLaunches: [], // Launches met before, with their internet address (see locator.cjs)
  unslothKeyEnc: null,
  unslothModels: {}, // { [colossusId]: serverModelId }
  // Anthropic API (optional alternative)
  apiKeyEnc: null,
  fastMode: false, // model menu → Enable fast mode: lightest effort for quicker replies
  hostedURL: '', // the shared Kestrel server's current address, read from the address file Launch publishes (not secret)
  baseURL: '',
  backendOverrides: {},
  // Kestrel
  model: 'colossus-3',
  effort: 'normal',
  mode: 'build', // build | plan | ask
  autoRunCommands: false,
  webAccess: 'ask', // ask | allow | off
  customInstructions: '',
  // Workspace / UI
  maxSteps: 60,
  authPrompted: false, // the Sign up screen was shown once on first launch
  contextWindow: -1, // tokens the compactor keeps every request inside: -1 = Auto (the model server's own limit), 0 = only the server's limit
  // Models
  enabledModels: null, // null = all
  // Workspace / UI
  recentFolders: [],
  lastFolder: null,
  reopenLastProject: true,
  fontSize: 14,
  uiScale: 100,
  minimap: true,
  tabAutocomplete: true,
  wordWrap: false,
  reduceTransparency: false,
  showTips: true,
  // Notifications
  systemNotifications: true,
  completionSound: false,
  trayIcon: false,
  autoUpdate: true,
  crashReports: false, // opt-in: send crash reports to the Kestrel API
  // Stats
  usage: {}, // { [colossusId]: { requests, inputTokens, outputTokens } }
  plan: 'free', // free | max (local fallback; a logged-in account's plan comes from the server)
  account: null, // { name, email, plan, usage: { used, limit, resetsAt }, source: 'server'|'link'|'auto', auto, fetchedAt, expired }
  skills: [], // custom skills { id, name, description, instructions }
  skillsOff: [], // ids of skills switched off
  installId: null, // random ID for automatic API keys (not secret)
  daily: null, // { date: 'YYYY-MM-DD', used, byModel: {}, byMode: {} }
  onboarded: false,
};

let cache = null;
const PICKABLE = MODELS.filter((m) => !m.hidden).map((m) => m.id);

// Reads the settings file, or its backup when the file is missing or damaged (e.g. cut off while an update closed the app).
function readSaved() {
  for (const f of [file(), file() + '.bak']) {
    try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j && typeof j === 'object') return j; } catch {}
  }
  return {};
}

function load() {
  if (cache) return cache;
  cache = { ...DEFAULTS, ...readSaved() };
  // Retired models move to the ones that took their place: Colossus 2.3 → 3; Colossus 2 and 2.1 → 2.2 (2.13.0);
  // Colossus 2.2 UC and the UltraCode effort that ran it are gone too (2.13.0): High effort instead.
  if (cache.model === 'colossus-2.3') cache.model = 'colossus-3';
  if (cache.model === 'colossus-2' || cache.model === 'colossus-2.1') cache.model = 'colossus-2.2';
  if (cache.model === 'colossus-2.2-uc') { cache.model = 'colossus-3'; cache.effort = 'high'; }
  if (cache.effort === 'ultracode') cache.effort = 'high';
  for (const a of cache.automations || []) if (a.model && a.model !== 'auto') a.model = 'auto'; // agents use the chat's model
  if (cache.lastManualModel && !PICKABLE.includes(cache.lastManualModel)) cache.lastManualModel = 'colossus-3';
  if (Array.isArray(cache.enabledModels)) cache.enabledModels = cache.enabledModels.filter((id) => PICKABLE.includes(id));
  // Colossus 2.2 arrived in 1.4.0: show it to people who customised their picker before then.
  // Colossus 4 arrived after 2.10.1: show it to people who customised their picker before then.
  if (!cache.has4) { if (Array.isArray(cache.enabledModels) && !cache.enabledModels.includes('colossus-4')) cache.enabledModels.push('colossus-4'); cache.has4 = true; }
  if (!cache.has22) { if (Array.isArray(cache.enabledModels) && !cache.enabledModels.includes('colossus-2.2')) cache.enabledModels.push('colossus-2.2'); cache.has22 = true; }
  // Colossus 4.1 arrived in 2.13.0, and the model toggles left Settings in 2.12.2: every model shows in the picker again.
  if (!cache.has41) { cache.enabledModels = null; cache.has41 = true; }
  // Agent mode became Build (and Plan) in 1.4.0.
  if (!MODES.some((m) => m.id === cache.mode)) cache.mode = 'build';
  for (const a of cache.automations || []) if (!MODES.some((m) => m.id === a.mode)) a.mode = 'build';
  if (Array.isArray(cache.enabledModels) && !cache.enabledModels.length) cache.enabledModels = null;
  if (!cache.installId) { cache.installId = require('node:crypto').randomUUID(); setTimeout(save, 0); }
  require('./providers/openai-compat.cjs').setInstallId(cache.installId);
  // 2.9: Flash effort is gone — fast mode does that job.
  if (cache.effort === 'flash') { cache.effort = 'normal'; cache.fastMode = true; }
  // 2.4: the context window follows the model server's real limit unless the user picked a size themselves.
  if (!cache.ctxAuto) { if (cache.contextWindow === 12000) cache.contextWindow = -1; cache.ctxAuto = true; }
  // macOS: keys sealed with the keychain move to this app's own key, so an update never locks them away (see seal).
  if (LOCAL_SEAL) {
    let moved = false;
    for (const k of SEALED) if (typeof cache[k] === 'string' && cache[k].startsWith('enc:')) { const v = unseal(cache[k]); if (v) { cache[k] = seal(v); moved = true; } }
    if (moved) { save(); try { fs.copyFileSync(file(), file() + '.bak'); } catch {} } // the backup must not hold keychain-only keys either
  }
  return cache;
}

// Written to a temporary file and then renamed over the old one, so the file is never half written.
// The previous good copy is kept as .bak.
let backedUp = false;
function save() {
  const f = file();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const data = JSON.stringify(cache, null, 2);
  if (!backedUp) { try { JSON.parse(fs.readFileSync(f, 'utf8')); fs.copyFileSync(f, f + '.bak'); } catch {} backedUp = true; }
  fs.writeFileSync(f + '.tmp', data);
  fs.renameSync(f + '.tmp', f);
}

// Keys are sealed with the system's secret store (Windows DPAPI, Linux keyring).
// macOS builds aren't signed with a developer certificate, so the keychain sees every update as a different app and
// can refuse the old key, which signs people out. There keys are sealed with a random key kept in this app's own
// data folder (readable by this user only) instead.
const crypto = require('node:crypto');
const LOCAL_SEAL = process.platform === 'darwin';
const SEALED = ['apiKeyEnc', 'unslothKeyEnc', 'grokKeyEnc', 'openaiKeyEnc'];
let localKeyCache = null;
function localKey() {
  if (localKeyCache) return localKeyCache;
  const f = path.join(app.getPath('userData'), '.kstrl-key');
  try { const k = Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'base64'); if (k.length === 32) return (localKeyCache = k); } catch {}
  const k = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, k.toString('base64'), { mode: 0o600 });
  return (localKeyCache = k);
}

function seal(value) {
  const v = (value || '').trim();
  if (!v) return null;
  if (LOCAL_SEAL) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', localKey(), iv);
    const ct = Buffer.concat([c.update(v, 'utf8'), c.final()]);
    return 'loc:' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
  }
  if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(v).toString('base64');
  return 'raw:' + Buffer.from(v).toString('base64');
}

function unseal(v) {
  if (!v) return null;
  try {
    if (v.startsWith('loc:')) {
      const b = Buffer.from(v.slice(4), 'base64');
      const d = crypto.createDecipheriv('aes-256-gcm', localKey(), b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    }
    if (v.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'));
    if (v.startsWith('raw:')) return Buffer.from(v.slice(4), 'base64').toString('utf8');
  } catch {}
  return null;
}

function update(patch) {
  load();
  const next = { ...patch };
  if ('apiKey' in next) { cache.apiKeyEnc = seal(next.apiKey); delete next.apiKey; }
  if ('unslothKey' in next) { cache.unslothKeyEnc = seal(next.unslothKey); delete next.unslothKey; }
  if ('grokKey' in next) { cache.grokKeyEnc = seal(next.grokKey); delete next.grokKey; }
  if ('openaiKey' in next) { cache.openaiKeyEnc = seal(next.openaiKey); delete next.openaiKey; }
  Object.assign(cache, next);
  save();
  return publicView();
}

function getApiKey() {
  load();
  return process.env.KSTRL_API_KEY || unseal(cache.apiKeyEnc) || process.env.ANTHROPIC_API_KEY || null;
}

// The Kestrel server (Launch, or any OpenAI-compatible server). In order: the user's own address,
// the shared server's address that Launch publishes (see auth.cjs → hosted), the address built into the app.
// The API key is always this install's or account's own — keys are never built in.
function getUnsloth() {
  load();
  const own = !!cache.unslothURL;
  return {
    url: process.env.KSTRL_UNSLOTH_URL || cache.unslothURL || cache.hostedURL || BUILTIN.unslothURL || '',
    key: process.env.KSTRL_UNSLOTH_KEY || unseal(cache.unslothKeyEnc) || '',
    builtin: !own && !!(cache.hostedURL || BUILTIN.unslothURL),
    hosted: !own && !process.env.KSTRL_UNSLOTH_URL && !!cache.hostedURL,
  };
}

// The OpenAI-style backend Kestrel chats with: the user's OpenAI-compatible server, or Grok (xAI).
const GROK_URL = 'https://api.x.ai/v1';
const GROK_DEFAULT = 'grok-code-fast-1';
function getOpenAIFor(provider) {
  load();
  if (provider === 'grok') return { url: GROK_URL, key: process.env.XAI_API_KEY || unseal(cache.grokKeyEnc) || '', grok: true };
  if (provider === 'openai') return { url: 'https://api.openai.com/v1', key: process.env.OPENAI_API_KEY || unseal(cache.openaiKeyEnc) || '', openai: true };
  return getUnsloth();
}
function getOpenAI() {
  load();
  if (cache.provider === 'grok') return { url: GROK_URL, key: process.env.XAI_API_KEY || unseal(cache.grokKeyEnc) || '', grok: true };
  if (cache.provider === 'openai') return { url: 'https://api.openai.com/v1', key: process.env.OPENAI_API_KEY || unseal(cache.openaiKeyEnc) || '', openai: true };
  return getUnsloth();
}

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function daily() {
  load();
  if (!cache.daily || cache.daily.date !== today()) cache.daily = { date: today(), used: 0, byModel: {}, byMode: {} };
  return cache.daily;
}

function usageView() {
  const d = daily();
  const acct = cache.account;
  // Logged in to a server that reports usage: its numbers are the truth.
  if (acct && acct.source === 'server' && acct.usage) {
    const plan = PLANS[acct.plan] || PLANS.free;
    const limit = acct.usage.limit || plan.daily;
    const used = Math.round(acct.usage.used * 10) / 10;
    const midnight = new Date(); midnight.setHours(24, 0, 0, 0);
    return { plan: plan.id, planName: plan.name, limit, used, left: Math.max(0, limit - used), percent: Math.min(100, (used / limit) * 100), resetsAt: acct.usage.resetsAt || midnight.getTime(), byModel: d.byModel, byMode: d.byMode, server: true };
  }
  const plan = PLANS[(acct && acct.plan) || cache.plan] || PLANS.free;
  const midnight = new Date(); midnight.setHours(24, 0, 0, 0);
  const used = Math.round(d.used * 10) / 10;
  return { plan: plan.id, planName: plan.name, limit: plan.daily, used, left: Math.max(0, plan.daily - used), percent: Math.min(100, (used / plan.daily) * 100), resetsAt: midnight.getTime(), byModel: d.byModel, byMode: d.byMode };
}

const hasUsageLeft = () => usageView().left > 0;

// Credits for one model call (see models.cjs for the formula).
function creditsFor(modelId, mode, { input = 0, output = 0 }) {
  const m = MODELS.find((x) => x.id === modelId);
  const w = MODES.find((x) => x.id === mode)?.weight ?? EXTRA_WEIGHTS[mode] ?? 1;
  return ((input + 3 * output) / 1000) * (m?.weight ?? 1) * w;
}

function recordUsage(modelId, { input = 0, output = 0 } = {}, mode = 'build') {
  load();
  const u = cache.usage[modelId] || { requests: 0, inputTokens: 0, outputTokens: 0 };
  cache.usage = { ...cache.usage, [modelId]: { requests: u.requests + 1, inputTokens: u.inputTokens + input, outputTokens: u.outputTokens + output } };
  const d = daily();
  const c = creditsFor(modelId, mode, { input, output });
  d.used += c;
  d.byModel[modelId] = (d.byModel[modelId] || 0) + c;
  d.byMode[mode] = (d.byMode[mode] || 0) + c;
  save();
}

function backendFor(modelId) {
  load();
  const m = MODELS.find((x) => x.id === modelId) || MODELS[MODELS.length - 1];
  const serverModel = cache.provider === 'grok' ? ((cache.grokModels || {})[m.id] || GROK_DEFAULT)
    : cache.provider === 'openai' ? ((cache.openaiModels || {})[m.id] || '') : (cache.unslothModels[m.id] || '');
  const out = { ...m, backend: cache.backendOverrides[m.id] || m.backend, serverModel };
  // Another AI's API with its models loaded: the model picked from its own list (see providerModels.cjs) runs everything.
  const p = cache.provider;
  const loaded = p && p !== 'unsloth' && cache.providerModels && cache.providerModels[p];
  if (loaded && loaded.list && loaded.list.length) {
    const want = (cache.providerModel || {})[p];
    const pick = loaded.list.find((x) => x.id === want) || loaded.list.find((x) => x.id === loaded.default) || loaded.list[0];
    if (p === 'anthropic') out.backend = pick.id; else out.serverModel = pick.id;
    out.providerName = pick.name;
  }
  return out;
}

function isConfigured() {
  load();
  if (cache.provider === 'anthropic') return !!getApiKey();
  if (cache.provider === 'grok' || cache.provider === 'openai') return !!getOpenAI().key;
  const u = getUnsloth();
  return !!u.url; // a server was found (or set): no key needed — Launch knows this install
}

// Where the server search stands (from locator.cjs): { status: 'searching' | 'connected', url, via, name }
let serverState = { status: 'searching' };
function setServerState(st) { serverState = st; }

function publicView() {
  load();
  const { apiKeyEnc, unslothKeyEnc, grokKeyEnc, openaiKeyEnc, daily: _d, mcpServers: _m, ...rest } = cache;
  const un = getUnsloth();
  return { ...rest, server: { status: serverState.status, via: serverState.via || null, name: serverState.name || null }, hasApiKey: !!getApiKey(), hasUnslothKey: !!unseal(cache.unslothKeyEnc), hasGrokKey: !!unseal(cache.grokKeyEnc), hasOpenaiKey: !!unseal(cache.openaiKeyEnc), grokDefault: GROK_DEFAULT, builtinServer: !!(BUILTIN.unslothURL || cache.hostedURL), usingBuiltinServer: un.builtin, usingHostedServer: un.hosted, configured: isConfigured(), usageToday: usageView(), loggedIn: !!((unseal(cache.unslothKeyEnc) || (cache.account && cache.account.test)) && cache.account && !cache.account.expired && !cache.account.auto), testAccount: !!(cache.account && cache.account.test), username: cache.username || '', autoKey: !!(cache.account && cache.account.auto), userName: require('node:os').userInfo().username };
}

function addRecent(folder) {
  load();
  cache.recentFolders = [folder, ...cache.recentFolders.filter((f) => f !== folder)].slice(0, 30);
  if ((cache.hiddenProjects || []).includes(folder)) cache.hiddenProjects = cache.hiddenProjects.filter((f) => f !== folder); // opened again: show it again
  cache.lastFolder = folder;
  save();
}

module.exports = { getOpenAIFor, setServerState, seal, unseal, load, update, getApiKey, getUnsloth, getOpenAI, backendFor, publicView, addRecent, isConfigured, recordUsage, hasUsageLeft, usageView };
