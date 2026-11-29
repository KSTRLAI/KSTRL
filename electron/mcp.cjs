// MCP client: plugins and custom MCP servers that give Kestrel extra tools (Canva, Gmail, GitHub, Notion…).
//
// Transports: Streamable HTTP (JSON or SSE responses, Mcp-Session-Id) and stdio (newline-delimited JSON-RPC).
// Auth: none, a bearer token / headers, a personal URL, or OAuth 2.1 — protected-resource and authorization-server
// discovery, dynamic client registration, PKCE, and a loopback redirect on 127.0.0.1. Tokens are stored encrypted.
//
// Servers live in settings.mcpServers: [{ id, name, plugin?, kind: 'http'|'stdio', url, command, args, env, enabled,
//   headersEnc, oauth: { clientId, clientSecretEnc, tokenEndpoint, accessEnc, refreshEnc, expiresAt } }]
const { shell, net } = require('electron');
const http = require('node:http');
const fsx = require('node:fs');
const pathx = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const settings = require('./settings.cjs');
const { CATALOG } = require('./plugins.cjs');

const PROTOCOL = '2025-06-18';
// Network requests go through Chromium's stack, like a browser: it uses the system proxy and the certificates
// Windows/macOS trust (antivirus and company networks add their own), which Node's built-in fetch ignores.
// If that fails outright, Node's fetch gets one try.
async function fetch(url, opts) {
  try { return await net.fetch(url, opts); }
  catch (e) { if (opts?.signal?.aborted) throw e; return globalThis.fetch(url, opts); }
}
// Built-in plugins that talk to a service's API directly instead of an MCP server.
const NATIVE = { vercel: () => require('./vercel.cjs') };
const CLIENT = { name: 'Kestrel Code', version: require('../package.json').version };
let sendFn = () => {};
const conns = new Map(); // id → { client, status, tools, error, at }

class AuthNeeded extends Error { constructor(meta) { super('Sign in to connect.'); this.meta = meta; } }

const servers = () => (settings.load().mcpServers || []).filter(Boolean);
const serverById = (id) => servers().find((s) => s.id === id);
function saveServer(id, patch) {
  const list = servers().map((s) => (s.id === id ? { ...s, ...patch } : s));
  settings.update({ mcpServers: list });
  return list.find((s) => s.id === id);
}
const slug = (s) => String(s || 'server').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 20) || 'server';

// ---------- Streamable HTTP ----------
class HttpClient {
  constructor(server) { this.server = server; this.nextId = 1; this.session = null; this.proto = null; }
  async headers() {
    const h = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
    if (this.session) h['Mcp-Session-Id'] = this.session;
    if (this.proto) h['MCP-Protocol-Version'] = this.proto;
    const s = serverById(this.server.id) || this.server;
    try { Object.assign(h, JSON.parse(settings.unseal(s.headersEnc) || '{}')); } catch {}
    const tok = await accessToken(s);
    if (tok) h.Authorization = `Bearer ${tok}`;
    return h;
  }
  async post(body, { expectReply = true, retried = false } = {}) {
    let res;
    try {
      res = await fetch(this.server.url, { method: 'POST', headers: await this.headers(), body: JSON.stringify(body), signal: AbortSignal.timeout(body.method === 'tools/call' ? 600000 : 30000) });
    } catch (e) { throw new Error(`Couldn’t reach ${hostOf(this.server.url)} (${e.cause?.code || e.message}).`); }
    if (res.status === 401) {
      const s = serverById(this.server.id) || this.server;
      if (!retried && s.oauth?.refreshEnc && (await refresh(s))) return this.post(body, { expectReply, retried: true });
      throw new AuthNeeded(parseResourceMeta(res.headers.get('www-authenticate')));
    }
    if (res.status === 404 && this.session && !retried) { this.session = null; await this.initialize(); return this.post(body, { expectReply, retried: true }); }
    const sid = res.headers.get('mcp-session-id');
    if (sid) this.session = sid;
    if (!res.ok && res.status !== 202) {
      const t = await res.text().catch(() => '');
      let m = t; try { const j = JSON.parse(t); m = j.error?.message || j.error_description || j.message || t; } catch {}
      throw new Error(`${hostOf(this.server.url)} answered ${res.status}${m ? `: ${String(m).slice(0, 300)}` : ''}`);
    }
    if (!expectReply) { try { await res.body?.cancel(); } catch {} return null; }
    const type = res.headers.get('content-type') || '';
    if (type.includes('text/event-stream')) return readSse(res, body.id);
    const j = await res.json();
    const msg = Array.isArray(j) ? j.find((m) => m.id === body.id) : j;
    return msg;
  }
  async request(method, params) {
    const id = this.nextId++;
    const msg = await this.post({ jsonrpc: '2.0', id, method, params });
    if (!msg) throw new Error(`No reply to ${method}.`);
    if (msg.error) throw new Error(msg.error.message || `MCP error ${msg.error.code}`);
    return msg.result;
  }
  notify(method, params) { return this.post({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }, { expectReply: false }).catch(() => {}); }
  async initialize() {
    const r = await this.request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: CLIENT });
    this.proto = r?.protocolVersion || PROTOCOL;
    await this.notify('notifications/initialized');
    return r;
  }
  close() {
    if (this.session) this.headers().then((h) => fetch(this.server.url, { method: 'DELETE', headers: h, signal: AbortSignal.timeout(5000) })).catch(() => {});
  }
}

async function readSse(res, id) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let data = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
        else if (line === '' && data.length) {
          let m = null;
          try { m = JSON.parse(data.join('\n')); } catch {}
          data = [];
          if (m && m.id === id && ('result' in m || 'error' in m)) { reader.cancel().catch(() => {}); return m; }
        }
      }
    }
  } finally { try { reader.releaseLock(); } catch {} }
  return null;
}

// ---------- built-in (native) ----------
class NativeClient {
  constructor(server) { this.server = server; this.mod = NATIVE[server.native](); }
  token() {
    const s = serverById(this.server.id) || this.server;
    try { return (JSON.parse(settings.unseal(s.headersEnc) || '{}').Authorization || '').replace(/^Bearer\s+/i, ''); } catch { return ''; }
  }
  async initialize() {
    const tok = this.token();
    if (!tok) throw new AuthNeeded(null);
    const who = await this.mod.verify(tok);
    return { serverInfo: { name: who } };
  }
  async request(method, params) {
    if (method === 'tools/list') return { tools: this.mod.TOOLS };
    if (method === 'tools/call') {
      try { return { content: [{ type: 'text', text: await this.mod.call(this.token(), params.name, params.arguments || {}, { root: require('./workspace.cjs').getRoot() }) }] }; }
      catch (e) { if (e.status === 401 || e.status === 403) throw new AuthNeeded(null); return { content: [{ type: 'text', text: String(e.message || e) }], isError: true }; }
    }
    throw new Error(`Unsupported: ${method}`);
  }
  close() {}
}

// ---------- stdio ----------
// Apps opened from the Dock or Start menu often don't get the PATH a terminal has, so npx/node aren't found.
// Add the usual Node.js install folders (and nvm/volta/fnm ones) so local plugins start anyway.
function withNodePath(env) {
  const home = require('node:os').homedir();
  const sep = process.platform === 'win32' ? ';' : ':';
  const extra = process.platform === 'win32'
    ? [pathx.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs'), pathx.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'nodejs'), pathx.join(process.env.APPDATA || pathx.join(home, 'AppData', 'Roaming'), 'npm'), pathx.join(process.env.LOCALAPPDATA || pathx.join(home, 'AppData', 'Local'), 'Volta', 'bin'), process.env.NVM_SYMLINK, process.env.NVM_HOME]
    : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', pathx.join(home, '.volta', 'bin'), pathx.join(home, '.local', 'bin'), pathx.join(home, '.fnm', 'aliases', 'default', 'bin')];
  try { // newest nvm version on macOS/Linux
    const nvm = pathx.join(home, '.nvm', 'versions', 'node');
    const v = fsx.readdirSync(nvm).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];
    if (v) extra.push(pathx.join(nvm, v, 'bin'));
  } catch {}
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  const have = String(env[key] || '').split(sep).filter(Boolean);
  env[key] = [...have, ...extra.filter((d) => d && !have.includes(d) && fsx.existsSync(d))].join(sep);
  return env;
}

class StdioClient {
  constructor(server) { this.server = server; this.nextId = 1; this.pending = new Map(); this.err = ''; }
  start() {
    const s = this.server;
    const env = withNodePath({ ...process.env, ...(s.env || {}) });
    try { Object.assign(env, JSON.parse(settings.unseal(s.envEnc) || '{}')); } catch {}
    this.proc = spawn(s.command, s.args || [], { env, shell: process.platform === 'win32', windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    this.proc.stdout.on('data', (d) => {
      out += d.toString('utf8');
      let i;
      while ((i = out.indexOf('\n')) >= 0) {
        const line = out.slice(0, i).trim();
        out = out.slice(i + 1);
        if (!line) continue;
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.id != null && this.pending.has(m.id) && ('result' in m || 'error' in m)) { const p = this.pending.get(m.id); this.pending.delete(m.id); p(m); }
        else if (m.method && m.id != null) this.write({ jsonrpc: '2.0', id: m.id, result: {} }); // ping and other requests
      }
    });
    this.proc.stderr.on('data', (d) => { this.err = (this.err + d.toString('utf8')).slice(-3000); });
    this.exited = new Promise((resolve) => this.proc.on('close', (code) => {
      for (const p of this.pending.values()) p({ error: { message: this.lastError(code) } });
      this.pending.clear();
      resolve(code);
    }));
    this.proc.on('error', (e) => { this.err += `\n${e.message}`; if (e.code === 'ENOENT') this.noNode = true; });
  }
  lastError(code) {
    const tail = this.err.trim().split('\n').slice(-3).join(' ').slice(0, 400);
    // Only when the command itself is missing — a server saying some *file* is "not found" is a different problem.
    if (/npx|node/.test(this.server.command) && (this.noNode || /'(npx|node)(\.cmd)?' is not recognized|(npx|node): (command )?not found|command not found: (npx|node)/i.test(this.err))) return 'Node.js isn’t installed (npx not found). Install it from nodejs.org, then reconnect.';
    return `The server stopped${code != null ? ` (exit ${code})` : ''}${tail ? `: ${tail}` : '.'}`;
  }
  write(obj) { try { this.proc.stdin.write(JSON.stringify(obj) + '\n'); } catch {} }
  request(method, params, timeout = method === 'tools/call' ? 600000 : 60000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error(`${this.server.name} didn’t answer ${method} in time.${this.err ? ' ' + this.lastError() : ''}`)); }, timeout);
      this.pending.set(id, (m) => { clearTimeout(t); if (m.error) reject(new Error(m.error.message || 'MCP error')); else resolve(m.result); });
      this.write({ jsonrpc: '2.0', id, method, params });
    });
  }
  notify(method, params) { this.write({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }); }
  async initialize() {
    this.start();
    const r = await this.request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: CLIENT }, 120000); // npx may download the server first
    this.notify('notifications/initialized');
    return r;
  }
  close() { try { this.proc?.kill(); } catch {} }
}

// ---------- OAuth ----------
const hostOf = (u) => { try { return new URL(u).host; } catch { return u; } };
function parseResourceMeta(h) { const m = /resource_metadata="([^"]+)"/i.exec(h || ''); return m ? m[1] : null; }
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function getJson(url) {
  try { const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) }); if (r.ok) return await r.json(); } catch {}
  return null;
}

async function discover(server, metaUrl) {
  const u = new URL(server.url);
  const path = u.pathname.replace(/\/$/, '');
  let prm = null;
  for (const c of [metaUrl, `${u.origin}/.well-known/oauth-protected-resource${path}`, `${u.origin}/.well-known/oauth-protected-resource`].filter(Boolean)) {
    prm = await getJson(c);
    if (prm?.authorization_servers?.length) break;
  }
  const issuer = new URL(prm?.authorization_servers?.[0] || u.origin);
  const ipath = issuer.pathname.replace(/\/$/, '');
  let as = null;
  for (const c of [`${issuer.origin}/.well-known/oauth-authorization-server${ipath}`, `${issuer.origin}/.well-known/oauth-authorization-server`, `${issuer.origin}/.well-known/openid-configuration${ipath}`, `${issuer.origin}/.well-known/openid-configuration`]) {
    as = await getJson(c);
    if (as?.authorization_endpoint && as?.token_endpoint) break;
    as = null;
  }
  if (!as) throw new Error(`${hostOf(server.url)} doesn’t say how to sign in (no OAuth metadata). It may need a token instead.`);
  return { as, scopes: prm?.scopes_supported || [], resource: prm?.resource || server.url };
}

// Opens the browser at the sign-in page and waits for the redirect back to 127.0.0.1.
async function signIn(id, metaUrl) {
  const server = serverById(id);
  if (!server || server.kind !== 'http') throw new Error('Only remote plugins use browser sign-in.');
  setConn(id, { status: 'signing_in', error: null });
  try {
    const { as, scopes, resource } = await discover(server, metaUrl);
    const state = b64url(crypto.randomBytes(16));
    const verifier = b64url(crypto.randomBytes(32));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    let resolveCode, rejectCode;
    const codeP = new Promise((res, rej) => { resolveCode = res; rejectCode = rej; });
    const srv = http.createServer((req, res) => {
      const q = new URL(req.url, 'http://127.0.0.1');
      if (q.pathname !== '/callback') { res.writeHead(404); res.end(); return; }
      const ok = q.searchParams.get('state') === state && q.searchParams.get('code');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><meta charset="utf-8"><title>Kestrel Code</title><body style="font-family:system-ui;background:#141414;color:#eee;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><h2>${ok ? `Connected to ${server.name}` : 'Sign-in didn’t finish'}</h2><p style="color:#999">${ok ? 'You can close this tab and go back to Kestrel Code.' : (q.searchParams.get('error_description') || q.searchParams.get('error') || 'Try again from Kestrel Code.')}</p></div></body>`);
      if (ok) resolveCode(q.searchParams.get('code'));
      else rejectCode(new Error(q.searchParams.get('error_description') || q.searchParams.get('error') || 'Sign-in was cancelled.'));
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const redirect = `http://127.0.0.1:${srv.address().port}/callback`;
    try {
      let clientId = server.oauth?.staticClientId;
      let clientSecret = null;
      if (!clientId) {
        if (!as.registration_endpoint) throw new Error(`${hostOf(server.url)} doesn’t allow new apps to register, so it can’t be connected this way.`);
        const reg = await fetch(as.registration_endpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, signal: AbortSignal.timeout(20000),
          body: JSON.stringify({ client_name: 'Kestrel Code', redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', ...(scopes.length ? { scope: scopes.join(' ') } : {}) }),
        });
        const rj = await reg.json().catch(() => ({}));
        if (!reg.ok || !rj.client_id) throw new Error(`Couldn’t register with ${hostOf(server.url)}: ${rj.error_description || rj.error || reg.status}`);
        clientId = rj.client_id; clientSecret = rj.client_secret || null;
      }
      const auth = new URL(as.authorization_endpoint);
      const p = { response_type: 'code', client_id: clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state, resource };
      if (scopes.length) p.scope = scopes.join(' ');
      for (const [k, v] of Object.entries(p)) auth.searchParams.set(k, v);
      if (process.env.KESTREL_OAUTH_FETCH) fetch(auth.toString()).catch(() => {}); // tests: follow the redirects without a browser
      else shell.openExternal(auth.toString());
      const code = await Promise.race([codeP, new Promise((_, rej) => setTimeout(() => rej(new Error('Sign-in timed out. Try again.')), 5 * 60 * 1000))]);
      const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: clientId, code_verifier: verifier, resource });
      if (clientSecret) form.set('client_secret', clientSecret);
      const tr = await fetch(as.token_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form, signal: AbortSignal.timeout(20000) });
      const tj = await tr.json().catch(() => ({}));
      if (!tr.ok || !tj.access_token) throw new Error(`Sign-in failed: ${tj.error_description || tj.error || tr.status}`);
      saveServer(id, { oauth: { clientId, clientSecretEnc: settings.seal(clientSecret || ''), tokenEndpoint: as.token_endpoint, resource, accessEnc: settings.seal(tj.access_token), refreshEnc: settings.seal(tj.refresh_token || ''), expiresAt: tj.expires_in ? Date.now() + tj.expires_in * 1000 : null } });
    } finally { srv.close(); }
    return connect(id);
  } catch (e) {
    setConn(id, { status: 'needs_auth', error: String(e.message || e) });
    throw e;
  }
}

async function refresh(server) {
  const o = server.oauth;
  const rt = o && settings.unseal(o.refreshEnc);
  if (!rt || !o.tokenEndpoint) return false;
  try {
    const form = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rt, client_id: o.clientId, ...(o.resource ? { resource: o.resource } : {}) });
    const cs = settings.unseal(o.clientSecretEnc); if (cs) form.set('client_secret', cs);
    const r = await fetch(o.tokenEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form, signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) return false;
    saveServer(server.id, { oauth: { ...o, accessEnc: settings.seal(j.access_token), refreshEnc: settings.seal(j.refresh_token || rt), expiresAt: j.expires_in ? Date.now() + j.expires_in * 1000 : null } });
    return true;
  } catch { return false; }
}

async function accessToken(server) {
  const o = server.oauth;
  if (!o?.accessEnc) return null;
  if (o.expiresAt && o.expiresAt - Date.now() < 60000 && (await refresh(server))) return settings.unseal(serverById(server.id).oauth.accessEnc);
  return settings.unseal(o.accessEnc);
}

// ---------- connections ----------
function setConn(id, patch) {
  const c = { ...(conns.get(id) || { status: 'off', tools: [] }), ...patch, at: Date.now() };
  conns.set(id, c);
  sendFn('mcp:changed', status());
  return c;
}

async function connect(id) {
  const server = serverById(id);
  if (!server) throw new Error('That plugin was removed.');
  const old = conns.get(id);
  try { old?.client?.close(); } catch {}
  if (!server.enabled) { setConn(id, { client: null, status: 'off', tools: [], error: null }); return status(); }
  if (server.kind === 'http' && !server.url) { setConn(id, { client: null, status: 'needs_setup', tools: [], error: null }); return status(); }
  const client = server.kind === 'native' ? new NativeClient(server) : server.kind === 'stdio' ? new StdioClient(server) : new HttpClient(server);
  setConn(id, { client, status: 'connecting', error: null });
  try {
    const init = await client.initialize();
    const tools = [];
    let cursor;
    do {
      const r = await client.request('tools/list', cursor ? { cursor } : {});
      tools.push(...(r?.tools || []));
      cursor = r?.nextCursor;
    } while (cursor && tools.length < 500);
    setConn(id, { client, status: 'connected', tools, error: null, serverInfo: init?.serverInfo || null });
  } catch (e) {
    try { client.close(); } catch {}
    if (e instanceof AuthNeeded) setConn(id, { client: null, status: 'needs_auth', tools: [], error: null, meta: e.meta });
    // Gmail before its one-time Google setup.
    else if (server.plugin === 'gmail' && /OAuth keys file not found|gcp-oauth\.keys\.json|credentials\.json|invalid_grant|No access, refresh token/i.test(`${client.err || ''} ${e.message}`)) setConn(id, { client: null, status: 'needs_setup', setup: 'gmail', tools: [], error: null });
    else if (client.noNode) setConn(id, { client: null, status: 'error', tools: [], error: client.lastError(), noNode: true });
    else setConn(id, { client: null, status: 'error', tools: [], error: String(e.message || e) });
  }
  return status();
}

function status() {
  return servers().map((s) => {
    const c = conns.get(s.id) || {};
    return {
      id: s.id, name: s.name, plugin: s.plugin || null, kind: s.kind, url: s.kind === 'http' ? redactUrl(s.url) : null, command: s.kind === 'stdio' ? [s.command, ...(s.args || [])].join(' ') : null,
      enabled: !!s.enabled, auth: s.auth || 'none', signedIn: !!s.oauth?.accessEnc, hasToken: !!s.headersEnc, setup: c.setup || null, noNode: !!c.noNode,
      status: s.enabled ? c.status || 'connecting' : 'off', error: c.error || null,
      tools: (c.tools || []).map((t) => ({ name: t.name, title: t.title || t.annotations?.title || null, description: (t.description || '').slice(0, 300), readOnly: !!t.annotations?.readOnlyHint })),
    };
  });
}
// Personal URLs (Zapier) carry a secret: show only the host.
function redactUrl(u) { try { const x = new URL(u); return x.pathname.length > 24 ? `${x.origin}/…` : u; } catch { return u; } }

function add(opts) {
  const list = servers();
  const cat = opts.plugin ? CATALOG.find((p) => p.id === opts.plugin) : null;
  if (cat && list.some((s) => s.plugin === cat.id)) throw new Error(`${cat.name} is already added.`);
  const name = String(opts.name || cat?.name || '').trim();
  if (!name) throw new Error('Give the server a name.');
  const kind = opts.kind || cat?.kind || 'http';
  const url = String(opts.url ?? cat?.url ?? '').trim();
  if (kind === 'http' && url && !/^https?:\/\//.test(url)) throw new Error('The URL must start with https:// (or http:// for this PC).');
  if (kind === 'stdio' && !String(opts.command || cat?.command || '').trim()) throw new Error('Enter the command that starts the server.');
  let id = slug(cat?.id || name);
  while (list.some((s) => s.id === id)) id += '_2';
  const server = {
    id, name, plugin: cat?.id || null, kind, url, auth: cat?.auth || (opts.token ? 'token' : 'none'), native: cat?.native || null,
    command: opts.command || cat?.command || '', args: opts.args || cat?.args || [], env: opts.env || {}, enabled: true,
    headersEnc: opts.token ? settings.seal(JSON.stringify({ Authorization: /^bearer /i.test(opts.token) ? opts.token : `Bearer ${opts.token.trim()}` })) : opts.headers ? settings.seal(JSON.stringify(opts.headers)) : null,
    envEnc: opts.secretEnv ? settings.seal(JSON.stringify(opts.secretEnv)) : null,
  };
  settings.update({ mcpServers: [...list, server] });
  connect(id);
  return status();
}

function update(id, patch) {
  const s = serverById(id);
  if (!s) throw new Error('That plugin was removed.');
  const next = {};
  if ('enabled' in patch) next.enabled = !!patch.enabled;
  if ('token' in patch) next.headersEnc = patch.token ? settings.seal(JSON.stringify({ Authorization: /^bearer /i.test(patch.token) ? patch.token : `Bearer ${String(patch.token).trim()}` })) : null;
  if ('url' in patch) { if (patch.url && !/^https?:\/\//.test(patch.url)) throw new Error('The URL must start with https://'); next.url = String(patch.url || '').trim(); }
  saveServer(id, next);
  connect(id);
  return status();
}

function remove(id) {
  try { conns.get(id)?.client?.close(); } catch {}
  conns.delete(id);
  settings.update({ mcpServers: servers().filter((s) => s.id !== id) });
  sendFn('mcp:changed', status());
  return status();
}

// Gmail's one-time setup: the user picks the Google OAuth client file (Desktop app) they downloaded; Kestrel saves it
// where the Gmail server looks (~/.gmail-mcp/gcp-oauth.keys.json) and runs its sign-in, which opens Google in the browser.
async function gmailSetup(id) {
  const { dialog } = require('electron');
  const os = require('node:os');
  const server = serverById(id);
  if (!server || server.plugin !== 'gmail') throw new Error('That plugin was removed.');
  const pick = await dialog.showOpenDialog({ title: 'Choose your Google OAuth client file', buttonLabel: 'Use this file', filters: [{ name: 'Google OAuth client (JSON)', extensions: ['json'] }], properties: ['openFile'] });
  if (pick.canceled || !pick.filePaths[0]) return status();
  let j;
  try { j = JSON.parse(fsx.readFileSync(pick.filePaths[0], 'utf8')); } catch { throw new Error('That isn’t a valid JSON file.'); }
  const c = j.installed || j.web;
  if (!c?.client_id || !c?.client_secret) throw new Error('That file isn’t a Google OAuth client. In Google Cloud → Credentials, create an OAuth client ID of type “Desktop app” and download its JSON.');
  const dir = pathx.join(os.homedir(), '.gmail-mcp');
  fsx.mkdirSync(dir, { recursive: true });
  fsx.writeFileSync(pathx.join(dir, 'gcp-oauth.keys.json'), JSON.stringify(j, null, 2));
  try { fsx.unlinkSync(pathx.join(dir, 'credentials.json')); } catch {} // a stale sign-in from another client would fail
  setConn(id, { status: 'signing_in', error: null, setup: null });
  const code = await new Promise((resolve) => {
    let err = '';
    const p = spawn(server.command, [...(server.args || []), 'auth'], { cwd: dir, env: withNodePath({ ...process.env }), shell: process.platform === 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    p.stdout.on('data', () => {});
    const t = setTimeout(() => { try { p.kill(); } catch {} resolve({ code: -1, err: 'Sign-in timed out. Try again.' }); }, 5 * 60 * 1000);
    p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, err: e.code === 'ENOENT' ? 'Node.js isn’t installed (npx not found). Install it from nodejs.org, then try again.' : e.message }); });
    p.on('close', (c2) => { clearTimeout(t); resolve({ code: c2, err }); });
  });
  if (!fsx.existsSync(pathx.join(dir, 'credentials.json'))) {
    const tail = String(code.err || '').split('\n').filter((l) => l.trim() && !/^npm (warn|notice)/i.test(l)).slice(-2).join(' ').slice(0, 300);
    setConn(id, { status: 'needs_setup', setup: 'gmail', error: tail || 'Google sign-in didn’t finish. Try again.' });
    return status();
  }
  return connect(id);
}

function signOut(id) {
  saveServer(id, { oauth: null });
  return connect(id);
}

// Tools for the agent. Read-only tools are offered in every mode; the rest only in Build mode.
async function toolsForAgent(mode) {
  const pending = servers().filter((s) => s.enabled && ['connecting', undefined].includes(conns.get(s.id)?.status));
  if (pending.length) await Promise.race([Promise.all(pending.map((s) => (conns.get(s.id)?.status ? waitFor(s.id) : connect(s.id)))), new Promise((r) => setTimeout(r, 8000))]);
  const out = [];
  const used = new Set();
  for (const s of servers()) {
    const c = conns.get(s.id);
    if (!s.enabled || c?.status !== 'connected') continue;
    for (const t of c.tools) {
      const ro = !!t.annotations?.readOnlyHint;
      if (mode !== 'build' && !ro) continue;
      let name = `mcp__${slug(s.id)}__${String(t.name).replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(0, 64);
      while (used.has(name)) name = name.slice(0, 60) + '_' + used.size;
      used.add(name);
      out.push({ name, description: `[${s.name}] ${t.description || t.title || t.name}`.slice(0, 1000), input_schema: cleanSchema(t.inputSchema), mcp: { server: s.id, serverName: s.name, tool: t.name, readOnly: ro } });
    }
  }
  return out;
}
// Some servers' schemas use JSON Schema features that OpenAI, Grok or local models reject, which would fail the
// whole chat request. Keep a plain, widely accepted subset.
function cleanSchema(schema) {
  const fix = (x, depth) => {
    if (!x || typeof x !== 'object' || Array.isArray(x) || depth > 12) return {};
    const o = {};
    for (const [k, v] of Object.entries(x)) {
      if (k.startsWith('$') || ['examples', 'deprecated', 'readOnly', 'writeOnly', 'contentMediaType', 'contentEncoding', 'if', 'then', 'else', 'not', 'dependentSchemas', 'unevaluatedProperties', 'patternProperties'].includes(k)) continue;
      if (k === 'properties' && v && typeof v === 'object') o.properties = Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, fix(pv, depth + 1)]));
      else if (k === 'items') o.items = Array.isArray(v) ? fix(v[0], depth + 1) : fix(v, depth + 1);
      else if (['anyOf', 'oneOf', 'allOf'].includes(k) && Array.isArray(v)) o[k] = v.map((s) => fix(s, depth + 1));
      else if (k === 'additionalProperties') o[k] = typeof v === 'object' ? fix(v, depth + 1) : v;
      else if (k === 'required') { if (Array.isArray(v) && v.length) o.required = v.filter((r) => typeof r === 'string'); }
      else o[k] = v;
    }
    if (o.type === 'array' && !o.items) o.items = {};
    if (o.type === 'object' && !o.properties && o.additionalProperties === undefined) o.properties = {};
    if (Array.isArray(o.required) && o.properties) o.required = o.required.filter((r) => r in o.properties);
    return o;
  };
  const out = fix(schema && schema.type === 'object' ? schema : { type: 'object', properties: {} }, 0);
  out.type = 'object';
  if (!out.properties) out.properties = {};
  return out;
}

function waitFor(id) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const tick = () => { const st = conns.get(id)?.status; if (st !== 'connecting' || Date.now() - t0 > 8000) resolve(); else setTimeout(tick, 150); };
    tick();
  });
}

async function call(def, args) {
  const c = conns.get(def.mcp.server);
  if (!c || c.status !== 'connected' || !c.client) throw new Error(`${def.mcp.serverName} isn’t connected. Reconnect it in Customize → Plugins.`);
  let r;
  try { r = await c.client.request('tools/call', { name: def.mcp.tool, arguments: args || {} }); }
  catch (e) { if (e instanceof AuthNeeded) { setConn(def.mcp.server, { status: 'needs_auth', client: null }); throw new Error(`${def.mcp.serverName} needs you to sign in again (Customize → Plugins).`); } throw e; }
  const parts = [];
  for (const it of r?.content || []) {
    if (it.type === 'text') parts.push(it.text);
    else if (it.type === 'image') parts.push(`[image ${it.mimeType || ''}]`);
    else if (it.type === 'resource') parts.push(it.resource?.text || `[resource ${it.resource?.uri || ''}]`);
    else if (it.type === 'resource_link') parts.push(`[link] ${it.name || ''} ${it.uri}`);
  }
  if (!parts.length && r?.structuredContent) parts.push(JSON.stringify(r.structuredContent, null, 1));
  const text = parts.join('\n\n') || '(no output)';
  return { text: text.length > 40000 ? text.slice(0, 40000) + '\n…(truncated)' : text, isError: !!r?.isError };
}

function init(send) {
  sendFn = send;
  // 2.6: Gmail is off the plugin list for now — take out copies people added.
  if (servers().some((s) => s.plugin === 'gmail')) settings.update({ mcpServers: servers().filter((s) => s.plugin !== 'gmail') });
  // 2.3: Vercel moved from its MCP server (approved apps only) to the built-in plugin with an access token.
  const list = servers();
  if (list.some((s) => s.plugin === 'vercel' && s.kind !== 'native')) {
    settings.update({ mcpServers: list.map((s) => (s.plugin === 'vercel' && s.kind !== 'native' ? { ...s, kind: 'native', native: 'vercel', auth: 'token', url: '', oauth: null } : s)) });
  }
  for (const s of servers()) if (s.enabled) connect(s.id).catch(() => {});
}
function closeAll() { for (const c of conns.values()) { try { c.client?.close(); } catch {} } }

module.exports = { CATALOG, init, status, add, update, remove, connect, signIn, signOut, gmailSetup, toolsForAgent, call, closeAll };
