import React, { useEffect, useState } from 'react';
import { Minus, Square, Copy, X } from 'lucide-react';

const api = window.kstrl;
const MAC = api?.platform === 'darwin';

// Window buttons (Lucide icons), drawn by the app on Windows and Linux (macOS keeps its traffic lights).
const Glyph = {
  min: <Minus size={14} strokeWidth={1.75} />,
  max: <Square size={12} strokeWidth={1.75} />,
  restore: <Copy size={12} strokeWidth={1.75} />,
  close: <X size={15} strokeWidth={1.75} />,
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
