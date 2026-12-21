// The side panel (top-right panel button): what the current chat is touching. Changes it made (open a diff),
// code it read, and the websites it searched or opened.
import React, { useMemo, useState } from 'react';
import { FilePen, FilePlus2, FileCode2, Globe, Search, X, ExternalLink, FolderTree, TerminalSquare } from 'lucide-react';
import { useChats, activeChat } from '../lib/chatStore.js';
import { lineDiffStat } from './ChatView.jsx';
import { APP_NAME } from '../lib/flavor.js';

const api = window.kstrl;
const base = (p) => String(p || '').split(/[\\/]/).pop();
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

export default function SidePanel({ onOpenDiff, onOpenFile, onClose }) {
  const s = useChats();
  const chat = activeChat(s);
  const [tab, setTab] = useState('changes');
  const data = useMemo(() => {
    const changes = new Map(); const code = new Map(); const sites = new Map(); const cmds = [];
    for (const it of chat?.items || []) {
      if (it.type !== 'assistant') continue;
      for (const b of it.blocks || []) {
        if (b.kind !== 'tool') continue;
        const p = b.input?.path;
        if (b.diff?.path) {
          const prev = changes.get(b.diff.path);
          changes.set(b.diff.path, { path: b.diff.path, before: prev ? prev.before : b.diff.before, after: b.diff.after, created: prev ? prev.created : b.name === 'write_file' && !b.diff.before });
        } else if (['read_file', 'list_files', 'search_files', 'search', 'codebase_search'].includes(b.name)) {
          const key = p || b.input?.query || '.';
          code.set(key, { key, name: b.name, path: p, query: b.input?.query, count: (code.get(key)?.count || 0) + 1 });
        } else if (b.name === 'run_command' && b.input?.command) {
          cmds.push({ cmd: b.input.command, ok: b.status !== 'err' });
        }
        if (['web_search', 'fetch_url'].includes(b.name)) {
          if (b.name === 'web_search' && b.input?.query) sites.set('q:' + b.input.query, { query: b.input.query });
          for (const l of b.links || (b.input?.url ? [{ url: b.input.url, title: b.input.url }] : [])) if (l.url) sites.set(l.url, { url: l.url, title: l.title || l.url, opened: b.name === 'fetch_url' || sites.get(l.url)?.opened });
        }
      }
    }
    return { changes: [...changes.values()], code: [...code.values()], sites: [...sites.values()], cmds };
  }, [chat]);
  const tabs = [['changes', 'Changes', data.changes.length], ['code', 'Code', data.code.length + data.cmds.length], ['web', 'Websites', data.sites.filter((x) => x.url).length]];
  return (
    <aside className="side-panel">
      <div className="sp-head">
        <div className="sp-tabs">
          {tabs.map(([id, label, n]) => <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}{n > 0 && <span className="n">{n}</span>}</button>)}
        </div>
        <button className="cx-ib" title="Close panel" onClick={onClose}><X size={15} /></button>
      </div>
      <div className="sp-body">
        {tab === 'changes' && (data.changes.length ? data.changes.map((f) => {
          const st = lineDiffStat(f.before, f.after);
          return (
            <button key={f.path} className="sp-row" title={f.path} onClick={() => onOpenDiff?.(f)}>
              {f.created ? <FilePlus2 size={15} /> : <FilePen size={15} />}
              <span className="nm">{base(f.path)}</span><span className="pth">{f.path}</span>
              <span className="st"><b className="add">+{st.added}</b> <b className="del">−{st.removed}</b></span>
            </button>
          );
        }) : <Empty icon={FilePen} text={`Files ${APP_NAME} changes in this chat show up here. Click one to see the diff.`} />)}
        {tab === 'code' && (data.code.length || data.cmds.length ? <>
          {data.code.map((c) => (
            <button key={c.key} className="sp-row" title={c.path || c.query} onClick={() => c.path && c.name === 'read_file' && onOpenFile?.(c.path)}>
              {c.name === 'read_file' ? <FileCode2 size={15} /> : c.name === 'list_files' ? <FolderTree size={15} /> : <Search size={15} />}
              <span className="nm">{c.path ? base(c.path) || c.path : `“${c.query}”`}</span>
              <span className="pth">{c.name === 'read_file' ? c.path : c.name === 'list_files' ? 'listed' : 'searched'}</span>
              {c.count > 1 && <span className="st">×{c.count}</span>}
            </button>
          ))}
          {data.cmds.map((c, i) => <div key={i} className={'sp-row cmd' + (c.ok ? '' : ' bad')} title={c.cmd}><TerminalSquare size={15} /><span className="nm mono">{c.cmd}</span></div>)}
        </> : <Empty icon={FileCode2} text={`Code ${APP_NAME} reads, searches and runs in this chat shows up here.`} />)}
        {tab === 'web' && (data.sites.length ? data.sites.map((w) => w.url ? (
          <button key={w.url} className="sp-row site" title={w.url} onClick={() => api.shell.openExternal(w.url)}>
            <Globe size={15} />
            <span className="nm">{w.title}</span><span className="pth">{host(w.url)}{w.opened ? ' · read' : ''}</span>
            <ExternalLink size={13} className="go" />
          </button>
        ) : (
          <div key={'q' + w.query} className="sp-row q"><Search size={15} /><span className="nm">Searched “{w.query}”</span></div>
        )) : <Empty icon={Globe} text={`Websites ${APP_NAME} searches or reads in this chat show up here.`} />)}
      </div>
    </aside>
  );
}

function Empty({ icon: I, text }) {
  return <div className="sp-empty"><I size={22} /><div>{text}</div></div>;
}
