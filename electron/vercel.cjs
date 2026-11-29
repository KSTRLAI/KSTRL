// Built-in Vercel plugin. Vercel's own MCP server only lets approved apps sign in, so Kestrel Code talks to the
// Vercel REST API directly with the user's access token (vercel.com/account/settings/tokens).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { net } = require('electron');

const API = 'https://api.vercel.com';
const SKIP = new Set(['node_modules', '.git', '.next', '.vercel', '.cache', 'dist-electron', '.turbo', '.DS_Store', 'Thumbs.db']);
const MAX_FILES = 5000;
const MAX_BYTES = 100 * 1024 * 1024;

const TOOLS = [
  { name: 'list_projects', description: 'List the Vercel projects in the account (or team), newest first.', annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { search: { type: 'string', description: 'Filter by name' }, teamId: { type: 'string', description: 'Team id or slug (optional)' } } } },
  { name: 'list_deployments', description: 'List recent deployments, optionally for one project, with their state and URL.', annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { project: { type: 'string', description: 'Project name or id (optional)' }, limit: { type: 'number', description: 'How many (default 10)' }, teamId: { type: 'string' } } } },
  { name: 'get_deployment', description: 'Status, URL, and the last build log lines of a deployment (by id or URL).', annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { deployment: { type: 'string', description: 'Deployment id (dpl_…) or its URL' }, teamId: { type: 'string' } }, required: ['deployment'] } },
  { name: 'list_domains', description: 'List the domains in the account.', annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { teamId: { type: 'string' } } } },
  { name: 'deploy', description: 'Deploy a folder (the open project by default) to Vercel and return the live URL. Vercel detects the framework and builds it. Use target "production" only when the user asks for production.',
    inputSchema: { type: 'object', properties: {
      name: { type: 'string', description: 'Project name on Vercel (defaults to the folder name)' },
      path: { type: 'string', description: 'Folder to deploy, relative to the project (default: the whole project)' },
      target: { type: 'string', enum: ['preview', 'production'], description: 'Default preview' },
      teamId: { type: 'string' } } } },
];

async function api(token, method, p, { body, teamId, raw, headers = {} } = {}) {
  const u = new URL(API + p);
  if (teamId) u.searchParams.set('teamId', teamId);
  const res = await net.fetch(u.toString(), {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body && !raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: raw || (body ? JSON.stringify(body) : undefined),
  });
  const t = await res.text();
  let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
  if (!res.ok) {
    const m = j?.error?.message || t.slice(0, 300) || res.statusText;
    const e = new Error(res.status === 401 || res.status === 403 ? `Vercel rejected the token (${m}). Replace it in Customize → Plugins.` : `Vercel: ${m}`);
    e.status = res.status; throw e;
  }
  return j;
}

// Checks the token and returns the account name.
async function verify(token) {
  const j = await api(token, 'GET', '/v2/user');
  return j?.user?.username || j?.user?.email || 'Vercel';
}

function collect(dir) {
  const out = [];
  let bytes = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (SKIP.has(e.name) || e.name === '.env' || e.name.startsWith('.env.')) continue; // never upload secrets
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        const st = fs.statSync(full);
        bytes += st.size;
        if (out.length >= MAX_FILES || bytes > MAX_BYTES) throw new Error('This folder is too big to deploy from here (over 5,000 files or 100 MB). Deploy a smaller folder, e.g. the build output.');
        out.push(full);
      }
    }
  };
  walk(dir);
  return out;
}

async function deploy(token, args, root) {
  if (!root) throw new Error('Open a project folder first.');
  const dir = path.resolve(root, args.path || '.');
  if (!dir.startsWith(path.resolve(root))) throw new Error('That folder is outside the project.');
  const files = collect(dir);
  if (!files.length) throw new Error('That folder is empty.');
  const list = [];
  for (const f of files) {
    const data = fs.readFileSync(f);
    const sha = crypto.createHash('sha1').update(data).digest('hex');
    // Upload each file once; Vercel answers 200 if it already has it.
    await api(token, 'POST', '/v2/files', { teamId: args.teamId, raw: data, headers: { 'Content-Type': 'application/octet-stream', 'x-vercel-digest': sha } });
    list.push({ file: path.relative(dir, f).split(path.sep).join('/'), sha, size: data.length });
  }
  const name = (args.name || path.basename(dir)).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100) || 'kestrel-app';
  const d = await api(token, 'POST', '/v13/deployments?skipAutoDetectionConfirmation=1', {
    teamId: args.teamId,
    body: { name, files: list, projectSettings: { framework: null }, ...(args.target === 'production' ? { target: 'production' } : {}) },
  }).catch(async (e) => {
    // A brand-new project: let Vercel detect the framework.
    if (e.status === 400) return api(token, 'POST', '/v13/deployments?skipAutoDetectionConfirmation=1', { teamId: args.teamId, body: { name, files: list, ...(args.target === 'production' ? { target: 'production' } : {}) } });
    throw e;
  });
  // Wait for the build (up to 4 minutes).
  let st = d;
  for (let i = 0; i < 80 && !['READY', 'ERROR', 'CANCELED'].includes(st.readyState || st.status); i++) {
    await new Promise((r) => setTimeout(r, 3000));
    st = await api(token, 'GET', `/v13/deployments/${d.id}`, { teamId: args.teamId });
  }
  const state = st.readyState || st.status;
  const url = `https://${st.url || d.url}`;
  if (state === 'READY') return `Deployed ${files.length} files to Vercel (${args.target === 'production' ? 'production' : 'preview'}).\nLive: ${url}\nProject: ${name}\nDeployment: ${d.id}`;
  if (state === 'ERROR') return `The Vercel build failed. Deployment ${d.id} (${url}).\n\n${await logs(token, d.id, args.teamId)}`;
  return `Uploaded ${files.length} files; the build is still running (${state}). Deployment ${d.id} — it will be live at ${url}.`;
}

async function logs(token, id, teamId) {
  try {
    const ev = await api(token, 'GET', `/v3/deployments/${id}/events?limit=-1`, { teamId });
    const lines = (Array.isArray(ev) ? ev : []).map((e) => e.text || e.payload?.text).filter(Boolean);
    return lines.slice(-60).join('\n') || '(no build log)';
  } catch (e) { return `(couldn’t read the build log: ${e.message})`; }
}

async function call(token, name, args = {}, { root } = {}) {
  const t = args.teamId;
  switch (name) {
    case 'list_projects': {
      const j = await api(token, 'GET', `/v9/projects?limit=50${args.search ? `&search=${encodeURIComponent(args.search)}` : ''}`, { teamId: t });
      const ps = j?.projects || [];
      return ps.length ? ps.map((p) => `${p.name}  (${p.id}) · ${p.framework || 'no framework'} · updated ${new Date(p.updatedAt).toISOString().slice(0, 10)}${p.targets?.production?.url ? ` · https://${p.targets.production.url}` : ''}`).join('\n') : 'No projects.';
    }
    case 'list_deployments': {
      let pid = '';
      if (args.project) { const p = await api(token, 'GET', `/v9/projects/${encodeURIComponent(args.project)}`, { teamId: t }); pid = p.id; }
      const j = await api(token, 'GET', `/v6/deployments?limit=${Math.min(50, args.limit || 10)}${pid ? `&projectId=${pid}` : ''}`, { teamId: t });
      const ds = j?.deployments || [];
      return ds.length ? ds.map((d) => `${d.uid} · ${d.name} · ${d.state || d.readyState} · ${d.target || 'preview'} · https://${d.url} · ${new Date(d.created).toISOString().replace('T', ' ').slice(0, 16)}`).join('\n') : 'No deployments.';
    }
    case 'get_deployment': {
      const id = String(args.deployment || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      const d = await api(token, 'GET', `/v13/deployments/${encodeURIComponent(id)}`, { teamId: t });
      return `${d.id} · ${d.name} · ${d.readyState || d.status} · ${d.target || 'preview'}\nhttps://${d.url}\n\nBuild log:\n${await logs(token, d.id, t)}`;
    }
    case 'list_domains': {
      const j = await api(token, 'GET', '/v5/domains?limit=100', { teamId: t });
      const ds = j?.domains || [];
      return ds.length ? ds.map((d) => `${d.name}${d.verified ? '' : ' (not verified)'}`).join('\n') : 'No domains.';
    }
    case 'deploy': return deploy(token, args, root);
    default: throw new Error(`Unknown Vercel tool ${name}`);
  }
}

module.exports = { TOOLS, call, verify };
