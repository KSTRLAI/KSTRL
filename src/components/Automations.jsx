import React, { useEffect, useRef, useState } from 'react';
import { Plus, Play, Pencil, Trash2, Bot, Clock, Folder, X, Monitor, ShieldCheck } from 'lucide-react';

const SCHEDULES = [
  ['manual', 'When I click Run'],
  ['startup', 'When Kestrel Code starts'],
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
  ['off', 'Off', 'Works in the project only: files, commands and plugins.'],
  ['ask', 'Ask each time', 'Sees your screen; asks before every click, keystroke or app it opens.'],
  ['session', 'Allow for the run', 'You approve once when it starts; then it works on its own until done or stopped.'],
];

const TEMPLATES = [
  { name: 'Downloads tidy-up', prompt: 'Open my Downloads folder and sort the files into subfolders by type (Images, Documents, Installers, Archives, Other). Don’t delete anything. Tell me what you moved.', computer: 'ask', schedule: { type: 'manual' } },
  { name: 'App tester', prompt: 'Start the app in this project, open it in the browser, click through the main screens and forms, and report anything that looks broken, with steps to reproduce.', computer: 'ask', schedule: { type: 'manual' } },
  { name: 'Morning dependency check', prompt: 'Check for outdated packages, update the safe ones, run the tests and summarize what changed.', computer: 'off', schedule: { type: 'weekdays', time: '09:00' } },
];

function Editor({ initial, info, settings, onSave, onCancel }) {
  const [a, setA] = useState(initial);
  const [more, setMore] = useState(false);
  const up = (patch) => setA((x) => ({ ...x, ...patch }));
  const projects = [...new Set([...(settings.recentFolders || []), ...(a.project ? [a.project] : [])])];
  const names = settings.projectNames || {};
  return (
    <div className="ag-editor">
      <div className="ag-ed-head"><span>{initial.name ? 'Edit agent' : 'New agent'}</span><button className="icon-btn" onClick={onCancel}><X size={15} /></button></div>
      <input className="input" autoFocus placeholder="Name, e.g. Inbox helper" value={a.name} onChange={(e) => up({ name: e.target.value })} />
      <textarea className="input" rows={4} placeholder="What should this agent do? Be specific, e.g. “Open Outlook, find this week’s invoices and save their PDFs to Documents/Invoices.”" value={a.prompt} onChange={(e) => up({ prompt: e.target.value })} />
      <div className="ag-field">
        <div className="ag-label">Computer access</div>
        <div className="ag-access">
          {ACCESS.map(([v, t, d]) => (
            <button key={v} className={'ag-opt' + ((a.computer || 'off') === v ? ' on' : '')} onClick={() => up({ computer: v })}>
              <span className="t">{v !== 'off' && <Monitor size={13} />} {t}</span><span className="d">{d}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="ag-grid">
        <label><span className="ag-label">Runs</span>
          <select className="input" value={a.schedule.type} onChange={(e) => up({ schedule: { ...a.schedule, type: e.target.value } })}>
            {SCHEDULES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        {(a.schedule.type === 'daily' || a.schedule.type === 'weekdays') && (
          <label><span className="ag-label">Time</span><input className="input" type="time" value={a.schedule.time || '09:00'} onChange={(e) => up({ schedule: { ...a.schedule, time: e.target.value } })} /></label>
        )}
        <label><span className="ag-label">Project</span>
          <select className="input" value={a.project || ''} onChange={(e) => up({ project: e.target.value || null })}>
            <option value="">None</option>
            {projects.map((p) => <option key={p} value={p}>{names[p] || base(p)}</option>)}
          </select>
        </label>
        {more && (
          <label><span className="ag-label">Model</span>
            <select className="input" value={a.model} onChange={(e) => up({ model: e.target.value })}>
              <option value="auto">Auto</option>
              {(info?.models || []).filter((m) => !m.hidden).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {!more && <button className="link ag-more" onClick={() => setMore(true)}>More options</button>}
      {(a.computer || 'off') !== 'off' && <div className="ag-note"><ShieldCheck size={14} /><span>While it works, Kestrel Code steps aside and a bar at the top of your screen shows what it’s doing, with <b>Stop</b> ({navigator.platform.startsWith('Mac') ? '⌘⌥Esc' : 'Ctrl+Alt+Esc'}). It never types passwords or payment details. Works best with a model that can see images.</span></div>}
      {a.schedule.type !== 'manual' && <div className="ag-note"><Clock size={14} /><span>Scheduled runs happen while Kestrel Code is open.{(a.computer || 'off') !== 'off' ? ' Computer access still waits for your OK in the chat.' : ''}</span></div>}
      <div className="ag-ed-foot">
        <button className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn grad" disabled={!a.name.trim() || !a.prompt.trim()} onClick={() => onSave({ ...a, name: a.name.trim(), prompt: a.prompt.trim(), mode: 'build' })}>Save agent</button>
      </div>
    </div>
  );
}

export default function AutomationsPage({ info, settings, workspace, onChange, onRun }) {
  const list = settings.automations || [];
  const [editing, setEditing] = useState(null);
  const names = settings.projectNames || {};
  const save = (a) => {
    const exists = list.some((x) => x.id === a.id);
    const prev = list.find((x) => x.id === a.id);
    // Start counting from now so a schedule never fires the moment it's saved.
    const fresh = !exists || JSON.stringify(prev.schedule) !== JSON.stringify(a.schedule) ? { ...a, lastRun: Date.now() } : a;
    onChange({ automations: exists ? list.map((x) => (x.id === a.id ? fresh : x)) : [...list, fresh] });
    setEditing(null);
  };
  const blank = (t = {}) => ({ id: 'agent-' + Date.now().toString(36), name: '', prompt: '', project: workspace?.root || null, schedule: { type: 'manual' }, mode: 'build', model: 'auto', computer: 'ask', enabled: true, lastRun: 0, ...t });
  const access = (a) => ACCESS.find(([v]) => v === (a.computer || 'off'));

  return (
    <div className="ag-page">
      <div className="ag-inner">
        <div className="ag-head">
          <div>
            <h1>Agents</h1>
            <p>Agents that work for you — in your projects, and on your computer when you allow it.</p>
          </div>
          {!editing && <button className="btn grad" onClick={() => setEditing(blank())}><Plus size={15} /> New Agent</button>}
        </div>
        {editing && <Editor initial={editing} info={info} settings={settings} onSave={save} onCancel={() => setEditing(null)} />}
        {list.length === 0 && !editing && (
          <div className="ag-empty">
            <div className="ag-empty-ic"><Bot size={22} /></div>
            <div className="t">No agents yet</div>
            <div className="d">Start from one of these, or make your own.</div>
            <div className="ag-templates">
              {TEMPLATES.map((t) => (
                <button key={t.name} className="ag-tpl" onClick={() => setEditing(blank(t))}>
                  <span className="t">{t.computer !== 'off' ? <Monitor size={14} /> : <Bot size={14} />} {t.name}</span>
                  <span className="d">{t.prompt}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="ag-list">
          {list.map((a) => {
            const acc = access(a);
            const scheduled = (a.schedule?.type || 'manual') !== 'manual';
            return (
              <div key={a.id} className={'ag-card' + (scheduled && !a.enabled ? ' off' : '')}>
                <div className="ag-ic">{(a.computer || 'off') !== 'off' ? <Monitor size={17} /> : <Bot size={17} />}</div>
                <div className="ag-body">
                  <div className="t">{a.name}</div>
                  <div className="d">{a.prompt}</div>
                  <div className="meta">
                    <span className={(a.computer || 'off') !== 'off' ? 'acc on' : 'acc'}>{(a.computer || 'off') === 'off' ? 'No computer access' : `Computer · ${acc[1].toLowerCase()}`}</span>
                    <span><Clock size={11} /> {describeSchedule(a)}</span>
                    {a.project && <span><Folder size={11} /> {names[a.project] || base(a.project)}</span>}
                    {a.ran && a.lastRun ? <span>Last run {new Date(a.lastRun).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span> : null}
                  </div>
                </div>
                <div className="ag-actions">
                  {scheduled && <button className={'toggle' + (a.enabled ? ' on' : '')} title={a.enabled ? 'Schedule on' : 'Schedule paused'} onClick={() => onChange({ automations: list.map((x) => (x.id === a.id ? { ...x, enabled: !x.enabled, ...(!x.enabled ? { lastRun: Date.now() } : {}) } : x)) })} />}
                  <button className="icon-btn" title="Edit" onClick={() => setEditing(a)}><Pencil size={14} /></button>
                  <button className="icon-btn" title="Delete" onClick={() => { if (confirm(`Delete the agent “${a.name}”?`)) onChange({ automations: list.filter((x) => x.id !== a.id) }); }}><Trash2 size={14} /></button>
                  <button className="btn ag-run" onClick={() => onRun(a, 'manual')}><Play size={13} fill="currentColor" /> Run</button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
