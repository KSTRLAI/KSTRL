import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp, Download, Copy, Trash2, FolderOpen, MessageCircle, RotateCcw, X, Loader2, CircleAlert, Play, ChevronDown, Check,
  Square, RectangleHorizontal, RectangleVertical, KeyRound, Image as ImageIcon, Clapperboard, Wand2, Clock,
} from 'lucide-react';
import { Popover } from './ChatView.jsx';

const api = window.kstrl;
const cleanErr = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

const IMAGE_STYLES = [
  ['none', 'No style', ''],
  ['photo', 'Photo', ', photorealistic photograph, natural light, shot on a 35mm lens, high detail'],
  ['cinematic', 'Cinematic', ', cinematic film still, dramatic lighting, shallow depth of field, color graded'],
  ['illustration', 'Illustration', ', clean digital illustration, bold shapes, soft shading'],
  ['3d', '3D', ', 3D render, soft studio lighting, smooth materials, octane style'],
  ['anime', 'Anime', ', anime style, crisp line art, vibrant colors'],
  ['pixel', 'Pixel art', ', detailed pixel art, limited palette, 16-bit style'],
  ['sketch', 'Sketch', ', pencil sketch on textured paper, hand-drawn lines'],
];
const VIDEO_STYLES = [
  ['none', 'No style', ''],
  ['cinematic', 'Cinematic', '. Cinematic, anamorphic lens, dramatic lighting, smooth camera movement.'],
  ['documentary', 'Documentary', '. Handheld documentary style, natural light, realistic.'],
  ['animation', 'Animation', '. Stylized 3D animation, soft lighting, playful motion.'],
  ['drone', 'Drone shot', '. Sweeping aerial drone shot, wide establishing view.'],
  ['slowmo', 'Slow motion', '. Slow motion, high frame rate, crisp detail.'],
];
const IMAGE_IDEAS = [
  'A cozy reading nook in a treehouse at golden hour, plants everywhere',
  'A friendly robot barista making latte art, isometric',
  'Minimal poster of a mountain range at dawn, layered blue tones',
  'Product shot of wireless earbuds on wet black stone, studio light',
];
const VIDEO_IDEAS = [
  'A paper boat sailing down a rainy city street, close-up, reflections in puddles',
  'Time-lapse of a cactus blooming in the desert at sunrise',
  'A golden retriever puppy chasing bubbles in a sunny backyard',
  'Neon-lit food truck at night in light rain, steam rising',
];

function ago(t) {
  const s = Math.max(1, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return new Date(t).toLocaleDateString();
}

function Seg({ value, options, onChange }) {
  return (
    <div className="st-seg">
      {options.map(([id, label, I]) => (
        <button key={id} className={value === id ? 'on' : ''} onClick={() => onChange(id)} title={label}>{I && <I size={13} />}<span>{label}</span></button>
      ))}
    </div>
  );
}

function Elapsed({ since }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const s = Math.round((Date.now() - since) / 1000);
  return <>{s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`}</>;
}

function Card({ it, onOpen, onAct }) {
  const ratio = it.kind === 'video' ? (it.aspect === 'portrait' ? '9 / 16' : '16 / 9') : it.aspect === 'portrait' ? '2 / 3' : it.aspect === 'landscape' ? '3 / 2' : '1 / 1';
  const vref = useRef(null);
  const busy = it.status === 'running' || it.status === 'queued';
  return (
    <div className={'st-card ' + it.status} style={{ aspectRatio: ratio }}>
      {it.status === 'done' && it.kind === 'image' && <img src={it.url} alt={it.display} loading="lazy" onClick={() => onOpen(it)} draggable={false} />}
      {it.status === 'done' && it.kind === 'video' && (
        <div className="st-vid" onClick={() => onOpen(it)}
          onMouseEnter={() => { try { vref.current?.play(); } catch {} }}
          onMouseLeave={() => { const v = vref.current; if (v) { v.pause(); v.currentTime = 0; } }}>
          <video ref={vref} src={it.url} poster={it.thumbUrl || undefined} muted loop playsInline preload="metadata" />
          <span className="st-play"><Play size={14} fill="currentColor" /></span>
          <span className="st-dur">{it.seconds}s</span>
        </div>
      )}
      {busy && (
        <div className="st-busy">
          <div className="st-shimmer" />
          <div className="st-busy-in">
            {it.kind === 'video' && it.status === 'running' && !it.downloading
              ? <div className="st-ring" style={{ '--p': `${Math.max(3, it.progress || 0)}%` }}><span>{it.progress || 0}%</span></div>
              : <Loader2 size={20} className="spin" />}
            <div className="t">{it.downloading ? 'Downloading…' : it.status === 'queued' ? 'In the queue…' : it.kind === 'video' ? 'Rendering video…' : 'Creating…'}</div>
            <div className="d"><Clock size={11} /> <Elapsed since={it.createdAt} /></div>
          </div>
        </div>
      )}
      {it.status === 'failed' && (
        <div className="st-fail">
          <CircleAlert size={18} />
          <div className="t">Didn’t work</div>
          <div className="d">{it.error}</div>
          <div className="row">
            <button className="btn" onClick={() => onAct('retry', it)}><RotateCcw size={13} /> Retry</button>
            <button className="btn ghost" onClick={() => onAct('remove', it)}><Trash2 size={13} /></button>
          </div>
        </div>
      )}
      {it.status === 'done' && (
        <div className="st-over">
          <div className="st-prompt">{it.display}</div>
          <div className="st-acts">
            {it.kind === 'image' && <button title="Use in SuperChat" onClick={() => onAct('chat', it)}><MessageCircle size={14} /></button>}
            {it.kind === 'image' && <button title="Copy" onClick={() => onAct('copy', it)}><Copy size={14} /></button>}
            <button title="Save as…" onClick={() => onAct('save', it)}><Download size={14} /></button>
            <button title="Delete" onClick={() => onAct('remove', it)}><Trash2 size={14} /></button>
          </div>
        </div>
      )}
    </div>
  );
}

function Lightbox({ it, list, onClose, onAct, onNav }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight') onNav(1); if (e.key === 'ArrowLeft') onNav(-1); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose, onNav]);
  return (
    <div className="lightbox" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <button className="lb-x" onClick={onClose} title="Close (Esc)"><X size={18} /></button>
      <div className="lb-media">
        {it.kind === 'image' ? <img src={it.url} alt={it.display} /> : <video src={it.url} poster={it.thumbUrl || undefined} controls autoPlay loop playsInline />}
      </div>
      <aside className="lb-side">
        <div className="lb-k">{it.kind === 'image' ? 'Image' : 'Video'} · {it.modelName}</div>
        <p className="lb-p">{it.display}</p>
        {it.revised && it.revised !== it.prompt && <p className="lb-r">Model’s version: {it.revised}</p>}
        <div className="lb-meta">
          {it.width ? <span>{it.width}×{it.height}</span> : null}
          {it.seconds ? <span>{it.seconds}s</span> : null}
          <span>{new Date(it.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
        </div>
        <div className="lb-acts">
          <button className="btn grad" onClick={() => onAct('save', it)}><Download size={14} /> Save as…</button>
          {it.kind === 'image' && <button className="btn" onClick={() => onAct('chat', it)}><MessageCircle size={14} /> Use in SuperChat</button>}
          {it.kind === 'image' && <button className="btn" onClick={() => onAct('copy', it)}><Copy size={14} /> Copy image</button>}
          <button className="btn" onClick={() => onAct('again', it)}><Wand2 size={14} /> Make another</button>
          <button className="btn" onClick={() => onAct('reveal', it)}><FolderOpen size={14} /> Show in folder</button>
          <button className="btn ghost danger" onClick={() => { onAct('remove', it); onClose(); }}><Trash2 size={14} /> Delete</button>
        </div>
        {list.length > 1 && <div className="lb-nav"><button className="btn ghost" onClick={() => onNav(-1)}>← Previous</button><button className="btn ghost" onClick={() => onNav(1)}>Next →</button></div>}
      </aside>
    </div>
  );
}

export default function Studio({ kind, settings, seed, onToast, onConnect, onToChat }) {
  const isVideo = kind === 'video';
  const [st, setSt] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState('none');
  const [aspect, setAspect] = useState(isVideo ? 'landscape' : 'square');
  const [n, setN] = useState(1);
  const [seconds, setSeconds] = useState('4');
  const [model, setModel] = useState(settings[isVideo ? 'videoModel' : 'imageModel'] || (isVideo ? 'sora-2' : 'gpt-image-1'));
  const [pop, setPop] = useState(null);
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const taRef = useRef(null);

  useEffect(() => { api.media.state().then(setSt); return api.media.onChanged(setSt); }, []);
  useEffect(() => { api.media.state().then(setSt); }, [settings.hasOpenaiKey, settings.hasGrokKey]);
  useEffect(() => { if (seed?.prompt) { setPrompt(seed.prompt); setTimeout(() => taRef.current?.focus(), 30); } }, [seed?.n]); // eslint-disable-line
  useEffect(() => { setTimeout(() => taRef.current?.focus(), 30); }, []);
  useLayoutEffect(() => { const ta = taRef.current; if (!ta) return; ta.style.height = 'auto'; ta.style.height = Math.min(180, ta.scrollHeight) + 'px'; }, [prompt]);

  const models = (isVideo ? st?.videoModels : st?.imageModels) || [];
  const cur = models.find((m) => m.id === model) || models[0];
  const haveKey = cur ? !!st?.providers?.[cur.provider] : true;
  const items = useMemo(() => (st?.items || []).filter((x) => x.kind === kind), [st, kind]);
  const done = items.filter((x) => x.status === 'done');
  const running = items.filter((x) => x.status === 'running' || x.status === 'queued').length;
  const styles = isVideo ? VIDEO_STYLES : IMAGE_STYLES;
  const styleDef = styles.find((x) => x[0] === style) || styles[0];

  const pickModel = (id) => { setModel(id); window.kstrl.settings.update({ [isVideo ? 'videoModel' : 'imageModel']: id }); setPop(null); };

  const go = async (text = prompt, opts = {}) => {
    const t = text.trim();
    if (!t || busy) return;
    if (!haveKey) { onConnect(); return; }
    setBusy(true);
    try {
      const full = t + (styleDef[2] || '');
      if (isVideo) await api.media.video({ prompt: full, display: t, model: cur.id, seconds: opts.seconds || seconds, aspect: opts.aspect || aspect });
      else await api.media.image({ prompt: full, display: t, model: cur.id, aspect: opts.aspect || aspect, n: opts.n || n });
      if (!opts.keep) setPrompt('');
    } catch (e) { onToast(cleanErr(e)); }
    setBusy(false);
  };

  const act = async (what, it) => {
    try {
      if (what === 'remove') await api.media.remove(it.id);
      if (what === 'retry') await api.media.retry(it.id);
      if (what === 'reveal') await api.media.reveal(it.id);
      if (what === 'copy') { await api.media.copy(it.id); onToast('Image copied'); }
      if (what === 'save') { const p = await api.media.saveAs(it.id); if (p) onToast(`Saved to ${p}`); }
      if (what === 'chat') onToChat(it.id);
      if (what === 'again') { setOpen(null); setPrompt(it.display); go(it.display, { keep: true, aspect: it.aspect, seconds: it.seconds, n: 1 }); }
    } catch (e) { onToast(cleanErr(e)); }
  };
  const nav = (d) => {
    if (!open) return;
    const i = done.findIndex((x) => x.id === open.id);
    const next = done[(i + d + done.length) % done.length];
    if (next) setOpen(next);
  };
  const openItem = open && (st?.items || []).find((x) => x.id === open.id);

  const ideas = isVideo ? VIDEO_IDEAS : IMAGE_IDEAS;
  const Icon = isVideo ? Clapperboard : ImageIcon;

  return (
    <div className="studio">
      <div className="st-scroll">
        <header className="st-head">
          <div className="st-title">
            <span className="st-badge"><Icon size={18} /></span>
            <div>
              <h1>{isVideo ? 'Video' : 'Image'}</h1>
              <p>{isVideo ? 'Turn a description into a short video clip, with sound.' : 'Describe anything and Super paints it.'}</p>
            </div>
          </div>
          <div className="st-stats">
            {running > 0 && <span className="st-live"><i /> {running} in progress</span>}
            <span>{done.length} {isVideo ? (done.length === 1 ? 'video' : 'videos') : (done.length === 1 ? 'image' : 'images')}</span>
          </div>
        </header>

        {items.length === 0 ? (
          <div className="st-empty">
            <div className="st-empty-art"><img src="./logo.png" alt="" /></div>
            <h2>{isVideo ? 'Your first video starts here' : 'Your gallery is empty'}</h2>
            <p>{isVideo ? 'Videos take a minute or two. You can keep using Super while they render.' : 'Pick an idea to get going, or write your own below.'}</p>
            <div className="st-ideas">
              {ideas.map((x) => <button key={x} onClick={() => { setPrompt(x); taRef.current?.focus(); }}><Wand2 size={13} />{x}</button>)}
            </div>
          </div>
        ) : (
          <div className={'st-grid' + (isVideo ? ' vids' : '')}>
            {items.map((it) => <Card key={it.id} it={it} onOpen={setOpen} onAct={act} />)}
          </div>
        )}
      </div>

      <div className="st-dock">
        {!haveKey && st && (
          <div className="st-key">
            <KeyRound size={15} />
            <div className="tx"><b>{cur?.provider === 'grok' ? 'Add your Grok (xAI) API key' : 'Add your OpenAI API key'}</b> to {isVideo ? 'make videos with Sora 2' : `create images with ${cur?.name || 'GPT Image'}`}. It’s stored encrypted on this PC.</div>
            <button className="btn grad" onClick={onConnect}>Add key</button>
          </div>
        )}
        <div className="st-composer">
          <textarea
            ref={taRef}
            rows={1}
            value={prompt}
            placeholder={isVideo ? 'Describe a scene: who or what, where, the camera and the mood…' : 'Describe the image you want…'}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } }}
          />
          <div className="st-row">
            <button className="chip-btn" onClick={(e) => setPop({ kind: 'model', anchor: e.currentTarget })}>{cur?.name || 'Model'} <ChevronDown size={11} /></button>
            <button className="chip-btn" onClick={(e) => setPop({ kind: 'style', anchor: e.currentTarget })}><Wand2 size={12} /> {styleDef[1]} <ChevronDown size={11} /></button>
            {(isVideo || cur?.sizes) && (
              <Seg value={aspect} onChange={setAspect} options={isVideo
                ? [['landscape', '16:9', RectangleHorizontal], ['portrait', '9:16', RectangleVertical]]
                : [['square', '1:1', Square], ['portrait', '2:3', RectangleVertical], ['landscape', '3:2', RectangleHorizontal]]} />
            )}
            {isVideo
              ? <Seg value={seconds} onChange={setSeconds} options={[['4', '4s'], ['8', '8s'], ['12', '12s']]} />
              : <Seg value={String(n)} onChange={(v) => setN(Number(v))} options={[['1', '×1'], ['2', '×2'], ['4', '×4']]} />}
            <span className="spacer" />
            <button className="send grad" title={haveKey ? (isVideo ? 'Make video (Enter)' : 'Create (Enter)') : 'Add an API key first'} disabled={!prompt.trim() || busy} onClick={() => go()}>
              {busy ? <Loader2 size={15} className="spin" /> : <ArrowUp size={16} strokeWidth={2.6} />}
            </button>
          </div>
        </div>
        <div className="st-foot">{isVideo ? 'Sora videos are made by OpenAI and billed to your OpenAI account.' : `Images are made by ${cur?.provider === 'grok' ? 'xAI' : 'OpenAI'} and billed to that account.`} Everything you make is saved on this PC.</div>
      </div>

      {pop?.kind === 'model' && (
        <Popover anchor={pop.anchor} onClose={() => setPop(null)} width={290}>
          <div className="head label">Model</div>
          {models.map((m) => (
            <button key={m.id} className={'opt' + (m.id === cur?.id ? ' sel' : '')} onClick={() => pickModel(m.id)}>
              <div style={{ flex: 1 }}><div className="n">{m.name} <span className="prov">{m.provider === 'grok' ? 'xAI' : 'OpenAI'}</span></div><div className="d">{m.d}{!st?.providers?.[m.provider] ? ' · needs a key' : ''}</div></div>
              {m.id === cur?.id && <Check size={14} className="check" />}
            </button>
          ))}
        </Popover>
      )}
      {pop?.kind === 'style' && (
        <Popover anchor={pop.anchor} onClose={() => setPop(null)} width={220}>
          <div className="head label">Style</div>
          {styles.map(([id, label]) => (
            <button key={id} className={'opt' + (id === style ? ' sel' : '')} onClick={() => { setStyle(id); setPop(null); }}>
              <div style={{ flex: 1 }}><div className="n">{label}</div></div>
              {id === style && <Check size={14} className="check" />}
            </button>
          ))}
        </Popover>
      )}
      {openItem && openItem.status === 'done' && <Lightbox it={openItem} list={done} onClose={() => setOpen(null)} onAct={act} onNav={nav} />}
    </div>
  );
}
