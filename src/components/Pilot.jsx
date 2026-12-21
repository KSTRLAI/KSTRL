// Pilot: Command uses your computer with its own cursor. A built-in agent with computer access and its own chat.
// While it works, Command's windows step aside, a bar at the top says it's in control (Stop, or Ctrl+Alt+Esc), and its
// glass cursor (PilotCursor) shows where it is about to click.
import React, { useEffect, useMemo } from 'react';
import { Hand, Zap, ShieldAlert } from 'lucide-react';
import ChatView from './ChatView.jsx';
import PilotCursor from './PilotCursor.jsx';
import { useChats, chats as store, activeChat } from '../lib/chatStore.js';
import { APP_NAME } from '../lib/flavor.js';
import { Select } from './ui.jsx';

const PROMPT = `You are Pilot: you use the user's computer to do what they ask, like a careful person at their keyboard.
Start with a screenshot, then act step by step, checking the screenshot that comes back after each action.
Prefer keyboard shortcuts and opening apps or links directly (computer_open) when they're reliable.
Never enter passwords, payment details or other secrets, and don't buy, send, post or delete anything unless the user clearly asked for it. Stop and ask instead.
When you finish, say in a sentence or two what you did.`;

export const PILOT_ID = 'pilot';

export default function PilotPage({ settings, onChange, chatProps }) {
  const s = useChats();
  const mode = settings.pilotMode === 'session' ? 'session' : 'ask';
  const agent = useMemo(() => ({ id: PILOT_ID, name: 'Pilot', computer: mode, prompt: PROMPT, model: settings.pilotModel || 'auto', project: null }), [mode, settings.pilotModel]);
  useEffect(() => { store.agentChat(agent); if (!settings.pilotTried) onChange({ pilotTried: true }); }, []); // eslint-disable-line
  const chat = activeChat(s);
  const empty = chat?.agentId === PILOT_ID && chat.items.length === 0;
  return (
    <div className="pilot">
      <div className="pilot-h">
        <PilotCursor size={34} />
        <div className="t">
          <h1>Pilot</h1>
          <p>{APP_NAME} uses your computer with its own cursor: it clicks, types and opens apps while you watch.</p>
        </div>
        <span className="sp" />
        <Select className="pilot-mode" value={mode} onChange={(v) => onChange({ pilotMode: v })} menuWidth={290}
          options={[['ask', 'Ask before each action'], ['session', 'Work on its own until done']]} />
      </div>
      {empty && (
        <div className="pilot-intro">
          <div className="pilot-art"><PilotCursor size={88} /></div>
          <div className="pilot-tips">
            <div><Hand size={15} /> {mode === 'ask' ? 'You approve every click and keystroke on the bar at the top of the screen.' : 'It works on its own; you can stop it any time.'}</div>
            <div><Zap size={15} /> Stop it with the bar's Stop button or {navigator.platform.startsWith('Mac') ? '⌘⌥Esc' : 'Ctrl+Alt+Esc'}.</div>
            <div><ShieldAlert size={15} /> It never types passwords or payment details, and asks before buying, sending or deleting.</div>
          </div>
        </div>
      )}
      <div className="pilot-chat">
        {chat?.agentId === PILOT_ID && <ChatView key="pilot" variant="home" {...chatProps} agent={agent} />}
      </div>
    </div>
  );
}
