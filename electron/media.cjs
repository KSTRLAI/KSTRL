// Image and Video studios: generate with OpenAI (GPT Image, Sora 2) or xAI (Grok images), keep everything on disk.
//
// Files live in <userData>/media with an index.json; the renderer shows them through the supermedia:// protocol.
// Videos are jobs: create → poll every few seconds (progress %) → download the MP4 and its thumbnail.
const { app, shell, dialog, clipboard, nativeImage, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const settings = require('./settings.cjs');

const IMAGE_MODELS = [
  { id: 'gpt-image-1', name: 'GPT Image', provider: 'openai', d: 'OpenAI’s best image model — great text and detail', sizes: true },
  { id: 'gpt-image-1-mini', name: 'GPT Image Mini', provider: 'openai', d: 'Faster and cheaper', sizes: true },
  { id: 'grok-2-image', name: 'Grok Imagine', provider: 'grok', d: 'xAI’s image model', sizes: false },
];
const VIDEO_MODELS = [
  { id: 'sora-2', name: 'Sora 2', provider: 'openai', d: 'Fast, with sound' },
  { id: 'sora-2-pro', name: 'Sora 2 Pro', provider: 'openai', d: 'Highest quality, slower' },
];
const IMAGE_SIZES = { square: '1024x1024', portrait: '1024x1536', landscape: '1536x1024' };
const VIDEO_SIZES = { landscape: '1280x720', portrait: '720x1280' };

const dir = () => { const d = path.join(app.getPath('userData'), 'media'); fs.mkdirSync(d, { recursive: true }); return d; };
const indexFile = () => path.join(dir(), 'index.json');
let items = null;
let sendFn = () => {};
const polling = new Set();

function load() {
  if (items) return items;
  try { items = JSON.parse(fs.readFileSync(indexFile(), 'utf8')); if (!Array.isArray(items)) items = []; } catch { items = []; }
  return items;
}
function save() {
  const tmp = indexFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(items, null, 1));
  fs.renameSync(tmp, indexFile());
}
const view = (it) => ({ ...it, url: it.file ? `supermedia://m/${encodeURIComponent(it.file)}` : null, thumbUrl: it.thumb ? `supermedia://m/${encodeURIComponent(it.thumb)}` : null });
function changed() { save(); sendFn('media:changed', state()); }
function patch(id, p) { const it = load().find((x) => x.id === id); if (it) Object.assign(it, p); changed(); return it; }

function state() {
  return {
    items: load().map(view),
    providers: { openai: !!settings.mediaKey('openai').key, grok: !!settings.mediaKey('grok').key },
    imageModels: IMAGE_MODELS, videoModels: VIDEO_MODELS,
  };
}

const newId = () => Date.now().toString(36) + crypto.randomBytes(3).toString('hex');

function friendly(status, body, provider) {
  let msg = '';
  try { const j = JSON.parse(body); msg = j.error?.message || j.error || j.message || ''; } catch { msg = String(body || '').slice(0, 300); }
  const who = provider === 'grok' ? 'xAI' : 'OpenAI';
  if (status === 401) return `${who} rejected the API key. Check it in Settings → Models → ${provider === 'grok' ? 'Grok' : 'OpenAI'}.`;
  if (status === 403 && /verif/i.test(msg)) return `${who} needs your organization verified before it can use this model. ${msg}`;
  if (status === 429) return `${who} says you’re over your rate limit or out of credit. ${msg}`;
  return msg ? `${who}: ${msg}` : `${who} returned an error (${status}).`;
}

async function call(provider, pathname, init = {}) {
  const { url, key } = settings.mediaKey(provider);
  if (!key) throw new Error(provider === 'grok' ? 'Add your Grok (xAI) API key in Settings → Models to create images with Grok.' : 'Add your OpenAI API key in Settings → Models to use the studio.');
  let res;
  try {
    res = await fetch(url.replace(/\/+$/, '') + pathname, { ...init, headers: { Authorization: `Bearer ${key}`, ...(init.headers || {}) }, signal: AbortSignal.timeout(init.timeout || 300000) });
  } catch (e) { throw new Error(`Couldn’t reach ${provider === 'grok' ? 'xAI' : 'OpenAI'} (${e.cause?.code || e.message}).`); }
  if (!res.ok) throw new Error(friendly(res.status, await res.text().catch(() => ''), provider));
  return res;
}

// ---------- images ----------
async function image(opts = {}) {
  const prompt = String(opts.prompt || '').trim();
  if (!prompt) throw new Error('Describe the image first.');
  const model = IMAGE_MODELS.find((m) => m.id === opts.model) || IMAGE_MODELS[0];
  const n = Math.max(1, Math.min(4, Number(opts.n) || 1));
  const aspect = IMAGE_SIZES[opts.aspect] ? opts.aspect : 'square';
  const batch = newId();
  const created = [];
  for (let i = 0; i < n; i++) {
    const it = { id: newId() + i, batch, kind: 'image', prompt, display: opts.display || prompt, model: model.id, modelName: model.name, provider: model.provider, aspect: model.sizes ? aspect : 'square', status: 'running', createdAt: Date.now() };
    load().unshift(it); created.push(it);
  }
  changed();
  (async () => {
    try {
      const body = { model: model.id, prompt, n };
      if (model.provider === 'openai') { body.size = IMAGE_SIZES[aspect]; body.quality = opts.quality || 'auto'; }
      else body.response_format = 'b64_json';
      const res = await call(model.provider, '/images/generations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await res.json();
      const data = Array.isArray(j.data) ? j.data : [];
      for (let i = 0; i < created.length; i++) {
        const d = data[i];
        if (!d) { patch(created[i].id, { status: 'failed', error: 'No image came back for this one.' }); continue; }
        let buf;
        if (d.b64_json) buf = Buffer.from(d.b64_json, 'base64');
        else if (d.url) buf = Buffer.from(await (await fetch(d.url, { signal: AbortSignal.timeout(120000) })).arrayBuffer());
        else { patch(created[i].id, { status: 'failed', error: 'No image came back for this one.' }); continue; }
        const ext = buf[0] === 0xff ? 'jpg' : buf[0] === 0x52 ? 'webp' : 'png';
        const file = `${created[i].id}.${ext}`;
        fs.writeFileSync(path.join(dir(), file), buf);
        let w = 0, h = 0;
        try { const s = nativeImage.createFromBuffer(buf).getSize(); w = s.width; h = s.height; } catch {}
        patch(created[i].id, { status: 'done', file, width: w, height: h, revised: d.revised_prompt || undefined, doneAt: Date.now() });
      }
    } catch (e) {
      for (const it of created) patch(it.id, { status: 'failed', error: String(e.message || e) });
    }
  })();
  return created.map((x) => x.id);
}

// ---------- video ----------
async function video(opts = {}) {
  const prompt = String(opts.prompt || '').trim();
  if (!prompt) throw new Error('Describe the video first.');
  const model = VIDEO_MODELS.find((m) => m.id === opts.model) || VIDEO_MODELS[0];
  const seconds = ['4', '8', '12'].includes(String(opts.seconds)) ? String(opts.seconds) : '4';
  const aspect = VIDEO_SIZES[opts.aspect] ? opts.aspect : 'landscape';
  const it = { id: newId(), kind: 'video', prompt, display: opts.display || prompt, model: model.id, modelName: model.name, provider: 'openai', aspect, seconds, status: 'queued', progress: 0, createdAt: Date.now() };
  load().unshift(it); changed();
  (async () => {
    try {
      const form = new FormData();
      form.append('model', model.id); form.append('prompt', prompt); form.append('seconds', seconds); form.append('size', VIDEO_SIZES[aspect]);
      const res = await call('openai', '/videos', { method: 'POST', body: form, timeout: 60000 });
      const j = await res.json();
      if (!j.id) throw new Error('OpenAI didn’t start the video.');
      patch(it.id, { jobId: j.id, status: j.status === 'in_progress' ? 'running' : 'queued', progress: j.progress || 0 });
      poll(it.id);
    } catch (e) { patch(it.id, { status: 'failed', error: String(e.message || e) }); }
  })();
  return it.id;
}

function poll(id) {
  if (polling.has(id)) return;
  polling.add(id);
  const tick = async () => {
    const it = load().find((x) => x.id === id);
    if (!it || !it.jobId || !['queued', 'running'].includes(it.status)) { polling.delete(id); return; }
    if (Date.now() - it.createdAt > 45 * 60 * 1000) { patch(id, { status: 'failed', error: 'The video took too long and was given up on.' }); polling.delete(id); return; }
    try {
      const j = await (await call('openai', `/videos/${encodeURIComponent(it.jobId)}`, { timeout: 30000 })).json();
      if (j.status === 'failed') { patch(id, { status: 'failed', error: j.error?.message ? `OpenAI: ${j.error.message}` : 'OpenAI couldn’t make this video.' }); polling.delete(id); return; }
      if (j.status === 'completed') {
        patch(id, { status: 'running', progress: 100, downloading: true });
        const mp4 = Buffer.from(await (await call('openai', `/videos/${encodeURIComponent(it.jobId)}/content`, { timeout: 600000 })).arrayBuffer());
        const file = `${id}.mp4`;
        fs.writeFileSync(path.join(dir(), file), mp4);
        let thumb;
        try {
          const t = Buffer.from(await (await call('openai', `/videos/${encodeURIComponent(it.jobId)}/content?variant=thumbnail`, { timeout: 60000 })).arrayBuffer());
          thumb = `${id}-thumb.${t[0] === 0xff ? 'jpg' : t[0] === 0x89 ? 'png' : 'webp'}`;
          fs.writeFileSync(path.join(dir(), thumb), t);
        } catch {}
        patch(id, { status: 'done', file, thumb, downloading: false, doneAt: Date.now() });
        polling.delete(id); return;
      }
      patch(id, { status: j.status === 'queued' ? 'queued' : 'running', progress: Math.round(j.progress || 0) });
    } catch (e) {
      // Network hiccups: keep trying; a rejected key or a missing job ends it.
      if (/rejected|not found|No such|404/i.test(e.message)) { patch(id, { status: 'failed', error: e.message }); polling.delete(id); return; }
    }
    setTimeout(tick, 5000);
  };
  setTimeout(tick, 1500);
}

// ---------- library actions ----------
const find = (id) => { const it = load().find((x) => x.id === id); if (!it) throw new Error('That item is gone.'); return it; };
const fileOf = (it) => path.join(dir(), it.file);

function remove(id) {
  const it = load().find((x) => x.id === id);
  if (!it) return state();
  for (const f of [it.file, it.thumb]) if (f) { try { fs.unlinkSync(path.join(dir(), f)); } catch {} }
  items = load().filter((x) => x.id !== id);
  changed();
  return state();
}

async function saveAs(id) {
  const it = find(id);
  if (!it.file) throw new Error('It isn’t ready yet.');
  const ext = path.extname(it.file);
  const base = (it.display || it.prompt).replace(/[^\w\- ]+/g, '').trim().slice(0, 48).replace(/\s+/g, '-') || it.kind;
  const r = await dialog.showSaveDialog(BrowserWindow.getFocusedWindow(), { defaultPath: path.join(app.getPath(it.kind === 'video' ? 'videos' : 'pictures'), base + ext), filters: [{ name: it.kind === 'video' ? 'Video' : 'Image', extensions: [ext.slice(1)] }] });
  if (r.canceled || !r.filePath) return false;
  fs.copyFileSync(fileOf(it), r.filePath);
  return r.filePath;
}

function reveal(id) { const it = find(id); if (it.file) shell.showItemInFolder(fileOf(it)); return true; }
function copy(id) {
  const it = find(id);
  if (it.kind !== 'image' || !it.file) throw new Error('Only finished images can be copied.');
  clipboard.writeImage(nativeImage.createFromPath(fileOf(it)));
  return true;
}
// For "Use in SuperChat": the image as base64 for the chat composer.
function dataOf(id) {
  const it = find(id);
  if (it.kind !== 'image' || !it.file) throw new Error('Only finished images can go to chat.');
  const buf = fs.readFileSync(fileOf(it));
  const type = it.file.endsWith('.jpg') ? 'image/jpeg' : it.file.endsWith('.webp') ? 'image/webp' : 'image/png';
  return { name: (it.display || it.prompt).slice(0, 40), mediaType: type, data: buf.toString('base64') };
}

function retry(id) {
  const it = find(id);
  remove(id);
  return it.kind === 'video'
    ? video({ prompt: it.prompt, display: it.display, model: it.model, seconds: it.seconds, aspect: it.aspect })
    : image({ prompt: it.prompt, display: it.display, model: it.model, aspect: it.aspect, n: 1 });
}

// supermedia://m/<file> → the file, with Range support so videos can seek.
async function serve(req) {
  const name = decodeURIComponent(new URL(req.url).pathname.replace(/^\/+/, ''));
  if (!/^[\w.-]+$/.test(name)) return new Response('bad name', { status: 400 });
  const p = path.join(dir(), name);
  let st;
  try { st = fs.statSync(p); } catch { return new Response('not found', { status: 404 }); }
  const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4' }[path.extname(name)] || 'application/octet-stream';
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  if (m) {
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
    if (start >= st.size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${st.size}` } });
    return new Response(Readable.toWeb(fs.createReadStream(p, { start, end })), { status: 206, headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes' } });
  }
  return new Response(Readable.toWeb(fs.createReadStream(p)), { headers: { 'Content-Type': type, 'Content-Length': String(st.size), 'Accept-Ranges': 'bytes' } });
}

function init(send) {
  sendFn = send;
  // Pick up videos that were still rendering when the app closed; images that were mid-request are lost.
  let dirty = false;
  for (const it of load()) {
    if (it.kind === 'video' && it.jobId && ['queued', 'running'].includes(it.status)) poll(it.id);
    else if (['queued', 'running'].includes(it.status)) { it.status = 'failed'; it.error = 'Super was closed before this finished.'; dirty = true; }
  }
  if (dirty) save();
}

module.exports = { init, state, image, video, remove, saveAs, reveal, copy, dataOf, retry, serve };
