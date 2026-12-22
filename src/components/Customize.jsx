import React, { useEffect, useMemo, useState } from 'react';
import { confirmAsk } from './ui.jsx';
import { Search, Plus, X, ExternalLink, Trash2, RotateCw, LogIn, ChevronDown, ChevronRight, KeyRound, Link2, Loader2, CircleCheck, CircleAlert, Server, Terminal, Slash, Pencil } from 'lucide-react';
import PluginIcon from './PluginIcon.jsx';
import SkillsPage from './SkillsPage.jsx';

const api = window.kstrl;
const MCP_DOCS = 'https://modelcontextprotocol.io/docs/getting-started/intro';
const cleanErr = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const TABS = [['plugins', 'Plugins'], ['mcps', 'MCPs'], ['skills', 'Skills'], ['rules', 'Rules'], ['commands', 'Commands']];

function Switch({ on, onChange, title }) {
  return <button className={'switch' + (on ? ' on' : '')} title={title} onClick={() => onChange(!on)}><span /></button>;
}

function statusLine(s) {
  if (s.status === 'connected') return <span className="cz-ok"><CircleCheck size={12} /> Connected · {s.tools.length} {s.tools.length === 1 ? 'tool' : 'tools'}</span>;
  if (s.status === 'connecting') return <span className="cz-mut"><Loader2 size={12} className="spin" /> Connecting…</span>;
  if (s.status === 'signing_in') return <span className="cz-mut"><Loader2 size={12} className="spin" /> Waiting for you to sign in in the browser…</span>;
  if (s.status === 'needs_auth') return <span className="cz-warn"><CircleAlert size={12} /> {s.auth === 'token' ? 'Needs an access token' : 'Sign in to connect'}{s.error ? ` — ${s.error}` : ''}</span>;
  if (s.status === 'needs_setup') return <span className="cz-warn"><CircleAlert size={12} /> {s.setup === 'gmail' ? 'One-time Google setup needed' : 'Add your server URL'}{s.error ? ` — ${s.error}` : ''}</span>;
  if (s.status === 'off') return <span className="cz-mut">Off</span>;
  return <span className="cz-err" title={s.error}><CircleAlert size={12} /> {s.error || 'Couldn’t connect'}</span>;
}

// One installed plugin or MCP server.
function ServerRow({ s, cat, onToast }) {
  const [open, setOpen] = useState(false);
  const [tok, setTok] = useState('');
  const run = async (fn) => { try { await fn(); } catch (e) { onToast(cleanErr(e)); } };
  const needsToken = s.status === 'needs_auth' && s.auth === 'token';
  const needsUrl = s.status === 'needs_setup' && s.setup !== 'gmail';
  const gmail = s.status === 'needs_setup' && s.setup === 'gmail';
  return (
    <div className="cz-row">
      <div className="cz-main">
        {cat ? <PluginIcon icon={cat.icon} size={34} /> : <span className="cz-gen">{s.kind === 'stdio' ? <Terminal size={16} /> : <Server size={16} />}</span>}
        <div className="cz-txt">
          <div className="cz-name">{s.name}{cat?.community && <span className="cz-tag">Community</span>}</div>
          <div className="cz-st">{statusLine(s)}</div>
        </div>
        <div className="cz-acts">
          {s.status === 'needs_auth' && s.auth !== 'token' && <button className="btn grad sm" onClick={() => run(() => api.mcp.signIn(s.id))}><LogIn size={13} /> Sign in</button>}
          {s.status === 'error' && s.noNode && <button className="btn grad sm" onClick={() => api.shell.openExternal('https://nodejs.org/en/download')}>Get Node.js <ExternalLink size={12} /></button>}
          {s.status === 'error' && <button className="icon-btn" title="Retry" onClick={() => run(() => api.mcp.connect(s.id))}><RotateCw size={14} /></button>}
          <button className="icon-btn" title={open ? 'Hide details' : 'Details and tools'} onClick={() => setOpen(!open)}>{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
          <Switch on={s.enabled} title={s.enabled ? 'Turn off' : 'Turn on'} onChange={(v) => run(() => api.mcp.update(s.id, { enabled: v }))} />
        </div>
      </div>
      {gmail && (
        <div className="cz-gmail">
          <ol>
            <li>In Google Cloud, create a project and turn on the <b>Gmail API</b>.</li>
            <li>Under <b>Credentials</b>, create an <b>OAuth client ID</b> of type <b>Desktop app</b>, then download its JSON file.</li>
            <li>Choose that file here. Kestrel saves it and opens Google so you can sign in.</li>
          </ol>
          <div className="row">
            <button className="btn ghost sm" onClick={() => api.shell.openExternal('https://console.cloud.google.com/apis/credentials')}>Open Google Cloud <ExternalLink size={12} /></button>
            <button className="btn grad sm" onClick={() => run(() => api.mcp.gmailSetup(s.id))}>Choose the JSON file…</button>
          </div>
        </div>
      )}
      {(needsToken || needsUrl) && (
        <div className="cz-inline">
          <input className="input" type={needsToken ? 'password' : 'text'} placeholder={needsToken ? cat?.tokenHint || 'Access token' : cat?.urlHint || 'https://…'} value={tok} onChange={(e) => setTok(e.target.value)} />
          <button className="btn grad sm" disabled={!tok.trim()} onClick={() => run(async () => { await api.mcp.update(s.id, needsToken ? { token: tok.trim() } : { url: tok.trim() }); setTok(''); })}>Connect</button>
          {cat?.tokenUrl && <button className="btn ghost sm" onClick={() => api.shell.openExternal(cat.tokenUrl)}>{needsToken ? 'Get a token' : 'Get your URL'} <ExternalLink size={12} /></button>}
        </div>
      )}
      {open && (
        <div className="cz-detail">
          {cat?.setup && <div className="cz-setup">{cat.setup}</div>}
          <div className="cz-meta">{s.url || s.command}</div>
          {s.tools.length > 0 && (
            <div className="cz-tools">
              {s.tools.map((t) => <div key={t.name} className="cz-tool" title={t.description}><span className="mono">{t.name}</span>{t.readOnly && <span className="cz-ro">read-only</span>}<span className="d">{t.description}</span></div>)}
            </div>
          )}
          <div className="cz-dacts">
            <button className="icon-btn" title="Reconnect" onClick={() => run(() => api.mcp.connect(s.id))}><RotateCw size={14} /></button>
            {s.signedIn && <button className="btn sm" onClick={() => run(() => api.mcp.signOut(s.id))}>Sign out</button>}
            {s.auth === 'token' && s.hasToken && <button className="btn sm" onClick={() => run(() => api.mcp.update(s.id, { token: '' }))}><KeyRound size={13} /> Replace token</button>}
            {cat?.docs && <button className="btn ghost sm" onClick={() => api.shell.openExternal(cat.docs)}>Docs <ExternalLink size={12} /></button>}
            <span className="spacer" />
            <button className="btn ghost sm danger" onClick={async () => { if (await confirmAsk('You can add it again later.', { title: `Remove ${s.name}?`, ok: 'Remove', danger: true })) run(() => api.mcp.remove(s.id)); }}><Trash2 size={13} /> Remove</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Marketplace card: install straight away, or ask for a token / URL first.
function MarketCard({ p, installed, onInstall }) {
  const [form, setForm] = useState(false);
  const [val, setVal] = useState('');
  const needs = p.auth === 'token' || p.auth === 'url';
  return (
    <div className="mk-card">
      <div className="mk-top">
        <PluginIcon icon={p.icon} size={36} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="mk-name">{p.name}{p.community && <span className="cz-tag">Community</span>}</div>
          <div className="mk-cat">{p.category}{p.kind === 'stdio' ? ' · Runs on this PC' : p.auth === 'oauth' ? ' · Sign in' : ''}</div>
        </div>
        {installed
          ? <span className="mk-in"><CircleCheck size={13} /> Added</span>
          : <button className="btn sm" onClick={() => (needs ? setForm(!form) : onInstall({ plugin: p.id }))}><Plus size={13} /> Add</button>}
      </div>
      <div className="mk-desc">{p.desc}</div>
      {p.setup && !installed && <div className="mk-setup">{p.setup}</div>}
      {form && !installed && (
        <div className="cz-inline">
          <input className="input" autoFocus type={p.auth === 'token' ? 'password' : 'text'} placeholder={p.auth === 'token' ? p.tokenHint : p.urlHint} value={val} onChange={(e) => setVal(e.target.value)} />
          <button className="btn grad sm" disabled={!val.trim()} onClick={() => onInstall(p.auth === 'token' ? { plugin: p.id, token: val.trim() } : { plugin: p.id, url: val.trim() })}>Connect</button>
        </div>
      )}
      {form && !installed && <button className="link mk-get" onClick={() => api.shell.openExternal(p.tokenUrl)}>{p.auth === 'token' ? `Get a ${p.tokenLabel?.toLowerCase() || 'token'}` : 'Get your URL'} ↗</button>}
    </div>
  );
}

function AddServer({ onAdd, onCancel }) {
  const [kind, setKind] = useState('http');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [cmd, setCmd] = useState('');
  const split = (c) => (c.match(/"[^"]*"|'[^']*'|\S+/g) || []).map((x) => x.replace(/^["']|["']$/g, ''));
  return (
    <div className="cz-add">
      <div className="cz-add-h">Add an MCP server</div>
      <div className="seg sm">{[['http', 'Remote URL'], ['stdio', 'Kestrel']].map(([k, l]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l}</button>)}</div>
      <input className="input" placeholder="Name, e.g. My Tools" value={name} onChange={(e) => setName(e.target.value)} />
      {kind === 'http' ? (
        <>
          <input className="input mono" placeholder="https://example.com/mcp" value={url} onChange={(e) => setUrl(e.target.value)} />
          <input className="input" type="password" placeholder="Bearer token (optional — leave empty to sign in through the browser)" value={token} onChange={(e) => setToken(e.target.value)} />
        </>
      ) : <input className="input mono" placeholder="npx -y @scope/some-mcp-server --flag" value={cmd} onChange={(e) => setCmd(e.target.value)} />}
      <div className="cz-add-a">
        <button className="btn ghost sm" onClick={onCancel}>Cancel</button>
        <button className="btn grad sm" disabled={!name.trim() || (kind === 'http' ? !url.trim() : !cmd.trim())} onClick={() => {
          const parts = split(cmd);
          onAdd(kind === 'http' ? { name, kind, url: url.trim(), token: token.trim() || undefined } : { name, kind, command: parts[0], args: parts.slice(1) });
        }}>Add server</button>
      </div>
    </div>
  );
}

function Rules({ settings, onChange, workspace, onProjectRules }) {
  const [v, setV] = useState(settings.customInstructions || '');
  useEffect(() => setV(settings.customInstructions || ''), [settings.customInstructions]);
  return (
    <div className="cz-section">
      <div className="cz-card">
        <div className="cz-card-h"><div><div className="t">Rules for Kestrel</div><div className="d">Added to every chat, in every project.</div></div></div>
        <textarea className="input" rows={8} placeholder={'e.g.\n- Use TypeScript and functional React components\n- Prefer pnpm\n- Write tests with Vitest'} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== (settings.customInstructions || '') && onChange({ customInstructions: v })} />
      </div>
      <div className="cz-card row">
        <div><div className="t">Project rules</div><div className="d">{workspace ? <>Saved in <span className="mono">.kstrl/rules.md</span> in {workspace.name}. Commit it to share with your team.</> : 'Open a project to give it its own rules.'}</div></div>
        <button className="icon-btn" title="Edit project rules" disabled={!workspace} onClick={onProjectRules}><Pencil size={14} /></button>
      </div>
    </div>
  );
}

function Commands({ settings, onChange }) {
  const list = settings.commands || [];
  const [edit, setEdit] = useState(null);
  const save = () => {
    const name = edit.name.trim().toLowerCase().replace(/^\//, '').replace(/[^a-z0-9-]+/g, '-');
    if (!name || !edit.prompt.trim()) return;
    onChange({ commands: [...list.filter((c) => c.name !== edit.orig && c.name !== name), { name, prompt: edit.prompt.trim() }] });
    setEdit(null);
  };
  return (
    <div className="cz-section">
      {list.length === 0 && !edit && (
        <div className="cz-empty">
          <div className="t">Your own slash commands</div>
          <div className="d">Save a prompt you use often, then type <span className="mono">/name</span> in any chat to drop it in.</div>
          <button className="btn sm" onClick={() => setEdit({ name: '', prompt: '' })}><Plus size={13} /> New command</button>
        </div>
      )}
      {list.length > 0 && (
        <div className="cz-list">
          {list.map((c) => (
            <div key={c.name} className="cz-row"><div className="cz-main">
              <span className="cz-gen"><Slash size={15} /></span>
              <div className="cz-txt"><div className="cz-name mono">/{c.name}</div><div className="cz-st cz-mut">{c.prompt}</div></div>
              <div className="cz-acts">
                <button className="icon-btn" title="Edit" onClick={() => setEdit({ ...c, orig: c.name })}><Pencil size={14} /></button>
                <button className="icon-btn" title="Delete" onClick={() => onChange({ commands: list.filter((x) => x.name !== c.name) })}><Trash2 size={14} /></button>
              </div>
            </div></div>
          ))}
        </div>
      )}
      {list.length > 0 && !edit && <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setEdit({ name: '', prompt: '' })}><Plus size={13} /> New command</button>}
      {edit && (
        <div className="cz-add">
          <div className="cz-add-h">{edit.orig ? 'Edit command' : 'New command'}</div>
          <input className="input mono" placeholder="/review" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          <textarea className="input" rows={4} placeholder="Review the changes I made today for bugs and missing tests." value={edit.prompt} onChange={(e) => setEdit({ ...edit, prompt: e.target.value })} />
          <div className="cz-add-a"><button className="btn ghost sm" onClick={() => setEdit(null)}>Cancel</button><button className="btn grad sm" disabled={!edit.name.trim() || !edit.prompt.trim()} onClick={save}>Save</button></div>
        </div>
      )}
    </div>
  );
}

export default function Customize({ settings, onChange, workspace, onProjectRules, onUseSkill, onToast }) {
  const [tab, setTab] = useState('plugins');
  const [q, setQ] = useState('');
  const [market, setMarket] = useState(false);
  const [adding, setAdding] = useState(false);
  const [catalog, setCatalog] = useState([]);
  const [servers, setServers] = useState([]);
  useEffect(() => { api.mcp.catalog().then(setCatalog); api.mcp.status().then(setServers); return api.mcp.onChanged(setServers); }, []);

  const catOf = (s) => catalog.find((c) => c.id === s.plugin);
  const installed = new Set(servers.map((s) => s.plugin).filter(Boolean));
  const ql = q.trim().toLowerCase();
  const match = (txt) => !ql || txt.toLowerCase().includes(ql);
  const plugins = servers.filter((s) => s.plugin && match(`${s.name} ${catOf(s)?.desc || ''}`));
  const shownMarket = catalog.filter((p) => match(`${p.name} ${p.category} ${p.desc}`));
  const install = async (opts) => {
    try {
      const st = await api.mcp.add(opts);
      const p = catalog.find((c) => c.id === opts.plugin);
      onToast(`${p?.name || opts.name} added`);
      const s = st.find((x) => x.plugin === opts.plugin);
      if (p?.auth === 'oauth' && s) setTimeout(() => api.mcp.status().then((l) => { const x = l.find((y) => y.id === s.id); if (x?.status === 'needs_auth') api.mcp.signIn(s.id).catch((e) => onToast(cleanErr(e))); }), 1500);
    } catch (e) { onToast(cleanErr(e)); }
  };
  const showBanner = !settings.czBannerDismissed && servers.length === 0 && !market;

  return (
    <div className="cz">
      <div className="cz-in">
        {showBanner && (
          <div className="cz-banner">
            <div className="cz-b-icons">{['canva', 'github', 'notion'].map((i) => <PluginIcon key={i} icon={i} size={26} />)}</div>
            <div style={{ flex: 1 }}><div className="t">Connect Kestrel to your apps</div><div className="d">Plugins let Kestrel work in Canva, GitHub, Notion, Vercel and more.</div></div>
            <button className="btn sm" onClick={() => { setTab('plugins'); setMarket(true); }}>See plugins</button>
            <button className="icon-btn" title="Dismiss" onClick={() => onChange({ czBannerDismissed: true })}><X size={15} /></button>
          </div>
        )}

        <div className="cz-search">
          <div className="cz-q"><Search size={15} /><input placeholder="Search Plugins, Skills, MCPs…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <button className={'btn ' + (market ? '' : 'grad')} onClick={() => { setTab('plugins'); setMarket(!market); }}>{market ? 'Back to My Plugins' : 'Browse Marketplace'}</button>
        </div>

        <div className="cz-pills">
          {TABS.map(([id, label]) => <button key={id} className={'cz-pill' + (tab === id && !(market && id !== 'plugins') ? ' on' : '')} onClick={() => { setTab(id); if (id !== 'plugins') setMarket(false); }}>{label}</button>)}
        </div>

        {tab === 'plugins' && market && (
          <div className="mk-grid">
            {shownMarket.map((p) => <MarketCard key={p.id} p={p} installed={installed.has(p.id)} onInstall={install} />)}
            {shownMarket.length === 0 && <div className="cz-none">No plugins match “{q}”.</div>}
          </div>
        )}

        {tab === 'plugins' && !market && (plugins.length === 0 ? (
          <div className="cz-empty">
            <div className="t">Extend Kestrel with Plugins</div>
            <div className="d">Plugins connect Kestrel to apps like Canva, GitHub, Notion and Vercel, so it can use them while it works.</div>
            <div className="row"><button className="btn light sm" onClick={() => setMarket(true)}><Plus size={13} /> Add</button><button className="btn sm" onClick={() => api.shell.openExternal(MCP_DOCS)}>Documentation</button></div>
          </div>
        ) : (
          <div className="cz-list">{plugins.map((s) => <ServerRow key={s.id} s={s} cat={catOf(s)} onToast={onToast} />)}</div>
        ))}

        {tab === 'mcps' && (
          <div className="cz-section">
            {servers.filter((s) => match(s.name)).length > 0 && <div className="cz-list">{servers.filter((s) => match(s.name)).map((s) => <ServerRow key={s.id} s={s} cat={catOf(s)} onToast={onToast} />)}</div>}
            {servers.length === 0 && !adding && (
              <div className="cz-empty">
                <div className="t">MCP servers</div>
                <div className="d">Any server that speaks the Model Context Protocol gives Kestrel new tools. Plugins you add show up here too.</div>
                <div className="row"><button className="btn light sm" onClick={() => setAdding(true)}><Plus size={13} /> Add server</button><button className="btn sm" onClick={() => api.shell.openExternal(MCP_DOCS)}>Documentation</button></div>
              </div>
            )}
            {servers.length > 0 && !adding && <button className="icon-btn" title="Add server" style={{ alignSelf: 'flex-start' }} onClick={() => setAdding(true)}><Plus size={16} /></button>}
            {adding && <AddServer onCancel={() => setAdding(false)} onAdd={async (o) => { try { await api.mcp.add(o); setAdding(false); onToast(`${o.name} added`); } catch (e) { onToast(cleanErr(e)); } }} />}
          </div>
        )}

        {tab === 'skills' && <div className="cz-skills"><SkillsPage settings={settings} onChange={onChange} onUse={onUseSkill} embedded query={q} /></div>}
        {tab === 'rules' && <Rules settings={settings} onChange={onChange} workspace={workspace} onProjectRules={onProjectRules} />}
        {tab === 'commands' && <Commands settings={settings} onChange={onChange} />}
      </div>
    </div>
  );
}
