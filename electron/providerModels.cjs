// Another AI's API (OpenAI, xAI or Anthropic): load its models with their own names, so the model picker
// lists them by their own names instead of the Colossus names. Only the newest few of each are kept.
// Stored in settings.providerModels[provider] = { list: [{ id, name }], default, at }.
// The picked one is settings.providerModel[provider]; settings.backendFor sends it to the provider.
const settings = require('./settings.cjs');
const oai = require('./providers/openai-compat.cjs');

const PROVIDERS = ['openai', 'grok', 'anthropic'];

// "gpt-4.1-mini" → "GPT-4.1 mini", "o3-pro" → "o3 pro", "grok-code-fast-1" → "Grok Code Fast 1".
function prettyOpenAI(id) {
  const s = id.replace(/^chatgpt-/, 'ChatGPT-').replace(/^gpt-/, 'GPT-');
  const [head, ...rest] = s.split('-');
  return [head, ...rest].join(' ').replace(/^(GPT|ChatGPT) (\d[\w.]*)/, '$1-$2');
}
function prettyGrok(id) {
  return id.split('-').map((w) => (/^\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
}

// OpenAI lists every model it has (images, audio, embeddings…): keep the ones that chat.
const OPENAI_CHAT = (m) => /^(gpt-|o\d|chatgpt)/.test(m) && !/audio|realtime|image|search|transcribe|tts|embedding|instruct|moderation|-\d{4}-\d{2}-\d{2}$/.test(m);
const GROK_CHAT = (m) => !/image|imagine|vision-beta|embed/.test(m);

// Only a provider's newest few models: what most people pick, and a short model menu.
const NEWEST = 5;
// Newest first: by the date the API gives; without one, by the version number in the name.
const newest = (list) => [...list].sort((a, b) => (b.created || 0) - (a.created || 0) || b.id.localeCompare(a.id, undefined, { numeric: true })).slice(0, NEWEST);

async function fetchList(provider, signal) {
  if (provider === 'anthropic') {
    const key = settings.getApiKey();
    if (!key) return null;
    const Anthropic = require('@anthropic-ai/sdk').default;
    const client = new Anthropic({ apiKey: key, baseURL: settings.load().baseURL || process.env.KSTRL_BASE_URL || undefined, maxRetries: 1 });
    const all = [];
    for await (const m of client.models.list({ limit: 100 }, { signal })) all.push({ id: m.id, name: m.display_name || m.id, created: Date.parse(m.created_at || '') / 1000 || 0 });
    const list = newest(all).map(({ id, name }) => ({ id, name }));
    return { list, default: list[0]?.id || null };
  }
  const o = settings.getOpenAIFor(provider);
  if (!o.key) return null;
  let models;
  try { models = await oai.listModels({ baseURL: o.url, apiKey: o.key, signal, withDates: true }); }
  catch (e) {
    if (e instanceof oai.ProviderError && (e.status === 401 || e.status === 403)) throw new Error(`${provider === 'grok' ? 'xAI' : 'OpenAI'} didn't accept this API key.`);
    throw e;
  }
  const keep = newest(models.filter((m) => (provider === 'openai' ? OPENAI_CHAT : GROK_CHAT)(m.id)));
  const pretty = provider === 'openai' ? prettyOpenAI : prettyGrok;
  const list = keep.map((m) => ({ id: m.id, name: pretty(m.id) }));
  const def = provider === 'grok' ? settings.publicView().grokDefault : null;
  return { list, default: list.some((m) => m.id === def) ? def : list[0]?.id || null };
}

let notify = () => {};
const running = new Map();

// Loads (or reloads) one provider's models. Returns { ok, count } or { ok: false, error }.
async function refresh(provider) {
  if (!PROVIDERS.includes(provider)) return { ok: false, error: 'Not a provider' };
  if (running.has(provider)) return running.get(provider);
  const p = (async () => {
    try {
      const r = await fetchList(provider, AbortSignal.timeout(20000));
      const all = { ...(settings.load().providerModels || {}) };
      if (!r) { delete all[provider]; settings.update({ providerModels: all }); notify(); return { ok: false, error: 'No API key' }; }
      all[provider] = { list: r.list, default: r.default, at: Date.now() };
      settings.update({ providerModels: all });
      notify();
      return { ok: true, count: r.list.length };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  })().finally(() => running.delete(provider));
  running.set(provider, p);
  return p;
}

// At startup and every few hours: the provider in use keeps a fresh list.
function init(onChange) {
  notify = onChange || (() => {});
  const tick = () => { const p = settings.load().provider; if (PROVIDERS.includes(p)) refresh(p).catch(() => {}); };
  setTimeout(tick, 3000);
  setInterval(tick, 6 * 60 * 60 * 1000);
}

module.exports = { init, refresh, PROVIDERS, prettyOpenAI, prettyGrok };
