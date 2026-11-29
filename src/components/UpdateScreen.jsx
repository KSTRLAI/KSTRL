import React, { useEffect, useRef, useState } from 'react';
import { X, ExternalLink } from 'lucide-react';

const api = window.kstrl;

// Full-page update screen. The Kestrel cog animation plays on the logo's own blue; while the update
// downloads and installs, the animation fills the page.
export default function UpdateScreen({ update, onLater, onTried }) {
  const [restarting, setRestarting] = useState(false);
  const vid = useRef(null);
  const busy = update.status === 'downloading' || restarting;
  const pct = Math.max(0, Math.min(100, Math.round(update.percent ?? 0)));
  useEffect(() => { vid.current?.play?.().catch(() => {}); }, [busy]);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !restarting) onLater(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [restarting, onLater]);

  const start = () => { onTried(); api.update.download(); if (update.manual) onLater(); };
  const restart = () => { setRestarting(true); setTimeout(() => api.update.install(), 900); };

  const title = restarting ? 'Restarting…'
    : update.status === 'downloading' ? 'Updating Kestrel Code'
    : update.status === 'ready' ? `Kestrel Code ${update.version} is ready`
    : update.status === 'error' ? 'The update didn’t work'
    : `Kestrel Code ${update.version} is here`;
  const sub = restarting ? 'Kestrel Code opens again in the new version in a moment.'
    : update.status === 'downloading' ? `Getting version ${update.version}. It restarts by itself when it’s done.`
    : update.status === 'ready' ? 'Restart to finish. Chats in progress will stop; everything else is kept.'
    : update.status === 'error' ? `${update.error || 'Something went wrong.'} You can download it from the releases page instead.`
    : `You have ${update.current}. ${update.manual ? 'Download the new version from the releases page.' : 'Update now — your chats, settings and login carry over.'}`;

  return (
    <div className={'up-screen' + (busy ? ' busy' : '')}>
      {!busy && <button className="up-close" title="Later (Esc)" onClick={onLater}><X size={18} /></button>}
      <div className="up-stage">
        <div className="up-logo">
          <video ref={vid} src="./update-anim.webm" autoPlay loop muted playsInline />
        </div>
        <h1>{title}</h1>
        <p>{sub}</p>
        {update.status === 'downloading' && !restarting && (
          <div className="up-progress"><div className="up-track"><div style={{ width: `${pct}%` }} /></div><span>{pct}%</span></div>
        )}
        {!busy && (
          <div className="up-actions">
            <button className="btn up-later" onClick={onLater}>Later</button>
            {update.status === 'error'
              ? <button className="btn grad up-go" onClick={() => { api.shell.openExternal(update.page); onLater(); }}>Open releases page <ExternalLink size={14} /></button>
              : update.status === 'ready'
                ? <button className="btn grad up-go" onClick={restart}>Restart now</button>
                : <button className="btn grad up-go" onClick={start}>{update.manual ? 'Download' : 'Update now'}</button>}
          </div>
        )}
        {update.status === 'downloading' && !restarting && <button className="up-hide" onClick={onLater}>Keep working — it updates in the background</button>}
      </div>
    </div>
  );
}
