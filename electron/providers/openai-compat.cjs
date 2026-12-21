// OpenAI-compatible streaming client (Unsloth server, llama.cpp, vLLM, Ollama, LM Studio…).
// Streams text, reasoning and tool calls; splits <think>…</think> blocks out of the content.

class ProviderError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function normalizeBase(url) {
  let u = String(url || '').trim().replace(/\/+$/, '');
  if (!u) throw new ProviderError(0, 'Still connecting. Try again in a moment.');
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  u = u.replace(/\/chat\/completions$/, '');
  if (!/\/v\d+$/.test(u)) u += '/v1';
  return u;
}

let installId = null; // set by settings: Command connects to Launch without a key, identified by its install
function setInstallId(id) { installId = id || null; }
function headers(apiKey) {
  const h = { 'content-type': 'application/json', accept: 'text/event-stream, application/json' };
  if (apiKey) h.authorization = `Bearer ${apiKey}`;
  else if (installId) h['x-kestrel-install'] = installId;
  return h;
}

// withDates: [{ id, created }] (created in unix seconds when the API gives it, else 0) instead of ids.
async function listModels({ baseURL, apiKey, signal, withDates = false }) {
  const base = normalizeBase(baseURL);
  let res;
  try { res = await fetch(`${base}/models`, { headers: headers(apiKey), signal }); }
  catch (e) { throw new ProviderError(0, `Could not reach ${base} (${e.cause?.code || e.message}).`); }
  if (res.status === 401 || res.status === 403) {
    // Is it really a Command Server answering? It has /health → {"ok": true, …}; another app on the same port won't know its keys.
    let launch = false;
    try { const h = await fetch(base.replace(/\/v1$/, '') + '/health', { signal: AbortSignal.timeout(4000) }); launch = h.ok && (await h.json()).ok === true; } catch {}
    throw new ProviderError(res.status, launch
      ? `The Command Server at ${base} doesn't accept this API key. Check you copied the whole key (it starts with sk-kestrel-), or create a new one on its API Keys page — it may have been revoked.`
      : `The server at ${base} rejected this API key.`);
  }
  if (!res.ok) throw new ProviderError(res.status, `Server answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const j = await res.json();
  const list = Array.isArray(j) ? j : j.data || j.models || [];
  if (withDates) return list.map((m) => (typeof m === 'string' ? { id: m, created: 0 } : { id: m.id || m.name || m.model, created: Number(m.created) || 0 })).filter((m) => m.id);
  return list.map((m) => (typeof m === 'string' ? m : m.id || m.name || m.model)).filter(Boolean);
}

// Splits streamed content into visible text and <think> reasoning, across chunk boundaries.
function thinkSplitter(onText, onThinking) {
  let inThink = false;
  let carry = '';
  return (chunk) => {
    let s = carry + chunk;
    carry = '';
    while (s) {
      const tag = inThink ? '</think>' : '<think>';
      const i = s.indexOf(tag);
      if (i === -1) {
        // keep a possible partial tag for the next chunk
        let keep = 0;
        for (let k = Math.min(tag.length - 1, s.length); k > 0; k--) if (tag.startsWith(s.slice(-k))) { keep = k; break; }
        const out = s.slice(0, s.length - keep);
        carry = s.slice(s.length - keep);
        if (out) (inThink ? onThinking : onText)(out);
        return;
      }
      const out = s.slice(0, i);
      if (out) (inThink ? onThinking : onText)(out);
      inThink = !inThink;
      s = s.slice(i + tag.length);
    }
  };
}

async function streamChat({ baseURL, apiKey, body, signal, onText, onThinking, onToolStart, extraHeaders }) {
  const base = normalizeBase(baseURL);
  let res;
  try {
    res = await fetch(`${base}/chat/completions`, { method: 'POST', headers: { ...headers(apiKey), ...(extraHeaders || {}) }, body: JSON.stringify({ ...body, stream: true }), signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ProviderError(0, `Could not reach the Unsloth server at ${base} (${e.cause?.code || e.message}).`);
  }
  if (!res.ok && res.status === 400 && body.stream_options) {
    // Older servers reject stream_options — retry once without it.
    const t = await res.clone().text().catch(() => '');
    if (/stream_options|include_usage/i.test(t)) {
      const { stream_options, ...rest } = body;
      return streamChat({ baseURL, apiKey, body: rest, signal, onText, onThinking, onToolStart, extraHeaders });
    }
  }
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    let msg = t;
    let code = null;
    try { const j = JSON.parse(t); msg = j.error?.message || j.detail || j.message || t; code = j.error?.code || null; } catch {}
    throw Object.assign(new ProviderError(res.status, String(msg).slice(0, 500)), { code });
  }

  let text = '';
  let reasoning = '';
  const calls = [];
  let finish = null;
  let usage = null;
  const split = thinkSplitter((t) => { text += t; onText(t); }, (t) => { reasoning += t; onThinking(t); });

  const handle = (j) => {
    if (j.usage) usage = j.usage;
    const ch = j.choices && j.choices[0];
    if (!ch) return;
    const d = ch.delta || ch.message || {};
    const r = d.reasoning_content ?? d.reasoning;
    if (r) { reasoning += r; onThinking(r); }
    if (d.content) split(d.content);
    for (const tc of d.tool_calls || []) {
      const idx = tc.index ?? calls.length;
      if (!calls[idx]) calls[idx] = { id: '', name: '', args: '', announced: false };
      const c = calls[idx];
      if (tc.id) c.id = tc.id;
      if (tc.function?.name) c.name += tc.function.name;
      if (tc.function?.arguments) c.args += typeof tc.function.arguments === 'string' ? tc.function.arguments : JSON.stringify(tc.function.arguments);
      if (c.name && !c.announced) { c.announced = true; if (!c.id) c.id = `call_${Date.now().toString(36)}_${idx}`; onToolStart(c.id, c.name); }
    }
    if (ch.finish_reason) finish = ch.finish_reason;
  };

  const ctype = res.headers.get('content-type') || '';
  if (!ctype.includes('event-stream')) {
    // Server ignored stream:true — handle a single JSON body.
    handle(await res.json());
  } else {
    const decoder = new TextDecoder();
    let buf = '';
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        try { handle(JSON.parse(data)); } catch {}
      }
    }
  }
  split('');

  const toolCalls = calls.filter(Boolean).map((c, i) => ({ id: c.id || `call_${i}`, name: c.name, rawArgs: c.args || '{}' }));
  return { text, reasoning, toolCalls, finish, usage };
}

// The context length the server reports for a model (Launch, vLLM, LM Studio, OpenRouter, llama.cpp… each name it differently).
async function contextLength({ baseURL, apiKey, model, signal }) {
  const base = normalizeBase(baseURL);
  const pick = (o) => {
    for (const k of ['context_length', 'max_model_len', 'max_context_length', 'context_window', 'n_ctx', 'max_seq_len', 'loaded_context_length']) {
      const v = Number(o?.[k] ?? o?.meta?.[k] ?? o?.top_provider?.[k]);
      if (Number.isFinite(v) && v >= 1024) return v;
    }
    return null;
  };
  try {
    const h = await fetch(base.replace(/\/v1$/, '') + '/health', { signal: signal || AbortSignal.timeout(4000) });
    if (h.ok) { const j = await h.json().catch(() => ({})); if (j.launch && pick(j)) return pick(j); }
  } catch {}
  try {
    const r = await fetch(`${base}/models`, { headers: headers(apiKey), signal: signal || AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const j = await r.json();
    const list = Array.isArray(j) ? j : j.data || j.models || [];
    const m = list.find((x) => x.id === model) || (list.length === 1 ? list[0] : null);
    return m ? pick(m) : null;
  } catch { return null; }
}

// Did the server reject the request for being longer than the model's context?
function isOverflow(err) {
  const m = String(err?.message || '');
  return (err?.status === 400 || err?.status === 413 || err?.code === 'context_length_exceeded') &&
    /context[_ ]length|context[_ ]window|maximum context|\d+[- ]token context|too many tokens|prompt is too long|input is too long|exceeds? the (model'?s )?(context|maximum)|reduce the length|token limit|n_ctx|longer than the model/i.test(m);
}

module.exports = { streamChat, listModels, contextLength, isOverflow, normalizeBase, ProviderError, headers, setInstallId };
