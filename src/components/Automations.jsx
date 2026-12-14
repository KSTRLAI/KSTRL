import React, { useEffect, useRef, useState } from 'react';
import AgentAvatar, { AGENT_SHAPES, AGENT_COLORS, defaultLook } from './AgentAvatar.jsx';
import ChatView from './ChatView.jsx';
import { useChats, chats as store } from '../lib/chatStore.js';
import { Plus, Play, Trash2, X, Search, Loader2, Sparkles, ChevronRight, RotateCcw, Folder, FileText, SquareTerminal, Globe, Monitor } from 'lucide-react';
import { BOT, APP_NAME, DEFAULT_ACCESS, accessOf } from '../lib/flavor.js';

const SCHEDULES = [
  ['manual', 'When I click Run'],
  ['startup', `When ${APP_NAME} starts`],
  ['hourly', 'Every hour'],
  ['daily', 'Every day at…'],
  ['weekdays', 'Weekdays at…'],
];

export function describeSchedule(a) {
  const s = a.schedule || { type: 'manual' };
  if (s.type === 'daily') return `Every day at ${s.time || '09:00'}`;
  if (s.type === 'weekdays') return `Weekdays at ${s.time || '09:00'}`;
  return (SCHEDULES.find(([v]) => v === s.type) || SCHEDULES[0])[1];
}

const base = (p) => (p ? p.split(/[\\/]/).pop() : 'No project');

// Decides which automations are due. Runs every 30s while Kestrel Code is open.
export function useAutomationScheduler(settings, run) {
  const ref = useRef({ settings, run, started: false });
  ref.current.settings = settings;
  ref.current.run = run;
  useEffect(() => {
    const tick = (startup) => {
      const { settings: s, run: r } = ref.current;
      const now = new Date();
      for (const a of s.automations || []) {
        if (!a.enabled) continue;
        const t = a.schedule?.type || 'manual';
        const last = a.lastRun || 0;
        let due = false;
        if (t === 'startup') due = startup;
        else if (t === 'hourly') due = now - last >= 60 * 60 * 1000;
        else if (t === 'daily' || t === 'weekdays') {
          const [h, m] = (a.schedule.time || '09:00').split(':').map(Number);
          const at = new Date(now); at.setHours(h, m, 0, 0);
          const weekday = now.getDay() >= 1 && now.getDay() <= 5;
          due = now >= at && last < at.getTime() && (t === 'daily' || weekday);
        }
        if (due) r(a, 'schedule');
      }
    };
    const first = setTimeout(() => { if (!ref.current.started) { ref.current.started = true; tick(true); } }, 4000);
    const iv = setInterval(() => tick(false), 30000);
    return () => { clearTimeout(first); clearInterval(iv); };
  }, []);
}

const ACCESS = [
  ['off', 'Off', 'Works in its project only'],
  ['ask', 'Asks each time', 'Sees your screen; asks before each action'],
  ['session', 'Allowed per run', 'You approve once when a run starts'],
];

// Kestrel Bot: what an agent may reach on this computer, one switch per kind.
const FILES = [['off', 'Off'], ['read', 'Read'], ['edit', 'Read and edit']];
const TERMINAL = [['off', 'Off'], ['ask', 'Asks each time'], ['auto', 'Runs without asking']];
const WEB = [['on', 'On'], ['off', 'Off']];
const SCREEN = [['off', 'Off'], ['ask', 'Asks each time'], ['session', 'Allowed per run']];

function AccessCard({ agent, names, folders, onPatch, onPickFolder }) {
  const acc = accessOf(agent);
  const set = (k) => (e) => onPatch({ access: { ...acc, [k]: e.target.value } });
  const needsFolder = acc.files !== 'off' || acc.terminal !== 'off';
  const row = (Icon, label, value, onChange, opts, hint) => (
    <div className="pf-line ac-line" title={hint}>
      <span className="ac-k"><Icon size={14} /> {label}</span>
      <select className="pf-select" value={value} onChange={onChange}>{opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
    </div>
  );
  return (
    <div className="pf-card">
      <div className="pf-line ac-line">
        <span className="ac-k"><Folder size={14} /> Folder</span>
        <select className="pf-select" value={agent.project || ''} onChange={(e) => (e.target.value === '__pick' ? onPickFolder() : onPatch({ project: e.target.value || null }))}>
          <option value="">{needsFolder ? 'Choose…' : 'None'}</option>
          {folders.map((p) => <option key={p} value={p}>{names[p] || base(p)}</option>)}
          <option value="__pick">Choose a folder…</option>
        </select>
      </div>
      {row(FileText, 'Files', acc.files, set('files'), FILES, 'Read, search and change files in its folder')}
      {row(SquareTerminal, 'Terminal', acc.terminal, set('terminal'), TERMINAL, 'Run commands in its folder')}
      {row(Globe, 'Web', acc.web, set('web'), WEB, 'Search the web and read pages')}
      {row(Monitor, 'Screen', agent.computer || 'off', (e) => onPatch({ computer: e.target.value }), SCREEN, 'See your screen and use the mouse and keyboard')}
      {needsFolder && !agent.project && <div className="ac-warn">Choose a folder for its files and commands.</div>}
    </div>
  );
}

// ---------- Create / edit an agent: name, shape and colour ----------
export function AgentDialog({ initial, onSave, onCancel }) {
  const [name, setName] = useState(initial?.name || '');
  const [shape, setShape] = useState(initial?.shape || 'heart');
  const [color, setColor] = useState(initial?.color || '#f0399a');
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); const k = (e) => e.key === 'Escape' && onCancel(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onCancel]);
  const ok = name.trim().length > 0;
  const save = () => ok && onSave({ name: name.trim().slice(0, 40), shape, color });
  return (
    <div className="ad-overlay" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="ad">
        <div className="ad-head"><span>{initial ? 'Edit agent' : 'Create new Agent'}</span><button className="icon-btn" onClick={onCancel}><X size={17} /></button></div>
        <div className="ad-body">
          <div className="ad-preview"><AgentAvatar shape={shape} color={color} size={118} /></div>
          <input ref={ref} className="ad-name" placeholder="Name your Agent" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
          <div className="ad-shapes">
            {AGENT_SHAPES.map((k) => <button key={k} className={'ad-shape' + (k === shape ? ' on' : '')} title={k} onClick={() => setShape(k)}><AgentAvatar shape={k} color={color} size={40} /></button>)}
          </div>
          <div className="ad-colors">
            {AGENT_COLORS.map((c) => <button key={c} className={'ad-color' + (c === color ? ' on' : '')} style={{ background: c }} title={c} onClick={() => setColor(c)} />)}
          </div>
        </div>
        <div className="ad-foot">
          <button className="btn ad-cancel" onClick={onCancel}>Cancel</button>
          <button className="btn grad ad-create" disabled={!ok} onClick={save}>{initial ? 'Save' : 'Create'}</button>
        </div>
      </div>
    </div>
  );
}

// A small "computer" picture for the profile panel: asleep when access is off.
function ComputerTile({ on }) {
  return (
    <svg className="pf-pc" viewBox="0 0 80 52" width="80" height="52" aria-hidden="true">
      <rect x="1" y="1" width="78" height="50" rx="9" fill={on ? '#22304f' : '#2c2c2c'} stroke={on ? '#3868f0' : '#3a3a3a'} />
      {on
        ? <><rect x="33" y="19" width="5" height="11" rx="2.5" fill="#cfe0ff" /><rect x="42" y="19" width="5" height="11" rx="2.5" fill="#cfe0ff" /></>
        : <><rect x="32" y="25" width="7" height="3" rx="1.5" fill="#8a8a8a" /><rect x="42" y="25" width="7" height="3" rx="1.5" fill="#8a8a8a" /><text x="58" y="16" fill="#8a8a8a" fontSize="9" fontFamily="system-ui">z</text><text x="63" y="11" fill="#6a6a6a" fontSize="7" fontFamily="system-ui">z</text></>}
    </svg>
  );
}

const lastLine = (chat) => {
  if (!chat) return '';
  for (let i = chat.items.length - 1; i >= 0; i--) {
    const it = chat.items[i];
    if (it.type === 'user') return it.text;
    const t = (it.blocks || []).filter((b) => b.kind === 'text').map((b) => b.text).join(' ');
    if (t) return t;
  }
  return '';
};

export default function AutomationsPage({ info, settings, workspace, onChange, onRun, chatProps, beforeSend, onToast, onPickFolder }) {
  const list = (settings.automations || []).map((a) => (a.shape ? a : { ...a, ...defaultLook(a.id + a.name) }));
  const cs = useChats();
  const [creating, setCreating] = useState(false);
  const [editingLook, setEditingLook] = useState(false);
  const [q, setQ] = useState(null);
  const [tab, setTab] = useState('activity');
  const [panel, setPanel] = useState(true);
  const selId = list.some((a) => a.id === settings.lastAgentId) ? settings.lastAgentId : list[0]?.id;
  const sel = list.find((a) => a.id === selId) || null;
  const names = settings.projectNames || {};
  const projects = [...new Set([...(settings.recentFolders || []), ...(sel?.project ? [sel.project] : [])])];

  // The selected agent's conversation is the active chat while this page is open.
  useEffect(() => { if (sel) store.agentChat(sel); }, [selId]); // eslint-disable-line

  const save = (a) => onChange({ automations: list.some((x) => x.id === a.id) ? list.map((x) => (x.id === a.id ? a : x)) : [...list, a] });
  const patch = (p) => sel && save({ ...sel, ...p });
  const select = (a) => { onChange({ lastAgentId: a.id }); store.agentChat(a); setTab('activity'); };
  const create = ({ name, shape, color }) => {
    const a = { id: 'agent-' + Date.now().toString(36), name, shape, color, prompt: '', project: BOT ? null : workspace?.root || null, schedule: { type: 'manual' }, mode: 'build', model: 'auto', computer: BOT ? 'off' : 'ask', ...(BOT ? { access: { ...DEFAULT_ACCESS } } : {}), enabled: true, lastRun: Date.now() };
    onChange({ automations: [...list, a], lastAgentId: a.id });
    store.agentChat(a);
    setCreating(false);
    setTab('instructions');
  };
  const remove = () => {
    if (!sel || !confirm(`Delete the agent “${sel.name}”? Its conversation is deleted too.`)) return;
    const c = cs.chats.find((x) => x.agentId === sel.id);
    if (c) store.close(c.id);
    const rest = list.filter((x) => x.id !== sel.id);
    onChange({ automations: rest, lastAgentId: rest[0]?.id || null });
  };
  // Choose a folder for the selected agent (and optionally switch on access at the same time).
  const pickFolder = async (extra = {}) => {
    const r = await onPickFolder?.();
    if (r?.root) patch({ project: r.root, ...(Object.keys(extra).length ? { access: { ...accessOf(sel), ...extra } } : {}) });
  };
  const shown = list.filter((a) => !q || a.name.toLowerCase().includes(q.toLowerCase()));
  const chatOf = (a) => cs.chats.find((c) => c.agentId === a.id);
  const suggestions = sel && !(sel.hideSuggestions) ? [
    ...(!sel.prompt ? [['Give it standing instructions', () => setTab('instructions')]] : []),
    ...((sel.schedule?.type || 'manual') === 'manual' && sel.prompt ? [['Run it on a schedule', () => document.getElementById('pf-sched')?.focus()]] : []),
    ...(BOT && accessOf(sel).files === 'off' ? [['Let it use your files', () => (sel.project ? patch({ access: { ...accessOf(sel), files: 'read' } }) : pickFolder({ files: 'read' }))]] : []),
    ...((sel.computer || 'off') === 'off' ? [[BOT ? 'Let it see and use your screen' : 'Let it use your computer', () => patch({ computer: 'ask' })]] : []),
  ] : [];

  return (
    <div className={'bots' + (sel && panel ? ' with-panel' : '')}>
      <aside className="bots-list">
        <div className="bl-top">
          <span className="bl-title">Agents</span>
          <button className="bl-btn" title="Search agents" onClick={() => setQ(q === null ? '' : null)}><Search size={17} /></button>
          <button className="bl-btn" title="Create new Agent" onClick={() => setCreating(true)}><Plus size={18} /></button>
        </div>
        {q !== null && <input className="input bl-search" autoFocus placeholder="Search agents" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQ(null)} />}
        <div className="bl-rows">
          {shown.map((a) => {
            const c = chatOf(a);
            return (
              <button key={a.id} className={'bl-row' + (a.id === selId ? ' on' : '')} onClick={() => select(a)}>
                <AgentAvatar shape={a.shape} color={a.color} size={44} />
                <span className="bl-txt">
                  <span className="n">{a.name}{c?.running && <Loader2 size={12} className="spin" />}</span>
                  <span className="p">{lastLine(c) || a.prompt || 'New agent — say hi'}</span>
                </span>
              </button>
            );
          })}
          {list.length === 0 && (
            <div className="bl-empty">
              <div>No agents yet.</div>
              <button className="btn grad" onClick={() => setCreating(true)}><Plus size={14} /> New agent</button>
            </div>
          )}
        </div>
      </aside>

      <section className="bots-chat">
        {sel ? (
          <>
            <button className="bc-pill" onClick={() => setPanel(true)} title="Show profile"><AgentAvatar shape={sel.shape} color={sel.color} size={22} /> {sel.name}</button>
            <ChatView key={sel.id} variant="home" {...chatProps} agent={sel} beforeSend={() => beforeSend(sel)} />
          </>
        ) : (
          <div className="bc-none">
            <div className="bc-avs">{['heart', 'sparkle', 'round', 'flower'].map((k, i) => <AgentAvatar key={k} shape={k} color={AGENT_COLORS[[9, 6, 7, 4][i]]} size={46} />)}</div>
            <h2>Make your own agents</h2>
            <p>Give each one a job — in your projects, or on your computer when you allow it. Chat with them, or let them run on a schedule.</p>
            <button className="btn grad" onClick={() => setCreating(true)}><Plus size={14} /> New agent</button>
          </div>
        )}
      </section>

      {sel && panel && (
        <aside className="bots-profile">
          <button className="pf-close" title="Hide" onClick={() => setPanel(false)}><X size={17} /></button>
          <button className="pf-av" title="Change look" onClick={() => setEditingLook(true)}><AgentAvatar shape={sel.shape} color={sel.color} size={84} /></button>
          <div className="pf-name">{sel.name}</div>
          <div className="pf-tabs">
            <button className={tab === 'activity' ? 'on' : ''} onClick={() => setTab('activity')}>Activity</button>
            <button className={tab === 'instructions' ? 'on' : ''} onClick={() => setTab('instructions')}>Instructions</button>
          </div>
          {tab === 'activity' ? (
            <div className="pf-scroll">
              {suggestions.length > 0 && (
                <>
                  <div className="pf-h"><span>Suggested</span><button className="link" onClick={() => patch({ hideSuggestions: true })}>Hide</button></div>
                  <div className="pf-card">{suggestions.map(([t, fn]) => <button key={t} className="pf-sug" onClick={fn}><Sparkles size={15} /><span>{t}</span><ChevronRight size={15} /></button>)}</div>
                </>
              )}
              {BOT && <><div className="pf-h"><span>Access</span></div>
              <AccessCard agent={sel} names={names} folders={projects} onPatch={patch} onPickFolder={() => pickFolder()} /></>}
              {!BOT && <><div className="pf-h"><span>Computer</span></div>
              <div className="pf-card pf-pc-card">
                <div className="pf-pc-txt">
                  <div className="t">Your computer</div>
                  <select className="pf-select" value={sel.computer || 'off'} onChange={(e) => patch({ computer: e.target.value })}>
                    {ACCESS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                  <div className="d">{ACCESS.find(([v]) => v === (sel.computer || 'off'))[2]}</div>
                </div>
                <ComputerTile on={(sel.computer || 'off') !== 'off'} />
              </div></>}
              <div className="pf-h"><span>Runs</span></div>
              <div className="pf-card">
                <div className="pf-line"><span>When</span>
                  <select id="pf-sched" className="pf-select" value={sel.schedule?.type || 'manual'} onChange={(e) => patch({ schedule: { ...(sel.schedule || {}), type: e.target.value }, lastRun: Date.now() })}>
                    {SCHEDULES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
                {(sel.schedule?.type === 'daily' || sel.schedule?.type === 'weekdays') && (
                  <div className="pf-line"><span>Time</span><input className="pf-select" type="time" value={sel.schedule.time || '09:00'} onChange={(e) => patch({ schedule: { ...sel.schedule, time: e.target.value }, lastRun: Date.now() })} /></div>
                )}
                {!BOT && <div className="pf-line"><span>Project</span>
                  <select className="pf-select" value={sel.project || ''} onChange={(e) => patch({ project: e.target.value || null })}>
                    <option value="">None</option>
                    {projects.map((p) => <option key={p} value={p}>{names[p] || base(p)}</option>)}
                  </select>
                </div>}
                {sel.ran && sel.lastRun ? <div className="pf-line"><span>Last run</span><span className="v">{new Date(sel.lastRun).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></div> : null}
              </div>
              <div className="pf-actions">
                <button className="btn grad" disabled={!sel.prompt || chatOf(sel)?.running} title={sel.prompt ? 'Do its task now' : 'Give it instructions first'} onClick={() => onRun(sel, 'manual')}><Play size={13} fill="currentColor" /> Run</button>
                <button className="icon-btn" title="Clear chat" disabled={!chatOf(sel)?.items.length || chatOf(sel)?.running} onClick={() => store.clearAgentChat(sel.id)}><RotateCcw size={15} /></button>
              </div>
            </div>
          ) : (
            <div className="pf-scroll">
              <div className="pf-h"><span>Standing instructions</span></div>
              <textarea key={sel.id} className="input pf-instr" rows={9} defaultValue={sel.prompt || ''} placeholder={'What is this agent for? It follows these in every chat, and does them when you press Run or on its schedule.\n\ne.g. Every morning, check my project for outdated packages, update the safe ones, run the tests and tell me what changed.'} onBlur={(e) => e.target.value.trim() !== (sel.prompt || '') && patch({ prompt: e.target.value.trim() })} />
              <div className="pf-card">
                <div className="pf-line"><span>Model</span>
                  <select className="pf-select" value={sel.model || 'auto'} onChange={(e) => patch({ model: e.target.value })}>
                    <option value="auto">Same as chat</option>
                    {(info?.models || []).filter((m) => !m.hidden).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </div>
                <div className="pf-line"><span>Name and look</span><button className="link" onClick={() => setEditingLook(true)}>Edit</button></div>
              </div>
              <div className="pf-actions"><button className="icon-btn danger" title="Delete agent" onClick={remove}><Trash2 size={15} /></button></div>
            </div>
          )}
        </aside>
      )}

      {creating && <AgentDialog onSave={create} onCancel={() => setCreating(false)} />}
      {editingLook && sel && <AgentDialog initial={sel} onSave={(look) => { patch(look); setEditingLook(false); }} onCancel={() => setEditingLook(false)} />}
    </div>
  );
}
