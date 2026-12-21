import React, { useEffect, useMemo, useState } from 'react';
import { Select as UiSelect, confirmAsk } from './ui.jsx';
import { fmtKbd, mod } from '../lib/keys.js';
import {
  ArrowLeft, Search, Settings as Gear, Palette, CreditCard, Bot, Boxes, Keyboard, Info, BookOpen, ArrowUpRight, ExternalLink,
  Server, Cloud, PlugZap, Loader2, CircleCheck, KeyRound, Check, Minus, Plus, Zap, Code2, Brain, Sparkles, ArrowUpCircle, RotateCcw, Globe, Braces, X, Blocks, Terminal, Trash2, Copy, MoreHorizontal, RefreshCw, Circle } from 'lucide-react';
import { Popover } from './ChatView.jsx';
import { BOT, APP_NAME } from '../lib/flavor.js';

const api = window.kstrl;
const SITE = 'https://kstrlsi.base44.app/';

const NAV = [
  { id: 'general', label: 'General', I: Gear },
  { id: 'appearance', label: 'Appearance', I: Palette },
  { id: 'plan', label: 'Plan & Usage', I: CreditCard },
  { id: 'api', label: 'API', I: KeyRound },
  { id: 'agents', label: 'Agents', I: Bot },
  { id: 'models', label: 'Model Providers', I: Boxes },
  { id: 'network', label: 'Browser & Network', I: Globe },
  { id: 'intel', label: 'Code Intelligence', I: Braces },
  { id: 'keys', label: 'Keyboard Shortcuts', I: Keyboard },
  { id: 'about', label: 'Updates', I: ArrowUpCircle },
  { id: 'docs', label: 'Docs', I: BookOpen, external: SITE },
];
const TAG_ICON = { Fast: Zap, Ultracode: Code2, Reasoning: Brain, Flagship: Sparkles };

function Toggle({ on, onChange }) {
  return <button className={'toggle' + (on ? ' on' : '')} onClick={() => onChange(!on)} />;
}
function Select({ value, options, onChange }) {
  return <UiSelect className="set-select" value={value} options={options} onChange={onChange} />;
}
function Stepper({ value, min, max, onChange, suffix = '' }) {
  return (
    <div className="stepper">
      <button className="icon-btn" onClick={() => onChange(Math.max(min, value - 1))}><Minus size={13} /></button>
      <span className="mono">{value}{suffix}</span>
      <button className="icon-btn" onClick={() => onChange(Math.min(max, value + 1))}><Plus size={13} /></button>
    </div>
  );
}

// Settings → API: an account's own API keys for using Command from other apps. Usage is bought up front; keys stop at zero.
function ApiSettings({ settings, onLogin }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState(null); // a key just made: shown once
  const [busy, setBusy] = useState('');
  const [packs, setPacks] = useState(1);
  const [copied, setCopied] = useState(false);
  const paidFrom = React.useRef(0); // the balance when a checkout started, to notice the payment landing
  const clean = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const load = async () => { try { const r = await api.kapi.get(); setD(r); setErr(''); return r; } catch (e) { setErr(clean(e)); return null; } };
  const signedIn = settings.loggedIn;
  useEffect(() => { if (signedIn) load(); }, [signedIn]); // eslint-disable-line
  useEffect(() => { // after a checkout, watch for the payment for a couple of minutes
    if (busy !== 'paying') return;
    let n = 0;
    const t = setInterval(async () => { n++; const r = await load(); if (n > 24 || (r && r.credits > paidFrom.current)) { clearInterval(t); setBusy(''); } }, 5000);
    return () => clearInterval(t);
  }, [busy]); // eslint-disable-line
  // A failed checkout must not leave the page "waiting for your payment".
  const run = async (what, fn) => { setBusy(what); setErr(''); try { await fn(); if (what !== 'paying') setBusy(''); } catch (e) { setErr(clean(e)); setBusy(''); } };
  const copy = (text) => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); };
  const base = d?.public || d?.base;
  const apiModels = (d?.models || ['colossus-2.1', 'colossus-2.2', 'colossus-3', 'colossus-4']).filter((m) => !m.endsWith('-uc'));
  const k = (n) => Math.round(n).toLocaleString();
  const money = (c) => (c / 100).toLocaleString(undefined, { style: 'currency', currency: (d?.pack?.currency || 'usd').toUpperCase() });

  if (!signedIn) return (
    <div className="set-card"><div className="set-row">
      <div className="set-txt stack"><div className="t">Command API</div><div className="d">Use the Colossus models from your own apps and scripts with an API key. Log in to a Command account to buy usage and create keys.</div></div>
      <button className="btn light" onClick={() => onLogin?.('login')}>Log In</button>
    </div></div>
  );
  return (
    <>
      <div className="set-note" style={{ marginBottom: 14 }}>Use the Colossus models from your own apps and scripts. Your account key uses your plan's daily usage; API keys you create draw from your API balance.</div>
      {err && <div className="set-card"><div className="set-row"><span className="set-error">{err}</span></div></div>}
      <div className="set-card">
        <div className="set-row">
          <div className="set-txt stack"><div className="t">Balance</div><div className="d">{d ? <><b style={{ color: '#ececec', fontSize: 15 }}>{k(d.credits)}</b> credits{busy === 'paying' ? ' · waiting for your payment…' : ''}</> : err ? <button className="link" onClick={load}>Try again</button> : 'Loading…'}</div></div>
          {d?.canBuy ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <UiSelect value={packs} onChange={(v) => setPacks(+v)} menuWidth={260}
                options={[1, 2, 5, 10, 25].map((n) => [n, `${k(d.pack.credits * n)} credits · ${money(d.pack.cents * n)}`])} />
              <button className="btn grad" disabled={!!busy} onClick={() => { paidFrom.current = d.credits; run('paying', () => api.kapi.checkout(packs)); }}>{busy === 'paying' ? <Loader2 size={13} className="spin" /> : <CreditCard size={13} />} Buy usage</button>
            </div>
          ) : d && <span className="set-note">Buying usage isn’t set up on this server yet.</span>}
        </div>
      </div>
      {d?.accountKey && (<>
        <h3 className="set-sub">Account key</h3>
        <div className="set-card">
          <div className="set-row">
            <div className="set-txt stack"><div className="t">Your account key <span className={'pl-tag' + (d.accountKey.plan === 'max' ? ' max' : '')}>{d.accountKey.plan === 'max' ? 'MAX' : 'Free'}</span></div>
              <div className="d"><span className="mono">{d.accountKey.prefix}…</span> · made with your account and follows your plan, so it never needs changing</div></div>
            <button className="btn" onClick={() => copy(d.accountKey.key)}>{copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}</button>
          </div>
        </div>
      </>)}
      <h3 className="set-sub">API keys</h3>
      <div className="set-card">
        {fresh && (
          <div className="set-row col">
            <div className="set-txt stack"><div className="t">Your new key</div><div className="d">Copy it now — it won’t be shown again.</div></div>
            <div style={{ display: 'flex', gap: 8 }}><input className="input mono" readOnly value={fresh} onFocus={(e) => e.target.select()} /><button className="btn" onClick={() => copy(fresh)}>{copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}</button><button className="btn ghost" onClick={() => setFresh(null)}>Done</button></div>
          </div>
        )}
        <div className="set-row">
          <input className="input" placeholder="Key name, e.g. My website" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} />
          <button className="btn light" disabled={!d || !!busy} onClick={() => run('create', async () => { const r = await api.kapi.create(name.trim()); setFresh(r.key); setName(''); setD(r); })}><Plus size={13} /> Create key</button>
        </div>
        {d && d.credits <= 0 && <div className="set-row"><div className="set-txt"><div className="d">Keys answer once your API balance has credits; until then they get a “no credits” error.</div></div></div>}
        {(d?.keys || []).map((x) => (
          <div className="set-row" key={x.prefix}>
            <div className="set-txt stack"><div className="t">{x.name}</div><div className="d"><span className="mono">{x.prefix}…</span> · made {new Date(x.created).toLocaleDateString()} · {k(x.used)} credits used</div></div>
            <button className="btn ghost danger" disabled={!!busy} onClick={async () => { if (await confirmAsk('Apps using it stop working.', { title: `Delete the key “${x.name}”?`, ok: 'Delete', danger: true })) run('del', async () => setD(await api.kapi.remove(x.prefix))); }}><Trash2 size={13} /> Delete</button>
          </div>
        ))}
        {d && !d.keys.length && !fresh && <div className="set-row"><div className="set-txt"><div className="d">No keys yet.</div></div></div>}
      </div>
      {base && (
        <>
          <h3 className="set-sub">Use it</h3>
          <div className="set-card"><div className="set-row col">
            <div className="set-txt stack"><div className="d">OpenAI-compatible. Base URL <span className="mono">{base}</span> · models {apiModels.map((m, i) => <React.Fragment key={m}>{i ? ', ' : ''}<span className="mono">{m}</span></React.Fragment>)}</div>
              {!d.public && <div className="d" style={{ color: 'var(--warn)' }}>This address only works on this network. Turn on Connect from anywhere in Command Server to use your keys from other places.</div>}</div>
            <pre className="api-snippet">{`curl ${base}/chat/completions \\
  -H "Authorization: Bearer YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "colossus-2.2", "messages": [{"role": "user", "content": "Hello"}]}'`}</pre>
          </div></div>
        </>
      )}
    </>
  );
}

function CliControl() {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');
  useEffect(() => { api.cli?.status().then(setSt).catch(() => {}); return api.cli?.onStep?.(setStep); }, []);
  if (!api.cli) return null;
  const go = async () => { setBusy(true); setStep(''); try { const r = await api.cli.install(); setSt({ ...r, done: true }); } catch (e) { setSt({ error: String(e.message || e) }); } setBusy(false); };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      {busy && step ? <span className="set-note">{step}</span> : st?.error ? <span className="set-error" style={{ fontSize: 12.5 }}>{st.error}</span> : st?.done ? <span className="set-note">{st.note}</span> : st?.installed ? <span className="status-ok"><CircleCheck size={13} /> Installed</span> : null}
      <button className={'btn' + (st?.installed ? '' : ' grad')} disabled={busy} onClick={go}>{busy ? <Loader2 size={13} className="spin" /> : <Terminal size={13} />} {st?.installed ? 'Reinstall' : st?.stale ? 'Repair' : 'Install'}</button>
    </div>
  );
}

function UpdateControl() {
  const [u, setU] = useState(null);
  useEffect(() => { api.update.state().then(setU); return api.update.onStatus((x) => setU((p) => ({ ...p, ...x }))); }, []);
  if (!u) return null;
  if (u.reason === 'dev') return <span className="set-note">Available in the installed app</span>;
  if (u.status === 'ready') return <button className="btn grad" onClick={() => api.update.install()}><ArrowUpCircle size={13} /> Restart to update</button>;
  if (u.status === 'available') return <button className="btn grad" onClick={() => api.update.download()}><ArrowUpCircle size={13} /> {u.manual ? `Download ${u.version}` : `Update to ${u.version}`}</button>;
  const note = { checking: 'Checking…', current: `Up to date (${u.current})`, downloading: `Downloading… ${u.percent ?? 0}%`, error: u.error || 'Check failed' }[u.status];
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      {note && <span className="set-note">{note}</span>}
      <button className="btn" disabled={u.status === 'checking' || u.status === 'downloading'} onClick={() => api.update.check()}>Check now</button>
    </div>
  );
}

// Model Providers: add your own provider with an API key. Command's own models need nothing here.
// Each provider shows its newest models (providerModels.cjs keeps the newest few); click one to use it.
const PROVIDERS = [
  { id: 'openai', name: 'OpenAI', field: 'openaiKey', has: 'hasOpenaiKey', placeholder: 'sk-…', url: 'https://platform.openai.com/api-keys' },
  { id: 'grok', name: 'xAI', field: 'grokKey', has: 'hasGrokKey', placeholder: 'xai-…', url: 'https://console.x.ai' },
  { id: 'anthropic', name: 'Anthropic', field: 'apiKey', has: 'hasApiKey', placeholder: 'sk-ant-…', url: 'https://console.anthropic.com/settings/keys' },
];
const ProvIcon = ({ id }) => <span className="prov-ic">{{ openai: 'O', grok: 'x', anthropic: 'A' }[id]}</span>;

function ProvidersPanel({ settings, onChange }) {
  const [menu, setMenu] = useState(null);   // { id, anchor }
  const [add, setAdd] = useState(null);     // anchor of the Add menu
  const [keyFor, setKeyFor] = useState(null); // provider being added
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState({}); // provider → true while its models load
  const [errs, setErrs] = useState({});
  const inUse = PROVIDERS.some((p) => p.id === settings.provider) ? settings.provider : null;
  const added = PROVIDERS.filter((p) => settings[p.has]);
  const load = async (id) => {
    setLoading((l) => ({ ...l, [id]: true })); setErrs((e) => ({ ...e, [id]: '' }));
    const r = await api.models.refresh(id);
    setLoading((l) => ({ ...l, [id]: false }));
    if (!r?.ok) setErrs((e) => ({ ...e, [id]: r?.error || 'Couldn’t load its models' }));
  };
  const addedKey = added.map((p) => p.id).join();
  useEffect(() => { for (const p of added) if (!settings.providerModels?.[p.id]) load(p.id); }, [addedKey]); // eslint-disable-line
  const saveKey = async () => {
    if (!key.trim()) return;
    setBusy('save');
    const id = keyFor.id;
    await onChange({ [keyFor.field]: key.trim(), provider: id });
    setBusy(''); setKey(''); setKeyFor(null);
    load(id);
  };
  const pick = (id, m) => onChange({ provider: id, providerModel: { ...(settings.providerModel || {}), [id]: m.id } });
  return (
    <div className="prov">
      <div className="prov-head">
        <p>Add your own provider with an API key. Its newest models show up here and in the chat box's model menu. Command's own models work without one.</p>
      </div>
      <div className="prov-list-h"><span>Your providers</span><button className="btn light sm prov-add" onClick={(e) => setAdd(e.currentTarget)}><Plus size={14} /> Add provider</button></div>
      {added.length === 0 && (
        <div className="prov-empty">
          <div className="t">No providers yet</div>
          <div className="d">Add OpenAI, xAI or Anthropic with your API key to use their models in Command.</div>
        </div>
      )}
      {added.map((p) => {
        const got = settings.providerModels?.[p.id];
        const list = (got?.list || []).slice(0, 5);
        const picked = settings.providerModel?.[p.id] || got?.default;
        return (
          <div key={p.id} className={'prov-card' + (inUse === p.id ? ' inuse' : '')}>
            <div className="prov-row">
              <ProvIcon id={p.id} />
              <div className="txt"><div className="t">{p.name}{inUse === p.id && <span className="prov-tag">In use</span>}</div><div className="d">Your API key · stored encrypted on this computer</div></div>
              <button className="cx-ib" title="More" onClick={(e) => setMenu({ id: p.id, anchor: e.currentTarget })}><MoreHorizontal size={16} /></button>
            </div>
            <div className="prov-models">
              <div className="h">Available models</div>
              {loading[p.id] && !list.length ? <div className="d"><Loader2 size={13} className="spin" /> Loading models…</div>
                : errs[p.id] && !list.length ? <div className="d set-error">{errs[p.id]} <button className="link" onClick={() => load(p.id)}>Try again</button></div>
                : !list.length ? <div className="d">No chat models found for this key.</div>
                : <div className="prov-chips">{list.map((m) => {
                  const on = inUse === p.id && picked === m.id;
                  return <button key={m.id} className={'prov-chip' + (on ? ' on' : '')} title={on ? 'In use' : `Use ${m.name}`} onClick={() => pick(p.id, m)}>{on && <Check size={13} />}{m.name}</button>;
                })}</div>}
            </div>
          </div>
        );
      })}

      {menu && (
        <Popover anchor={menu.anchor} onClose={() => setMenu(null)} width={230} below align="right">
          <div className="acct-menu">
            {inUse !== menu.id
              ? <button className="acct-item" onClick={() => { setMenu(null); onChange({ provider: menu.id }); }}><CircleCheck size={15} /><span>Use this provider</span></button>
              : <button className="acct-item" onClick={() => { setMenu(null); onChange({ provider: 'unsloth' }); }}><Circle size={15} /><span>Go back to Command's models</span></button>}
            <button className="acct-item" disabled={!!loading[menu.id]} onClick={() => { const id = menu.id; setMenu(null); load(id); }}><RefreshCw size={15} /><span>Reload models</span></button>
            <button className="acct-item" onClick={() => { setMenu(null); setKey(''); setKeyFor(PROVIDERS.find((p) => p.id === menu.id)); }}><KeyRound size={15} /><span>Replace API key</span></button>
            <div className="acct-sep" />
            <button className="acct-item danger" onClick={async () => {
              const p = PROVIDERS.find((x) => x.id === menu.id); setMenu(null);
              if (await confirmAsk('Its models disappear from the model menu. You can add it again any time.', { title: `Remove ${p.name}?`, ok: 'Remove', danger: true }))
                onChange({ [p.field]: '', ...(inUse === p.id ? { provider: 'unsloth' } : {}) });
            }}><Trash2 size={15} /><span>Remove</span></button>
          </div>
        </Popover>
      )}
      {add && (
        <Popover anchor={add} onClose={() => setAdd(null)} width={240} below align="right">
          <div className="acct-menu">
            {PROVIDERS.map((p) => (
              <button key={p.id} className="acct-item" onClick={() => { setAdd(null); setKey(''); setKeyFor(p); }}><ProvIcon id={p.id} /><span>{p.name}{settings[p.has] ? ' (added)' : ''}</span></button>
            ))}
          </div>
        </Popover>
      )}
      {keyFor && (
        <div className="ui-confirm-back" onMouseDown={(e) => e.target === e.currentTarget && setKeyFor(null)}>
          <div className="ui-confirm">
            <h3>Add {keyFor.name}</h3>
            <p>Paste your {keyFor.name} API key. Get one at <button className="link" onClick={() => api.shell.openExternal(keyFor.url)}>{keyFor.url.replace('https://', '')}</button>. It's stored encrypted on this computer, and its newest models show up in the model menu.</p>
            <input className="input" type="password" autoFocus placeholder={keyFor.placeholder} value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') saveKey(); if (e.key === 'Escape') setKeyFor(null); }} style={{ marginBottom: 16 }} />
            <div className="row"><button className="btn" onClick={() => setKeyFor(null)}>Cancel</button><button className="btn light" disabled={!key.trim() || !!busy} onClick={saveKey}>{busy === 'save' ? <Loader2 size={13} className="spin" /> : null} Add and use</button></div>
          </div>
        </div>
      )}
    </div>
  );
}

const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n || 0));

export default function SettingsPage({ info, settings, onChange, onBack, initialTab = 'general', commands = [], onLogin, onProjectRules, onCustomize, footer }) {
  const [tab, setTab] = useState(initialTab === 'server' ? 'models' : initialTab === 'cmdr' ? 'agents' : initialTab);
  const [q, setQ] = useState('');
  const models = info?.models || [];
  const set = (k) => (v) => onChange({ [k]: v });
  const pickable = models.filter((m) => !m.hidden);
  const enabled = Array.isArray(settings.enabledModels) ? settings.enabledModels.filter((id) => pickable.some((m) => m.id === id)) : pickable.map((m) => m.id);

  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape' && !e.target.closest?.('input,textarea,select')) onBack(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onBack]);

  // Data-driven sections so search can find any row.
  const allSections = [
    { tab: 'general', title: null, rows: [
      { t: 'Account', d: settings.loggedIn ? [settings.account?.email, settings.account?.name].filter(Boolean).join(' · ') || 'Connected with your API key' : settings.account?.expired ? 'Your login expired' : 'Not logged in', c: settings.loggedIn
        ? <button className="btn" onClick={() => api.auth.logout()}>Log Out</button>
        : <button className="btn light" onClick={() => onLogin?.()}>Log In</button> },
      { t: 'Plan', d: settings.usageToday?.plan === 'max' ? 'Command MAX' : 'Command Free', c: <button className="btn" onClick={() => setTab('plan')}>Manage</button> },
      { t: 'Upgrade to Command MAX', d: '20× the daily usage of Free, Max effort on every model and early access to new models.', c: <button className="btn grad" onClick={() => api.shell.openExternal(SITE)}><ArrowUpCircle size={13} /> Upgrade</button> },
    ] },
    { tab: 'general', title: 'Command line', rows: [
      { t: 'Command Terminal', d: 'After installing, open a new terminal in any project folder and type cmdr to work with Command from the command line.', c: <CliControl /> },
    ] },
    { tab: 'general', title: 'Startup', rows: [
      { t: 'Tips', d: 'Show rotating tips on the empty screen', c: <Toggle on={settings.showTips !== false} onChange={set('showTips')} /> },
      { t: 'Reopen last project', d: 'Open the project you were last working on when Command starts', c: <Toggle on={settings.reopenLastProject !== false} onChange={set('reopenLastProject')} /> },
    ] },
    { tab: 'general', title: 'Notifications', rows: [
      { t: 'System Notifications', d: 'Show a Windows notification when Command finishes or needs approval while Command is in the background', c: <Toggle on={settings.systemNotifications !== false} onChange={set('systemNotifications')} /> },
      { t: 'Completion Sound', d: 'Play a sound when Command finishes or needs attention', c: <Toggle on={!!settings.completionSound} onChange={set('completionSound')} /> },
      { t: 'System Tray Icon', d: 'Show Command in the system tray', c: <Toggle on={!!settings.trayIcon} onChange={set('trayIcon')} /> },
    ] },
    { tab: 'general', title: 'Updates', rows: [
      { t: 'Send Crash Reports', d: 'When something breaks, send the error (no code or chats) to Command so it can be fixed', c: <Toggle on={!!settings.crashReports} onChange={set('crashReports')} /> },
      { t: 'Logs', d: 'Error log for troubleshooting', c: <button className="btn" onClick={() => api.log.openFolder()}>Open Logs Folder</button> },
      { t: 'Automatic Updates', d: 'Download new versions of Command in the background and install them on restart', c: <Toggle on={settings.autoUpdate !== false} onChange={set('autoUpdate')} /> },
      { t: `Version ${info?.version || ''}`, d: 'Check GitHub for a newer release', c: <UpdateControl /> },
    ] },

    { tab: 'appearance', title: 'Window', rows: [
      { t: 'Interface Scale', d: 'Size of the whole interface', c: <Select value={String(settings.uiScale || 100)} options={[['90', '90%'], ['100', '100%'], ['110', '110%'], ['125', '125%']]} onChange={(v) => onChange({ uiScale: Number(v) })} /> },
    ] },
    { tab: 'appearance', title: 'Editor', rows: [
      { t: 'Font Size', d: 'Code editor font size (Ctrl+= / Ctrl+-)', c: <Stepper value={settings.fontSize || 14} min={10} max={28} onChange={set('fontSize')} /> },
      { t: 'Minimap', d: 'Show the code overview on the right of the editor', c: <Toggle on={settings.minimap !== false} onChange={set('minimap')} /> },
      { t: 'Word Wrap', d: 'Wrap long lines in the editor', c: <Toggle on={!!settings.wordWrap} onChange={set('wordWrap')} /> },
    ] },

    { tab: 'plan', title: null, custom: 'plan', rows: [{ t: 'Plan Command Free MAX upgrade', d: '' }] },
    { tab: 'plan', title: 'Today', custom: 'daily', rows: [{ t: 'Daily usage limit resets midnight credits', d: '' }] },
    { tab: 'plan', title: 'What uses more', custom: 'costs', rows: [{ t: 'Usage cost Build Plan Ask models', d: '' }] },
    { tab: 'plan', title: 'All-time usage on this PC', custom: 'usage', rows: [{ t: 'Usage requests tokens', d: '' }] },

    { tab: 'agents', title: 'Defaults', rows: [
      { t: 'Default Mode', d: 'Build edits files and runs commands; Plan brainstorms on Colossus 2.1; Ask only reads and answers', c: <Select value={settings.mode || 'build'} options={(info?.modes || []).map((m) => [m.id, m.name])} onChange={set('mode')} /> },
      { t: 'Default Effort', d: 'How hard Command works on each request', c: <Select value={settings.effort || 'normal'} options={(info?.efforts || []).map((e) => [e.id, e.name])} onChange={set('effort')} /> },
      { t: 'Max Steps per Request', d: 'Command stops after this many model turns in one request', c: <Stepper value={settings.maxSteps || 60} min={5} max={500} onChange={set('maxSteps')} /> },
    ] },
    { tab: 'agents', title: 'Safety', rows: [
      { t: 'Auto-run Commands', d: 'Let Command run terminal commands without asking first. Off by default.', c: <Toggle on={!!settings.autoRunCommands} onChange={set('autoRunCommands')} /> },
      { t: 'Plugin Actions', d: 'When a plugin wants to change something (send an email, create a design, open an issue). Reading is always allowed.', c: <Select value={settings.pluginActions || 'ask'} options={[['ask', 'Ask each time'], ['allow', 'Always allow']]} onChange={set('pluginActions')} /> },
    ] },
    { tab: 'network', title: 'Web', rows: [
      { t: 'Web Access', d: 'Let Command search the web and read pages — docs, error messages, release notes', c: <Select value={settings.webAccess || 'ask'} options={[['ask', 'Ask each time'], ['allow', 'Always allow'], ['off', 'Off']]} onChange={set('webAccess')} /> },
    ] },
    { tab: 'intel', title: 'Editor', rows: [
      { t: 'Tab Autocomplete', d: 'Grey suggestions as you type, accepted with Tab. Uses Colossus 2.1 and a small amount of usage.', c: <Toggle on={settings.tabAutocomplete !== false} onChange={set('tabAutocomplete')} /> },
    ] },
    { tab: 'intel', title: 'Agent memory', rows: [
      { t: 'Context Window', d: 'When a chat gets too long, Command compacts it — trims old tool output and summarises earlier work — so every request fits. Auto uses the model server’s own limit; a smaller size saves usage', c: <Select value={String(settings.contextWindow ?? -1)} options={[['-1', 'Auto'], ['8000', '8k'], ['12000', '12k'], ['16000', '16k'], ['32000', '32k'], ['64000', '64k'], ['128000', '128k']]} onChange={(v) => set('contextWindow')(Number(v))} /> },
    ] },

    { tab: 'models', title: null, custom: 'server', rows: [{ t: 'Model providers add provider OpenAI API key Grok xAI Anthropic models', d: '' }] },
    { tab: 'api', title: null, custom: 'api', rows: [{ t: 'API keys balance buy usage developers external apps', d: '' }] },

    { tab: 'keys', title: null, rows: commands.filter((c) => c.kbd).map((c) => ({ t: c.label, d: '', c: <span className="kbd-chip mono">{fmtKbd(c.kbd)}</span> })) },
  ];
  // Command Bot has no code tools: no code intelligence, command line, projects or coding modes.
  const BOT_HIDE = new Set(['Command line', 'Code Intelligence']);
  // Another AI in use: its own models are picked in the chat box, so the Colossus list steps aside.
  const otherAI = settings.provider && settings.provider !== 'unsloth';
  const shownSections = otherAI ? allSections.filter((x) => x.title !== 'Command models') : allSections;
  const sections = BOT
    ? shownSections.filter((x) => x.tab !== 'intel' && !BOT_HIDE.has(x.title)).map((x) => ({ ...x, rows: (x.rows || []).filter((r) => !/^(Reopen last project|Default Mode)$/.test(r.t)).map((r) => ({ ...r, d: typeof r.d === 'string' ? r.d.replaceAll('Command', APP_NAME) : r.d })) }))
    : shownSections;

  const query = q.trim().toLowerCase();
  const visible = query
    ? sections.map((s) => ({ ...s, rows: s.rows.filter((r) => `${r.t} ${r.d} ${s.title || ''}`.toLowerCase().includes(query)) })).filter((s) => s.rows.length)
    : sections.filter((s) => s.tab === tab);

  const usageRows = models.map((m) => ({ m, u: settings.usage?.[m.id] || { requests: 0, inputTokens: 0, outputTokens: 0 } }));
  const totals = usageRows.reduce((a, { u }) => ({ requests: a.requests + u.requests, inputTokens: a.inputTokens + u.inputTokens, outputTokens: a.outputTokens + u.outputTokens }), { requests: 0, inputTokens: 0, outputTokens: 0 });

  const renderCustom = (s) => {
    if (s.custom === 'api') return <ApiSettings settings={settings} onLogin={onLogin} />;
    if (s.custom === 'server') return <ProvidersPanel settings={settings} onChange={onChange} />;
    if (s.custom === 'plan') return (
      <div className="plan-grid">
        <div className="set-card plan">
          <div className="label">Current plan</div>
          <div className="plan-name">{settings.usageToday?.plan === 'max' ? 'Command MAX' : 'Command Free'}</div>
          <div className="set-note">{settings.usageToday?.plan === 'max' ? '20× the daily usage of Free.' : `${fmt(info?.plans?.free?.daily || 0)} credits a day. Resets at midnight.`}</div>
        </div>
        <div className="gold-glass plan">
          <div className="gt">Command MAX</div>
          <div className="gs">Everything Command can do, at full effort.</div>
          <ul>{['20× the daily usage of Free', 'Max effort on every model', 'Early access to new models'].map((t) => <li key={t}><Check size={12} /> {t}</li>)}</ul>
          <button className="btn black" style={{ width: '100%' }} onClick={() => api.shell.openExternal(SITE)}><ArrowUpCircle size={13} /> Upgrade</button>
        </div>
      </div>
    );
    if (s.custom === 'daily') {
      const u = settings.usageToday || { used: 0, limit: 1, percent: 0, left: 1, resetsAt: Date.now(), byMode: {} };
      const at = new Date(u.resetsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return (
        <div className="set-card" style={{ padding: '14px 16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{Math.round(u.percent)}% used</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-3)' }}>{u.planName || 'Free'} · {fmt(Math.round(Math.min(u.used, u.limit)))} / {fmt(u.limit)} credits</div>
          </div>
          <div className={'usage-meter' + (u.percent >= 85 ? ' low' : '')}><span style={{ width: `${u.percent}%` }} /></div>
          <div className="usage-meta">
            <span>{u.left > 0 ? `Resets at ${at}` : `Out of usage — chat is back at ${at}`}</span>
            <span>{(info?.modes || []).map((m) => `${m.name} ${fmt(Math.round(u.byMode?.[m.id] || 0))}`).join(' · ')}</span>
          </div>
        </div>
      );
    }
    if (s.custom === 'costs') {
      const w = (x) => `${x}×`;
      return (
        <div className="set-card" style={{ padding: '12px 16px 14px' }}>
          <div className="set-note" style={{ margin: 0 }}>Each request uses credits based on its length. Build uses the most; Plan and Ask use much less. Bigger models use more.</div>
          <div className="cost-grid">
            {(info?.modes || []).map((m) => <div key={m.id} className="c"><div className="n">{m.name} mode</div><div className="v">{w(m.weight)} {m.id === 'plan' ? '· on Colossus 2.1' : ''}</div></div>)}
          </div>
          <div className="cost-grid">
            {models.filter((m) => m.weight).map((m) => <div key={m.id} className="c"><div className="n">{m.hidden ? 'UltraCode' : m.name}</div><div className="v">{w(m.weight)}</div></div>)}
          </div>
        </div>
      );
    }
    if (s.custom === 'usage') return (
      <div className="set-card">
        <div className="usage-row head"><span>Model</span><span>Requests</span><span>Input tokens</span><span>Output tokens</span></div>
        {usageRows.map(({ m, u }) => (
          <div key={m.id} className="usage-row"><span>{m.hidden ? 'UltraCode' : m.name}</span><span>{fmt(u.requests)}</span><span>{fmt(u.inputTokens)}</span><span>{fmt(u.outputTokens)}</span></div>
        ))}
        <div className="usage-row total"><span>Total</span><span>{fmt(totals.requests)}</span><span>{fmt(totals.inputTokens)}</span><span>{fmt(totals.outputTokens)}</span></div>
        <div className="set-row"><div className="set-txt stack"><div className="d">Counted on this PC from what your model server reports.</div></div><button className="btn" onClick={() => onChange({ usage: {} })}><RotateCcw size={12} /> Reset</button></div>
      </div>
    );
    return null;
  };

  return (
    <div className="settings-page">
      <aside className="set-nav">
        {onBack && <button className="set-back" onClick={onBack}><ArrowLeft size={15} /> Back to app</button>}
        <div className="set-search">
          <Search size={14} />
          <input placeholder="Search Settings" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <nav>
          {NAV.filter((n) => !BOT || n.id !== 'intel').map((n) => (
            <button key={n.id} className={'set-nav-item' + (!query && tab === n.id ? ' active' : '')} onClick={() => (n.external ? api.shell.openExternal(n.external) : (setTab(n.id), setQ('')))}>
              <n.I size={16} /> {n.label} {n.external && <ArrowUpRight size={13} className="ext" />}
            </button>
          ))}
        </nav>
        <div className="set-foot">{footer}</div>
      </aside>
      <main className="set-main">
        <div className="set-inner">
          {!query && tab === 'general' && !settings.configured && (
            <div className="set-banner">
              <div><div className="t">Connect to Command</div><div className="d">Log in to use Command's models, or add your own provider with an API key.</div></div>
              <button className="btn" onClick={() => setTab('models')}>Model Providers</button>
            </div>
          )}
          <h1 className="set-title">{query ? `Results for “${q}”` : NAV.find((n) => n.id === tab)?.label}</h1>
          {visible.length === 0 && <div className="set-note">No settings match.</div>}
          {visible.map((s, i) => (
            <section key={i} className="set-section">
              {(s.title || query) && <div className="set-sec-title">{query ? `${NAV.find((n) => n.id === s.tab)?.label}${s.title ? ' · ' + s.title : ''}` : s.title}</div>}
              {s.custom && !query ? renderCustom(s) : s.custom ? (
                <div className="set-card"><div className="set-row"><div className="set-txt stack"><div className="t">{s.title || 'Plan'}</div></div><button className="btn" onClick={() => { setTab(s.tab); setQ(''); }}>Open</button></div></div>
              ) : (
                <div className="set-card">
                  {s.rows.map((r, j) => (
                    <div key={j} className={'set-row' + (r.full ? ' col' : '')}>
                      <div className="set-txt">{r.icon && <span className="row-ic">{r.icon}</span>}<div><div className="t">{r.t}</div>{r.d && <div className="d">{r.d}</div>}</div></div>
                      {r.c}
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
          {!query && tab === 'about' && (
            <>
              <h2 className="set-title">Updates</h2>
              <div className="set-card">
                <div className="set-row">
                  <div className="set-txt stack"><div className="t">Command {info?.version}</div><div className="d">Updates download in the background and install when you restart.</div></div>
                  <UpdateControl />
                </div>
                <div className="set-row">
                  <div className="set-txt stack"><div className="t">What’s new</div><div className="d">Every version and what changed in it.</div></div>
                  <button className="btn" onClick={() => api.shell.openExternal('https://github.com/KSTRLAI/KSTRL/releases')}>Release notes <ExternalLink size={12} /></button>
                </div>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
