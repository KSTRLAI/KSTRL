import React, { useEffect, useState } from 'react';

const api = window.kstrl;
const MAC = api?.platform === 'darwin';

// Rounded window buttons, drawn by the app on Windows and Linux (macOS keeps its traffic lights).
const Glyph = {
  min: <svg width="12" height="12" viewBox="0 0 12 12"><path d="M2.5 6h7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>,
  max: <svg width="12" height="12" viewBox="0 0 12 12"><rect x="2.25" y="2.25" width="7.5" height="7.5" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>,
  restore: <svg width="12" height="12" viewBox="0 0 12 12"><rect x="1.9" y="3.6" width="6.5" height="6.5" rx="1.9" fill="none" stroke="currentColor" strokeWidth="1.2" /><path d="M4.2 2.2h3.6a2 2 0 0 1 2 2v3.6" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>,
  close: <svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>,
};

export function WindowControls() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    if (MAC || !api?.win) return undefined;
    api.win.isMax().then(setMax).catch(() => {});
    return api.win.onMaximized((m) => setMax(!!m));
  }, []);
  if (MAC || !api?.win) return null;
  return (
    <div className="wc">
      <button className="wc-btn" title="Minimize" onClick={() => api.win.minimize()}>{Glyph.min}</button>
      <button className="wc-btn" title={max ? 'Restore' : 'Maximize'} onClick={() => api.win.toggleMax().then(setMax)}>{max ? Glyph.restore : Glyph.max}</button>
      <button className="wc-btn close" title="Close" onClick={() => api.win.close()}>{Glyph.close}</button>
    </div>
  );
}

// The top strip: a place to drag the window, optional tools and title, and the window buttons. No menu bar:
// everything the menus did is in the app (sidebar, Settings, the command palette Ctrl+Shift+P) and its shortcuts.
export default function TitleBar({ title, left, right }) {
  return (
    <div className="titlebar">
      {left && <div className="tb-tools">{left}</div>}
      <div className="center" onDoubleClick={() => api?.win?.toggleMax()} />
      {title && <span className="tb-title">{title}</span>}
      {right && <div className="tb-tools">{right}</div>}
      <WindowControls />
    </div>
  );
}
