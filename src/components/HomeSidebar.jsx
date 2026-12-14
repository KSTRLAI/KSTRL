import React, { useMemo, useState } from 'react';
import { fmtKbd, mod } from '../lib/keys.js';
import { SquarePen, Search, Blocks, Bot, ArrowUpCircle, Folder, FolderOpen, FolderPlus, ListFilter, MessageSquare, Loader2, X, Settings as SettingsIcon, Server, Check, ChevronRight, ChevronDown, Square, Sparkles } from 'lucide-react';
import { useChats, chats as store, activeChat } from '../lib/chatStore.js';
import { PanelLeft, MessagesSquare, Puzzle, Settings2 } from 'lucide-react';
import { Popover } from './ChatView.jsx';
import Avatar from './Avatar.jsx';
import { BookOpen, Keyboard, TriangleAlert, MessageCircle, LogOut, UserPlus, LogIn, RefreshCw, Power, MoreHorizontal, Pencil, Trash2, FolderX, Plus } from 'lucide-react';
import { BOT, APP_NAME } from '../lib/flavor.js';

const SITE = 'https://kstrlsi.base44.app/';
const ISSUES = 'https://github.com/KSTRLAI/KSTRL/issues/new';

const base = (p) => (p ? p.split(/[\\/]/).pop() : '');

function Ring({ value, total }) {
  const r = 7;
  const c = 2 * Math.PI * r;
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" style={{ transform: 'rotate(-90deg)' }}>
      <circle cx="9" cy="9" r={r} fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="2" />
      <circle cx="9" cy="9" r={r} fill="none" stroke="url(#ringg)" strokeWidth="2" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value / total)} />
      <defs><linearGradient id="ringg" x1="0" x2="1"><stop offset="0" stopColor="#6ee7a0" /><stop offset="1" stopColor="#34c46c" /></linearGradient></defs>
    </svg>
  );
}

export default function HomeSidebar(props) {
  const { settings, workspace, width, onNewChat, onOpenFolder, onNewProject, onOpenRecent, onCustomize, homePage, onAutomations, onChats } = props;
  const s = useChats();
  const current = activeChat(s);
  const [filter, setFilter] = useState(null);
  const [collapsed, setCollapsed] = useState({});
  const [menu, setMenu] = useState(null);       // { root, anchor } — a project's ··· menu
  const [renaming, setRenaming] = useState(null); // root being renamed
  const [addMenu, setAddMenu] = useState(null);
  const names = settings.projectNames || {};
  const hidden = settings.hiddenProjects || [];
  const label = (root) => names[root] || base(root);

  const projects = useMemo(() => {
    const roots = [...(settings.recentFolders || [])];
    if (workspace && !roots.includes(workspace.root)) roots.unshift(workspace.root);
    for (const c of s.chats) if (c.project && !c.agentId && !roots.includes(c.project)) roots.push(c.project);
    const q = (filter || '').toLowerCase();
    return roots
      .filter((root) => !hidden.includes(root) || workspace?.root === root)
      .map((root) => ({ root, chats: s.chats.filter((c) => !c.agentId && c.project === root && (c.items.length || c.running)) }))
      .filter((p) => !q || label(p.root).toLowerCase().includes(q) || p.chats.some((c) => c.title.toLowerCase().includes(q)));
  }, [settings.recentFolders, workspace, s.chats, filter, settings.projectNames, settings.hiddenProjects]); // eslint-disable-line

  const rename = (root, name) => {
    setRenaming(null);
    const v = name.trim();
    const next = { ...names };
    if (!v || v === base(root)) delete next[root]; else next[root] = v.slice(0, 60);
    props.onSettingsChange?.({ projectNames: next });
  };
  const removeProject = async (root) => {
    if (!confirm(`Remove “${label(root)}” from Kestrel Code?\n\nIts chats are removed too. The folder and its files stay on your computer.`)) return;
    for (const c of s.chats.filter((c) => c.project === root)) store.close(c.id);
    await window.kstrl.projects.forget(root);
    if (workspace?.root === root) props.onCloseProject?.();
    onToast?.(`Removed ${label(root)}`);
  };
  const trashProject = async (root) => {
    if (!confirm(`Delete “${label(root)}”?\n\nThe folder ${root} and everything in it will be moved to the ${navigator.platform.startsWith('Mac') ? 'Trash' : 'Recycle Bin'}. You can restore it from there.`)) return;
    if (workspace?.root === root) props.onCloseProject?.();
    const r = await window.kstrl.projects.trash(root);
    if (r?.error) { onToast?.(r.error); return; }
    for (const c of s.chats.filter((c) => c.project === root)) store.close(c.id);
    onToast?.(`Moved ${label(root)} to the ${navigator.platform.startsWith('Mac') ? 'Trash' : 'Recycle Bin'}`);
  };
  const { onToast } = props;


  // Recents: every chat with something in it, newest first, labelled with its project.
  const [showAll, setShowAll] = useState(false);
  const recents = s.chats
    .filter((c) => !c.agentId && (c.items.length || c.running) && (!filter || c.title.toLowerCase().includes(filter.toLowerCase())))
    .sort((a, b) => (b.running ? 1 : 0) - (a.running ? 1 : 0) || (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  const shown = showAll ? recents : recents.slice(0, 8);

  return (
    <aside className="home-side kx-side" style={{ width }}>
      <div className="kx-head">
        <span className="kx-title">{APP_NAME}</span>
        <span className="kx-tools">
          <button className="icon-btn" title={`New chat (${fmtKbd('Ctrl+N')})`} onClick={onNewChat}><SquarePen size={15} /></button>
          <button className="icon-btn" title={`Search (${fmtKbd('Ctrl+P')})`} onClick={() => (filter === null ? setFilter('') : setFilter(null))}><Search size={15} /></button>
          {props.onCollapse && <button className="icon-btn" title={`Hide sidebar (${fmtKbd('Ctrl+B')})`} onClick={props.onCollapse}><PanelLeft size={15} /></button>}
        </span>
      </div>
      {filter !== null && <div style={{ padding: '2px 10px 6px' }}><input className="input" autoFocus placeholder="Search chats and projects" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setFilter(null)} style={{ height: 28, fontSize: 12.5 }} /></div>}

      <div className="hs-list kx-list">
        {recents.length > 0 && <div className="kx-label">Recents</div>}
        {shown.map((c) => (
          <div key={c.id} className={'kx-recent' + (c.id === current.id && homePage === 'chat' ? ' active' : '')} onClick={() => { store.setActive(c.id); onChats(); }} title={c.project ? `${c.title} · ${c.project}` : c.title}>
            <span className="t">{c.title}</span>
            {c.project && <span className="p">{label(c.project)}</span>}
            {c.running ? <Loader2 size={12} className="spin kx-run" /> : null}
            <button className="x" title="Close" onClick={(e) => { e.stopPropagation(); c.running ? store.stop(c.id) : store.close(c.id); }}>{c.running ? <Square size={9} fill="currentColor" /> : <X size={12} />}</button>
          </div>
        ))}
        {recents.length > 8 && <button className="kx-more" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show less' : 'Show more'}</button>}

        {!BOT && <>
        <div className="kx-label row">
          <span>Projects</span>
          <button className="icon-btn" title="Add project" onClick={(e) => setAddMenu(addMenu ? null : e.currentTarget)}><Plus size={14} /></button>
        </div>
        {projects.length === 0 && (
          <button className="kx-project kx-ghost" onClick={onOpenFolder} title="Open a folder to start a project">
            <FolderPlus size={16} /><span className="name">Open a folder</span>
          </button>
        )}
        {projects.map((p) => {
          const isOpen = workspace?.root === p.root;
          return (
            <div key={p.root} className={'kx-project' + (isOpen ? ' open' : '') + (menu?.root === p.root ? ' menu-open' : '')} title={p.root} onClick={() => (renaming === p.root ? null : onOpenRecent(p.root))}>
              {isOpen ? <FolderOpen size={16} /> : <Folder size={16} />}
              {renaming === p.root
                ? <input className="hs-rename" autoFocus defaultValue={label(p.root)} onClick={(e) => e.stopPropagation()} onFocus={(e) => e.target.select()} onBlur={(e) => rename(p.root, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setRenaming(null); }} />
                : <span className="name">{label(p.root)}</span>}
              {renaming !== p.root && <button className="hs-more" title="More" onClick={(e) => { e.stopPropagation(); setMenu(menu?.root === p.root ? null : { root: p.root, anchor: e.currentTarget }); }}><MoreHorizontal size={15} /></button>}
            </div>
          );
        })}
        </>}
        {BOT && recents.length === 0 && <div className="hs-empty">Your chats show up here.</div>}
      </div>

      {menu && (
        <Popover anchor={menu.anchor} onClose={() => setMenu(null)} width={220} below align="left">
          <div className="acct-menu">
            {[
              ...(workspace?.root === menu.root ? [] : [[FolderOpen, 'Open', () => onOpenRecent(menu.root)]]),
              [Pencil, 'Rename', () => setRenaming(menu.root)],
              [Folder, navigator.platform.startsWith('Mac') ? 'Show in Finder' : 'Show in Explorer', () => window.kstrl.projects.reveal(menu.root)],
              '-',
              [FolderX, 'Remove from Kestrel', () => removeProject(menu.root)],
              [Trash2, 'Delete Folder…', () => trashProject(menu.root), true],
            ].map((it, i) => it === '-' ? <div key={i} className="acct-sep" /> : (
              <button key={it[1]} className={'acct-item' + (it[3] ? ' danger' : '')} onClick={() => { setMenu(null); it[2](); }}>
                {React.createElement(it[0], { size: 15 })}<span>{it[1]}</span>
              </button>
            ))}
          </div>
        </Popover>
      )}
      {addMenu && (
        <Popover anchor={addMenu} onClose={() => setAddMenu(null)} width={230} below align="right">
          <div className="acct-menu">
            <button className="acct-item" onClick={() => { setAddMenu(null); onOpenFolder(); }}><FolderOpen size={15} /><span>Open Existing Folder…</span></button>
            <button className="acct-item" onClick={() => { setAddMenu(null); onNewProject(); }}><FolderPlus size={15} /><span>New Project from Scratch</span></button>
          </div>
        </Popover>
      )}

      <SideFooter {...props} />
    </aside>
  );
}

// The thin icon rail on the far left of the home view.
export function Rail({ homePage, settingsOpen, onNewChat, onChats, onSearch, onCustomize, onSettings, sideOpen, onToggleSide, onAgents }) {
  return (
    <nav className="kx-rail">
      <button className="kx-rail-btn logo" title={`New chat (${fmtKbd('Ctrl+N')})`} onClick={onNewChat}><img src="./kestrel-cog.svg" alt="Kestrel" /></button>
      <button className={'kx-rail-btn' + (homePage === 'chat' ? ' on' : '')} title={sideOpen ? 'Chats' : 'Show chats'} onClick={() => { if (!sideOpen) onToggleSide?.(); onChats(); }}><MessagesSquare size={18} /></button>
      {BOT
        ? <button className={'kx-rail-btn' + (homePage === 'automations' ? ' on' : '')} title="Agents" onClick={onAgents}><Bot size={18} /></button>
        : <button className="kx-rail-btn" title={`Search files (${fmtKbd('Ctrl+P')})`} onClick={onSearch}><Search size={18} /></button>}
      <button className={'kx-rail-btn' + (homePage === 'customize' ? ' on' : '')} title="Plugins, skills and rules" onClick={onCustomize}><Puzzle size={18} /></button>
      <span className="kx-rail-sep" />
      <span style={{ flex: 1 }} />
      <button className={'kx-rail-btn' + (settingsOpen ? ' on' : '')} title={`Settings (${fmtKbd('Ctrl+,')})`} onClick={onSettings}><Settings2 size={18} /></button>
    </nav>
  );
}

// Bottom of the sidebar (home and settings): Getting Started while it's unfinished, then the account row.
export function SideFooter({ settings, workspace, onServer, onOpenFolder, onNewChat, update, onUpdate, onSettings, onLogin, onToast, onShortcuts, onCheckUpdate, onAgents }) {
  const [acct, setAcct] = useState(null);
  const steps = [
    { done: !!settings.configured, action: 'Log In', run: onServer, Icon: LogIn },
    BOT ? { done: (settings.automations || []).length > 0, action: 'Make an Agent', run: onAgents || onNewChat, Icon: Bot }
      : { done: !!workspace || (settings.recentFolders || []).length > 0, action: 'Open a Project', run: onOpenFolder, Icon: FolderOpen },
    { done: !!settings.onboarded, action: 'Send Your First Message', run: onNewChat, Icon: SquarePen },
  ];
  const doneCount = steps.filter((x) => x.done).length;
  const next = steps.find((x) => !x.done);
  const who = settings.loggedIn ? (settings.account?.email || settings.account?.name || 'API key') : '';
  return (
    <>
      {next && (
        <button className="gs-card gs-compact" onClick={next.run} title={`Getting started: ${next.action}`}>
          <Ring value={doneCount} total={3} />
          <span className="gs-text">
            <span className="gs-title">Getting started <span className="gs-count">{doneCount} of 3</span></span>
            <span className="gs-next">{next.action}</span>
          </span>
          <ChevronRight size={15} className="gs-arrow" />
        </button>
      )}
      <div className="hs-user">
        <button className="hs-acct" title="Account" onClick={(e) => setAcct(acct ? null : e.currentTarget)}>
          <Avatar size={26} name={who} />
          <span className="name">{settings.loggedIn ? who : 'Log in'}</span>
        </button>
        {(update?.status === 'ready' || update?.status === 'available') && <button className="icon-btn update-dot" title={`Update to Kestrel Code ${update.version}`} onClick={onUpdate}><ArrowUpCircle size={17} /></button>}
      </div>
      {acct && (
        <Popover anchor={acct} onClose={() => setAcct(null)} width={250}>
          <div className="acct-menu">
            {settings.loggedIn && (
              <div className="acct-head">
                <Avatar size={30} name={who} />
                <div style={{ minWidth: 0 }}><div className="nm">{who}</div>{settings.account?.name && settings.account?.email && <div className="em">{settings.account.name}</div>}</div>
                <span className={'pl' + (settings.usageToday?.plan === 'max' ? ' max' : '')}>{settings.usageToday?.plan === 'max' ? 'MAX' : 'Free'}</span>
              </div>
            )}
            {settings.loggedIn && <div className="acct-sep" />}
            {[
              [Settings2, 'Settings', 'Ctrl+,', onSettings],
              [RefreshCw, 'Check for Updates', '', () => onCheckUpdate?.()],
              [Keyboard, 'Shortcuts', '', onShortcuts],
              [BookOpen, 'Docs', '', () => window.kstrl.shell.openExternal(SITE)],
              [TriangleAlert, 'Report Issue', '', () => window.kstrl.shell.openExternal(ISSUES)],
              '-',
              ...(settings.loggedIn ? [[LogOut, 'Log Out', '', async () => { await window.kstrl.auth.logout(); onToast?.('Logged out'); }]] : [[LogIn, 'Log In', '', () => onLogin('login')], [UserPlus, 'Sign Up', '', () => onLogin('signup')]]),
              [Power, 'Quit', '', () => window.close()],
            ].map((it, i) => it === '-' ? <div key={i} className="acct-sep" /> : (
              <button key={it[1]} className="acct-item" onClick={() => { setAcct(null); it[3](); }}>
                {React.createElement(it[0], { size: 16 })}
                <span>{it[1]}</span>
                {it[2] && <span className="kbd">{fmtKbd(it[2])}</span>}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}
