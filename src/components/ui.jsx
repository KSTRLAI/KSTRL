// Command's own form controls, so no Windows/macOS menu or dialog ever shows up inside the app:
// - Select: a dropdown (replaces <select>)
// - confirmAsk(): a yes/no dialog (replaces window.confirm), shown by <ConfirmHost/> in App
import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Popover } from './ChatView.jsx';

// options: [[value, label], …] (a value may be a number or a string). Props like className and style go on the button.
export function Select({ value, options, onChange, className = '', style, mono = false, disabled = false, title, placeholder = 'Choose…', menuWidth, id }) {
  const btn = useRef(null);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const list = options.map((o) => (Array.isArray(o) ? o : [o, String(o)]));
  const cur = list.findIndex(([v]) => String(v) === String(value));
  const pick = (i) => { setOpen(false); if (i >= 0 && list[i] && String(list[i][0]) !== String(value)) onChange(list[i][0]); btn.current?.focus(); };
  useEffect(() => { if (open) setHi(Math.max(0, cur)); }, [open]); // eslint-disable-line
  useEffect(() => { if (open) document.querySelector(`.ui-opt[data-i="${hi}"]`)?.scrollIntoView({ block: 'nearest' }); }, [hi, open]);
  const onKey = (e) => {
    if (disabled) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); setOpen(true); }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(list.length - 1, h + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setHi(0); }
    else if (e.key === 'End') { e.preventDefault(); setHi(list.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(hi); }
    else if (e.key === 'Tab') setOpen(false);
    else if (e.key.length === 1) { // type a letter to jump to the next option starting with it
      const k = e.key.toLowerCase();
      const n = list.length;
      for (let j = 1; j <= n; j++) { const i = (hi + j) % n; if (String(list[i][1]).toLowerCase().startsWith(k)) { setHi(i); break; } }
    }
  };
  const width = menuWidth || Math.max(180, Math.min(420, btn.current?.offsetWidth || 180));
  return (
    <>
      <button ref={btn} id={id} type="button" className={'ui-select' + (mono ? ' mono' : '') + (open ? ' open' : '') + (className ? ' ' + className : '')} style={style}
        disabled={disabled} title={title} aria-haspopup="listbox" aria-expanded={open}
        onClick={() => !disabled && setOpen((o) => !o)} onKeyDown={onKey}>
        <span className="v">{cur >= 0 ? list[cur][1] : placeholder}</span>
        <ChevronDown size={14} className="chev" />
      </button>
      {open && (
        <Popover anchor={btn.current} onClose={() => setOpen(false)} width={width} below align="left">
          <div className="ui-menu" role="listbox">
            {list.map(([v, l], i) => (
              <button key={String(v)} type="button" role="option" aria-selected={i === cur} data-i={i}
                className={'ui-opt' + (i === hi ? ' hi' : '') + (i === cur ? ' sel' : '') + (mono ? ' mono' : '')}
                onMouseEnter={() => setHi(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i)}>
                <span className="l">{l}</span>
                {i === cur && <Check size={15} className="ck" />}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}

// ---- confirmAsk: a yes/no question in Command's own dialog ----
let showConfirm = null;
export function confirmAsk(message, { title = 'Are you sure?', ok = 'OK', cancel = 'Cancel', danger = false } = {}) {
  if (!showConfirm) return Promise.resolve(window.confirm(message)); // only before the app has mounted
  return new Promise((resolve) => showConfirm({ message, title, ok, cancel, danger, resolve }));
}

export function ConfirmHost() {
  const [q, setQ] = useState(null);
  const okRef = useRef(null);
  useEffect(() => { showConfirm = setQ; return () => { showConfirm = null; }; }, []);
  useEffect(() => { if (q) setTimeout(() => okRef.current?.focus(), 0); }, [q]);
  if (!q) return null;
  const done = (yes) => { setQ(null); q.resolve(yes); };
  return (
    <div className="ui-confirm-back" onMouseDown={(e) => e.target === e.currentTarget && done(false)}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } }}>
      <div className="ui-confirm" role="alertdialog" aria-modal="true">
        <h3>{q.title}</h3>
        <p>{q.message}</p>
        <div className="row">
          <button className="btn" onClick={() => done(false)}>{q.cancel}</button>
          <button ref={okRef} className={'btn ' + (q.danger ? 'danger-solid' : 'light')} onClick={() => done(true)}>{q.ok}</button>
        </div>
      </div>
    </div>
  );
}
