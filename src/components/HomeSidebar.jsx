import React, { useMemo, useState } from 'react';
import { fmtKbd, mod } from '../lib/keys.js';
import { SquarePen, Search, Blocks, Bot, ArrowUpCircle, Folder, FolderOpen, FolderPlus, ListFilter, MessageSquare, Loader2, X, Settings as SettingsIcon, Server, Check, ChevronRight, ChevronDown, Square, Sparkles } from 'lucide-react';
import { useChats, chats as store, activeChat } from '../lib/chatStore.js';
import { PanelLeft, MessagesSquare, Cable, Settings2 } from 'lucide-react';
import { Popover } from './ChatView.jsx';
import Avatar from './Avatar.jsx';
import { BookOpen, Keyboard, TriangleAlert, MessageCircle, LogOut, UserPlus, LogIn, RefreshCw, Power, MoreHorizontal, Pencil, Trash2, FolderX, Plus } from 'lucide-react';
import { BOT, APP_NAME } from '../lib/flavor.js';
import { confirmAsk } from './ui.jsx';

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
  const [chatMenu, setChatMenu] = useState(null); // { id, anchor } — a conversation's ··· menu
  const [renamingChat, setRenamingChat] = useState(null);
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
    if (!(await confirmAsk('Its chats are removed too. The folder and its files stay on your computer.', { title: `Remove “${label(root)}” from ${APP_NAME}?`, ok: 'Remove', danger: true }))) return;
    for (const c of s.chats.filter((c) => c.project === root)) store.close(c.id);
    await window.kstrl.projects.forget(root);
    if (workspace?.root === root) props.onCloseProject?.();
    onToast?.(`Removed ${label(root)}`);
  };
  const trashProject = async (root) => {
    if (!(await confirmAsk(`The folder ${root} and everything in it will be moved to the ${navigator.platform.startsWith('Mac') ? 'Trash' : 'Recycle Bin'}. You can restore it from there.`, { title: `Delete “${label(root)}”?`, ok: 'Delete folder', danger: true }))) return;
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
    .filter((c) => !c.agentId && (c.items.length || c.running) && (!filter || `${c.title} ${c.project ? label(c.project) : ''}`.toLowerCase().includes(filter.toLowerCase())))
    .sort((a, b) => (b.running ? 1 : 0) - (a.running ? 1 : 0) || (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  const shown = showAll ? recents : recents.slice(0, 12);
  // Grouped by when they were last used: Today, Yesterday, Previous 7 days, Older.
  const groups = useMemo(() => {
    const day = new Date(); day.setHours(0, 0, 0, 0);
    const t0 = day.getTime(), DAY = 86400000;
    const name = (c) => { const t = c.updatedAt || c.createdAt || 0; return c.running || t >= t0 ? 'Today' : t >= t0 - DAY ? 'Yesterday' : t >= t0 - 7 * DAY ? 'Previous 7 days' : 'Older'; };
    const out = [];
    for (const c of shown) { const g = name(c); if (!out.length || out[out.length - 1].name !== g) out.push({ name: g, chats: [] }); out[out.length - 1].chats.push(c); }
    return out;
  }, [shown]); // eslint-disable-line
  const openChatMenu = (c, anchor) => setChatMenu({ id: c.id, anchor });
  const recentRow = (c, nested) => (
    <div key={c.id} className={'kx-recent' + (nested ? ' nested' : '') + (c.id === current.id && homePage === 'chat' ? ' active' : '') + (chatMenu?.id === c.id ? ' menu-open' : '')}
      onClick={() => { if (renamingChat !== c.id) { store.setActive(c.id); onChats(); } }}
      onContextMenu={(e) => { e.preventDefault(); openChatMenu(c, e.currentTarget.querySelector('.kx-dots') || e.currentTarget); }}
      title={c.project ? `${c.title} · ${c.project}` : c.title}>
      {renamingChat === c.id
        ? <input className="hs-rename" autoFocus defaultValue={c.title} maxLength={120} onClick={(e) => e.stopPropagation()} onFocus={(e) => e.target.select()}
            onBlur={(e) => { store.rename(c.id, e.target.value); setRenamingChat(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setRenamingChat(null); }} />
        : <span className="t">{c.title}</span>}
      {renamingChat !== c.id && !nested && c.project && <span className="p">{label(c.project)}</span>}
      {c.running ? <Loader2 size={12} className="spin kx-run" /> : null}
      {renamingChat !== c.id && (
        <button className="kx-dots" title="More" onClick={(e) => { e.stopPropagation(); chatMenu?.id === c.id ? setChatMenu(null) : openChatMenu(c, e.currentTarget); }}>
          <MoreHorizontal size={15} />
        </button>
      )}
    </div>
  );
  const deleteChat = async (c) => {
    if (!(await confirmAsk('This can\'t be undone.', { title: `Delete “${c.title}”?`, ok: 'Delete', danger: true }))) return;
    if (c.running) store.stop(c.id);
    store.close(c.id);
  };

  return (
    <aside className="home-side kx-side" style={{ width }}>
      <div className="kx-head">
        <span className="kx-title">{APP_NAME}</span>
      </div>
      <nav className="kx-nav">
        <button className={'kx-item' + (homePage === 'chat' && current.items.length === 0 ? ' active' : '')} title={`New chat (${fmtKbd('Ctrl+N')})`} onClick={onNewChat}><SquarePen size={15} /> New chat</button>
        <button className={'kx-item' + (filter !== null ? ' active' : '')} title="Search chats and projects" onClick={() => setFilter(filter === null ? '' : null)}><Search size={15} /> Search</button>
        {BOT && <button className={'kx-item' + (homePage === 'automations' ? ' active' : '')} onClick={onAutomations}><Bot size={15} /> Agents</button>}
        <button className={'kx-item' + (homePage === 'customize' ? ' active' : '')} onClick={onCustomize}><Cable size={15} /> Plugins &amp; skills</button>
      </nav>
      {filter !== null && <div style={{ padding: '2px 10px 6px' }}><input className="input" autoFocus placeholder="Search chats and projects" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setFilter(null)} style={{ height: 28, fontSize: 12.5 }} /></div>}

      <div className="hs-list kx-list">
        {groups.map((g) => (
          <React.Fragment key={g.name}>
            <div className="kx-label">{g.name}</div>
            {g.chats.map((c) => recentRow(c, false))}
          </React.Fragment>
        ))}
        {recents.length > 12 && <button className="kx-more" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show less' : `Show ${recents.length - 12} more`}</button>}
        {!recents.length && filter === null && <div className="hs-empty">Your chats show up here.</div>}
        {!recents.length && filter && <div className="hs-empty">No chats match “{filter}”.</div>}

        {!BOT && <>
        <div className="kx-label">Projects</div>
        {projects.map((p) => {
          const isOpen = workspace?.root === p.root;
          const expanded = p.chats.length > 0 && (collapsed[p.root] === undefined ? isOpen : !collapsed[p.root]);
          return (
            <React.Fragment key={p.root}>
              <div className={'kx-project' + (isOpen ? ' open' : '') + (menu?.root === p.root ? ' menu-open' : '')} title={`${p.root}\nRight-click for more`} onClick={() => (renaming === p.root ? null : onOpenRecent(p.root))} onContextMenu={(e) => { e.preventDefault(); setMenu({ root: p.root, anchor: e.currentTarget }); }}>
                {isOpen ? <FolderOpen size={16} /> : <Folder size={16} />}
                {renaming === p.root
                  ? <input className="hs-rename" autoFocus defaultValue={label(p.root)} onClick={(e) => e.stopPropagation()} onFocus={(e) => e.target.select()} onBlur={(e) => rename(p.root, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setRenaming(null); }} />
                  : <span className="name">{label(p.root)}</span>}
                {p.chats.length > 0 && <span className="kx-count">{p.chats.length}</span>}
                {p.chats.length > 0 && (
                  <span className="kx-twist" title={expanded ? 'Hide chats' : 'Show chats'} onClick={(e) => { e.stopPropagation(); setCollapsed((c) => ({ ...c, [p.root]: expanded })); }}>
                    {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </span>
                )}
              </div>
              {expanded && p.chats.slice(0, 5).map((c) => recentRow(c, true))}
            </React.Fragment>
          );
        })}
        <button className="kx-project kx-ghost" onClick={onOpenFolder} title="Open a folder as a project">
          <FolderPlus size={16} /><span className="name">Open a folder</span>
        </button>
        </>}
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
      {chatMenu && (() => {
        const c = s.chats.find((x) => x.id === chatMenu.id);
        if (!c) return null;
        return (
          <Popover anchor={chatMenu.anchor} onClose={() => setChatMenu(null)} width={190} below align="left">
            <div className="acct-menu">
              <button className="acct-item" onClick={() => { setChatMenu(null); setRenamingChat(c.id); }}><Pencil size={15} /><span>Rename</span></button>
              {c.running && <button className="acct-item" onClick={() => { setChatMenu(null); store.stop(c.id); }}><Square size={15} /><span>Stop</span></button>}
              <div className="acct-sep" />
              <button className="acct-item danger" onClick={() => { setChatMenu(null); deleteChat(c); }}><Trash2 size={15} /><span>Delete</span></button>
            </div>
          </Popover>
        );
      })()}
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
      <button className={'kx-rail-btn' + (homePage === 'customize' ? ' on' : '')} title="Plugins & skills" onClick={onCustomize}><Cable size={18} /></button>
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
  const who = settings.loggedIn ? (settings.username || settings.account?.email || settings.account?.name || 'API key') : '';
  const u = settings.usageToday;
  const showUsage = settings.loggedIn && u && (!settings.provider || settings.provider === 'unsloth');
  // A new version: a blue button right next to the name. Update → downloading % → Restart.
  const upd = update && update.version && ['available', 'downloading', 'ready'].includes(update.status) ? update : null;
  const updLabel = !upd ? '' : upd.status === 'ready' ? 'Restart' : upd.status === 'downloading' ? `${Math.round(upd.percent || 0)}%` : 'Update';
  return (
    <>
      {showUsage && (
        <button className="hs-usage" title={`${Math.round(u.percent)}% of today's ${u.planName || 'Free'} usage. Resets at midnight.`} onClick={onSettings}>
          <span className="lbl"><span>Today</span><span>{Math.round(u.percent)}%</span></span>
          <span className="bar"><i style={{ width: `${Math.max(2, Math.min(100, u.percent))}%` }} /></span>
        </button>
      )}
      <div className="hs-user">
        <button className="hs-acct" title="Account" onClick={(e) => setAcct(acct ? null : e.currentTarget)}>
          <Avatar size={26} name={who} />
          <span className="name">{settings.loggedIn ? who : 'Log in'}</span>
        </button>
        {upd && (
          <button className={'hs-update' + (upd.status === 'downloading' ? ' busy' : '')} disabled={upd.status === 'downloading'} title={upd.status === 'ready' ? `Restart to finish updating to ${upd.version}` : `Update ${APP_NAME} to ${upd.version}`} onClick={onUpdate}>
            {upd.status === 'downloading' ? <Loader2 size={12} className="spin" /> : <ArrowUpCircle size={13} />}{updLabel}
          </button>
        )}
      </div>
      {acct && (
        <Popover anchor={acct} onClose={() => setAcct(null)} width={250}>
          <div className="acct-menu">
            {settings.loggedIn && (
              <div className="acct-head">
                <Avatar size={30} name={who} />
                <div style={{ minWidth: 0 }}><div className="nm">{who}</div>{settings.username && settings.account?.email && <div className="em">{settings.account.email}</div>}</div>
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
