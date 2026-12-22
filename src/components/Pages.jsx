// Pages reached from the sidebar: Library (what Kestrel made), More (agents, Pilot, …) and the plans page (Get MAX).
import React, { useMemo, useState } from 'react';
import { Search, FileCode2, FilePlus2, FilePen, Crown, Check, ArrowLeft, Bot, MousePointer2, Settings2, Layers, PanelRight, Cable, KeyRound, Sparkles, Zap, Infinity as InfinityIcon, Gauge, Rocket, MessageSquare, Brain } from 'lucide-react';
import { useChats } from '../lib/chatStore.js';
import { BOT, APP_NAME } from '../lib/flavor.js';
import PixelBuddy from './PixelBuddy.jsx';
import PilotCursor from './PilotCursor.jsx';

const base = (p) => (p ? String(p).split(/[\\/]/).pop() : '');
const when = (t) => {
  if (!t) return '';
  const d = new Date(t); const today = new Date(); today.setHours(0, 0, 0, 0);
  return d >= today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

// ---- Library: every file Kestrel created or changed, newest first ----
export function LibraryPage({ settings, onOpenChat }) {
  const s = useChats();
  const [q, setQ] = useState('');
  const files = useMemo(() => {
    const byPath = new Map();
    for (const c of s.chats) {
      for (const it of c.items) {
        if (it.type !== 'assistant') continue;
        for (const b of it.blocks || []) {
          if (b.kind !== 'tool' || !['write_file', 'edit_file'].includes(b.name) || b.status === 'err' || !b.input?.path) continue;
          const key = `${c.project || ''}::${b.input.path}`;
          const at = it.at || c.updatedAt || c.createdAt || 0;
          const prev = byPath.get(key);
          if (!prev || at >= prev.at) byPath.set(key, { path: b.input.path, project: c.project, chatId: c.id, chat: c.title, at, created: (prev?.created) || b.name === 'write_file', edits: (prev?.edits || 0) + 1 });
          else prev.edits += 1;
        }
      }
    }
    return [...byPath.values()].sort((a, b) => b.at - a.at);
  }, [s.chats]);
  const shown = files.filter((f) => !q || `${f.path} ${base(f.project)} ${f.chat}`.toLowerCase().includes(q.toLowerCase()));
  const names = settings.projectNames || {};
  return (
    <div className="cx-page">
      <div className="cx-page-h">
        <div><h1>Library</h1><p>Every file {APP_NAME} created or changed, newest first. Click one to open the chat it came from.</p></div>
        <label className="cx-search"><Search size={15} /><input placeholder="Search files" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      {!files.length ? (
        <div className="cx-empty"><FileCode2 size={28} /><div className="t">Nothing here yet</div><div className="d">Files {APP_NAME} writes or edits in your projects show up here.</div></div>
      ) : (
        <div className="cx-list">
          {shown.map((f) => (
            <button key={`${f.project}::${f.path}`} className="cx-row" onClick={() => onOpenChat(f.chatId)} title={f.path}>
              {f.created ? <FilePlus2 size={16} /> : <FilePen size={16} />}
              <span className="nm">{base(f.path)}</span>
              <span className="pth">{f.path}</span>
              <span className="meta">{f.project ? (names[f.project] || base(f.project)) : ''}</span>
              <span className="meta chat">{f.chat}</span>
              <span className="meta">{when(f.at)}</span>
            </button>
          ))}
          {!shown.length && <div className="hs-empty" style={{ padding: 16 }}>No files match “{q}”.</div>}
        </div>
      )}
    </div>
  );
}

// ---- More: the rest of Kestrel ----
export function MorePage({ onOpen }) {
  const cards = [
    { id: 'automations', title: 'Agent team', d: 'Your own agents: each has a face, a job and its own way of working. Run them now or on a schedule.', art: <div className="cx-card-buddies"><PixelBuddy look={{ character: 'bolt', color: '#ff8fab' }} size={44} /><PixelBuddy look={{ character: 'whiskers', color: '#ffd166' }} size={44} /><PixelBuddy look={{ character: 'boo', color: '#b392f0' }} size={44} /></div> },
    { id: 'pilot', title: 'Pilot', d: `Let ${APP_NAME} use your computer with its own cursor: it clicks, types and opens apps while you watch.`, art: <PilotCursor size={46} /> },
    { id: 'customize', title: 'Plugins', d: 'Connect GitHub, Notion, Linear, Figma and more, and add skills.', icon: Cable },
    ...(BOT ? [] : [{ id: 'ide', title: 'IDE window', d: 'The full editor: files, tabs, terminal and git, with Kestrel beside your code.', icon: PanelRight }]),
    { id: 'settings', title: 'Settings', d: 'Appearance, models, agents, updates and more.', icon: Settings2 },
  ];
  return (
    <div className="cx-page">
      <div className="cx-page-h"><div><h1>More</h1><p>Everything else {APP_NAME} can do.</p></div></div>
      <div className="cx-cards">
        {cards.map((c) => (
          <button key={c.id} className="cx-card" onClick={() => onOpen(c.id)}>
            <div className="art">{c.art || React.createElement(c.icon, { size: 26 })}</div>
            <div className="t">{c.title}</div>
            <div className="d">{c.d}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---- Plans: Free and MAX (gold); "See all plans" adds pay-as-you-go API credits ----
const FREE = [[MessageSquare, 'Chat and build with the Colossus models'], [Gauge, 'Daily usage that resets every night'], [Cable, 'Plugins, skills and agents'], [Bot, 'Your personal agent team']];
const MAX = [[Rocket, '20× the daily usage of Free'], [Brain, 'Max effort on every model'], [Crown, 'Colossus 4.1, the flagship, all day'], [Sparkles, 'Early access to new models'], [Zap, 'Priority on the Kestrel server'], [Check, 'Everything in Free']];
const API = [[KeyRound, 'API keys for your own apps and scripts'], [InfinityIcon, 'No daily limit: use what you buy'], [Layers, 'Every Colossus model through one endpoint']];

export function PlansPage({ settings, onUpgrade, onApi, onBack }) {
  const [all, setAll] = useState(false);
  const plan = settings.usageToday?.plan === 'max' ? 'max' : 'free';
  const card = (id, name, title, sub, items, cta, run, extra = '') => (
    <div className={'cx-plan ' + id + extra}>
      <div className="top"><span className="nm">{name}</span>{id === 'max' && <span className="badge">RECOMMENDED</span>}</div>
      <div className="title">{title}</div>
      <div className="sub">{sub}</div>
      {plan === id ? <div className="cta current">Your current plan</div> : <button className={'cta' + (id === 'max' ? ' gold' : '')} onClick={run}>{id === 'max' && <Crown size={15} />}{cta}</button>}
      <ul>{items.map(([I, t]) => <li key={t}><I size={16} /><span>{t}</span></li>)}</ul>
    </div>
  );
  return (
    <div className="cx-plans">
      <button className="cx-back" onClick={onBack}><ArrowLeft size={15} /> Back to {APP_NAME}</button>
      <h1>Upgrade your plan</h1>
      <div className={'cx-plan-row' + (all ? ' all' : '')}>
        {card('free', 'Free', `Try ${APP_NAME}`, 'See what it can do.', FREE, 'Free', null)}
        {card('max', 'MAX', 'Maximum capability', 'For people who build all day.', MAX, 'Upgrade to MAX', onUpgrade)}
        {all && card('api', 'API', 'Pay as you go', 'Use the Colossus models from your own code.', API, 'Buy API credits', onApi)}
      </div>
      {!all && <button className="cx-allplans" onClick={() => setAll(true)}>See all plans</button>}
    </div>
  );
}
