import React from 'react';
import { Bot, Layers, BellRing, ShieldCheck, Check, MessageCircle, Code2 } from 'lucide-react';

// The Agent tab: Super Agent isn't out yet. A preview of what it will do, and a waitlist toggle.
export default function AgentSoon({ settings, onChange, onTab }) {
  const on = !!settings.agentWaitlist;
  const features = [
    [Layers, 'Hands-off tasks', 'Give it a goal. It plans, researches, codes and checks its own work in the background.'],
    [Bot, 'Every Super tool', 'Chat, code, the terminal, the web, images and video — the agent uses them all.'],
    [BellRing, 'Checks in when done', 'Get a notification with a summary, and step in whenever you want.'],
    [ShieldCheck, 'You stay in control', 'Approve risky steps, pause or stop it any time. It only works where you let it.'],
  ];
  return (
    <div className="soon">
      <div className="soon-in">
        <div className="soon-art">
          <span className="ring r1" /><span className="ring r2" /><span className="ring r3" />
          <img src="./logo.png" alt="" />
        </div>
        <span className="soon-pill">Coming soon</span>
        <h1>Super Agent</h1>
        <p className="soon-sub">An AI that doesn’t just answer — it gets things done. Hand off whole tasks and come back to finished work.</p>
        <div className="soon-grid">
          {features.map(([I, t, d]) => (
            <div key={t} className="soon-card">
              <span className="ic"><I size={16} /></span>
              <div className="t">{t}</div>
              <div className="d">{d}</div>
            </div>
          ))}
        </div>
        <div className="soon-cta">
          <button className={'btn ' + (on ? '' : 'grad')} onClick={() => onChange({ agentWaitlist: !on })}>
            {on ? <><Check size={14} /> You’ll be notified</> : <><BellRing size={14} /> Notify me when it’s ready</>}
          </button>
          <span className="or">Until then:</span>
          <button className="btn ghost" onClick={() => onTab('chat')}><MessageCircle size={14} /> SuperChat</button>
          <button className="btn ghost" onClick={() => onTab('code')}><Code2 size={14} /> Code</button>
        </div>
      </div>
    </div>
  );
}
