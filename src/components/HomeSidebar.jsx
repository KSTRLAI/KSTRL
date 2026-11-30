import React, { useMemo, useState } from 'react';
import { fmtKbd, mod } from '../lib/keys.js';
import { SquarePen, Search, Blocks, Bot, ArrowUpCircle, Folder, FolderOpen, FolderPlus, ListFilter, MessageSquare, Loader2, X, Settings as SettingsIcon, Server, Check, ChevronRight, ChevronDown, Square, Sparkles } from 'lucide-react';
import { useChats, chats as store, activeChat } from '../lib/chatStore.js';
import { Popover } from './ChatView.jsx';
import Avatar from './Avatar.jsx';
import { BookOpen, Keyboard, TriangleAlert, MessageCircle, LogOut, UserPlus, LogIn, RefreshCw, Power, MoreHorizontal, Pencil, Trash2, FolderX, Plus, SquareTerminal } from 'lucide-react';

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
  // Kestrel Terminal: a terminal window with kestrel running in this project.
  const [terminalBusy, setTerminalBusy] = useState(false);
  const openTerminal = async () => {
    if (terminalBusy) return;
    setTerminalBusy(true);
    const off = window.kstrl.cli.onStep?.((t) => props.onToast?.(t));
    try { await window.kstrl.cli.open(workspace?.root || null); }
    catch (e) { props.onToast?.(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
    finally { off?.(); setTerminalBusy(false); }
  };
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

  const loose = s.chats.filter((c) => !c.agentId && !c.project && (c.items.length || c.running) && (!filter || c.title.toLowerCase().includes(filter.toLowerCase())));

  const chatRow = (c, indent) => (
    <div key={c.id} className={'hs-chat' + (c.id === current.id ? ' active' : '')} style={{ paddingLeft: indent }} onClick={() => { store.setActive(c.id); onChats(); }} title={c.title}>
      {c.running ? <Loader2 size={12} className="spin" color="var(--accent)" /> : <MessageSquare size={12} />}
      <span className="name">{c.title}</span>
      <button className="x" onClick={(e) => { e.stopPropagation(); store.close(c.id); }}><X size={11} /></button>
    </div>
  );

  return (
    <aside className="home-side" style={{ width }}>
      <nav className="hs-nav">
        <button className={'hs-item' + (homePage === 'chat' && current.items.length === 0 ? ' active' : '')} title={`New Chat (${fmtKbd('Ctrl+N')})`} onClick={onNewChat}><SquarePen size={16} /> New Chat</button>
        <button className={'hs-item' + (terminalBusy ? ' busy' : '')} title="Open Kestrel Terminal: kestrel in a terminal window, in this project" onClick={openTerminal}>{terminalBusy ? <Loader2 size={16} className="spin" /> : <SquareTerminal size={16} />} Terminal</button>
        <button className={'hs-item' + (homePage === 'automations' ? ' active' : '')} onClick={onAutomations}><Bot size={16} /> Agents {(settings.automations || []).some((a) => a.enabled && a.schedule?.type !== 'manual') && <span className="hs-dot" title="Scheduled agents active" />}</button>
        <button className={'hs-item' + (homePage === 'customize' ? ' active' : '')} onClick={onCustomize}><Blocks size={16} /> Customize</button>
      </nav>

      {s.chats.some((c) => c.running && !c.agentId) && (
        <>
          <div className="hs-section"><span>Running agents</span><span className="hs-count">{s.chats.filter((c) => c.running && !c.agentId).length}</span></div>
          <div className="hs-running">
            {s.chats.filter((c) => c.running && !c.agentId).map((c) => (
              <div key={c.id} className={'hs-chat' + (c.id === current.id ? ' active' : '')} style={{ paddingLeft: 14 }} onClick={() => { store.setActive(c.id); onChats(); }} title={c.title}>
                <Loader2 size={12} className="spin" />
                <span className="name">{c.title}</span>
                <span className="proj">{base(c.project)}</span>
                <button className="x stop" title="Stop" onClick={(e) => { e.stopPropagation(); store.stop(c.id); }}><Square size={9} fill="currentColor" /></button>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="hs-section">
        <span>Projects</span>
        <div className="actions">
          <button className="icon-btn" title="Filter" style={filter !== null ? { color: 'var(--accent)' } : null} onClick={() => setFilter((f) => (f === null ? '' : null))}><ListFilter size={14} /></button>
          <button className="icon-btn" title="Add project" onClick={(e) => setAddMenu(addMenu ? null : e.currentTarget)}><Plus size={15} /></button>
        </div>
      </div>
      {filter !== null && <div style={{ padding: '0 10px 6px' }}><input className="input" autoFocus placeholder="Filter projects and chats" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setFilter(null)} style={{ height: 28, fontSize: 12 }} /></div>}

      <div className="hs-list">
        {projects.length === 0 && loose.length === 0 && (
          <div className="hs-empty">
            No projects yet.
            <button className="btn" style={{ marginTop: 10, width: '100%' }} onClick={onOpenFolder}><FolderOpen size={13} /> Open Folder</button>
          </div>
        )}
        {projects.map((p) => {
          const isOpen = workspace?.root === p.root;
          const coll = collapsed[p.root] ?? !isOpen;
          return (
            <div key={p.root}>
              <div className={'hs-project' + (isOpen ? ' open' : '') + (menu?.root === p.root ? ' menu-open' : '')} title={p.root} onClick={() => (renaming === p.root ? null : isOpen ? setCollapsed((c) => ({ ...c, [p.root]: !coll })) : onOpenRecent(p.root))}>
                <span className="chev" onClick={(e) => { e.stopPropagation(); setCollapsed((c) => ({ ...c, [p.root]: !coll })); }}>{p.chats.length ? (coll ? <ChevronRight size={12} /> : <ChevronDown size={12} />) : null}</span>
                {isOpen ? <FolderOpen size={14} /> : <Folder size={14} />}
                {renaming === p.root
                  ? <input className="hs-rename" autoFocus defaultValue={label(p.root)} onClick={(e) => e.stopPropagation()} onFocus={(e) => e.target.select()} onBlur={(e) => rename(p.root, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setRenaming(null); }} />
                  : <span className="name">{label(p.root)}</span>}
                {isOpen && renaming !== p.root && <Check size={12} className="hs-check" color="var(--accent)" />}
                {renaming !== p.root && <button className="hs-more" title="More" onClick={(e) => { e.stopPropagation(); setMenu(menu?.root === p.root ? null : { root: p.root, anchor: e.currentTarget }); }}><MoreHorizontal size={15} /></button>}
              </div>
              {!coll && p.chats.map((c) => chatRow(c, 34))}
            </div>
          );
        })}
        {loose.length > 0 && <div className="hs-sub">Chats</div>}
        {loose.map((c) => chatRow(c, 14))}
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

// Bottom of the sidebar (home and settings): Getting Started while it's unfinished, then the account row.
export function SideFooter({ settings, workspace, onServer, onOpenFolder, onNewChat, update, onUpdate, onSettings, onLogin, onToast, onShortcuts, onCheckUpdate }) {
  const [acct, setAcct] = useState(null);
  const steps = [
    { done: !!settings.configured, action: 'Log In', run: onServer, Icon: LogIn },
    { done: !!workspace || (settings.recentFolders || []).length > 0, action: 'Open a Project', run: onOpenFolder, Icon: FolderOpen },
    { done: !!settings.onboarded, action: 'Send Your First Message', run: onNewChat, Icon: SquarePen },
  ];
  const doneCount = steps.filter((x) => x.done).length;
  const next = steps.find((x) => !x.done);
  const who = settings.loggedIn ? (settings.account?.email || settings.account?.name || 'API key') : '';
  return (
    <>
      {next && (
        <div className="gs-card">
          <div className="gs-head"><span>Getting Started</span><span className="gs-count">{doneCount}/3 <Ring value={doneCount} total={3} /></span></div>
          <button className="btn gs-btn" onClick={next.run}><next.Icon size={14} /> {next.action}</button>
        </div>
      )}
      <div className="hs-user">
        <button className="hs-acct" title="Account" onClick={(e) => setAcct(acct ? null : e.currentTarget)}>
          <Avatar size={26} name={who} />
          <span className="name">{settings.loggedIn ? who : 'Log in'}</span>
        </button>
        {(update?.status === 'ready' || update?.status === 'available') && <button className="btn grad update-btn" title={`Kestrel Code ${update.version}`} onClick={onUpdate}><ArrowUpCircle size={13} /> Update</button>}
        <button className="icon-btn" title={`Settings (${fmtKbd('Ctrl+,')})`} onClick={onSettings}><SettingsIcon size={16} /></button>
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
              [SettingsIcon, 'Settings', 'Ctrl+,', onSettings],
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
