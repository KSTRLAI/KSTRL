import React, { useEffect, useState } from 'react';
import { Check, ChevronRight, ChevronLeft, Info, SlidersHorizontal } from 'lucide-react';

// Flagship first, like the reference dropdown.
const ORDER = ['colossus-4', 'colossus-3', 'colossus-2.2', 'colossus-2.1'];
const NOTE = { 'colossus-4': 'Uses 6× usage', 'colossus-3': 'Uses 4× usage' };

export const enabledModels = (info, settings) => {
  const all = (info?.models || []).filter((m) => !m.hidden).sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
  const on = settings.enabledModels;
  const list = Array.isArray(on) ? all.filter((m) => on.includes(m.id)) : all;
  return list.length ? list : all;
};

// Picks the model for a request: Plan → Colossus 2.1 (saves usage); UltraCode effort → Colossus 2.2 UC;
// "Auto" → by task size. The main process applies the same Plan/UltraCode rules.
export function resolveModel(info, settings, { text = '', contextCount = 0, mode } = {}) {
  const all = info?.models || [];
  if ((mode || settings.mode) === 'plan') {
    const m = all.find((x) => x.id === 'colossus-2.1');
    if (m) return { model: m, auto: false };
  }
  if (settings.effort === 'ultracode') {
    const uc = all.find((m) => m.id === 'colossus-2.2-uc');
    if (uc) return { model: uc, auto: false };
  }
  const list = enabledModels(info, settings);
  if (settings.model !== 'auto') return { model: list.find((m) => m.id === settings.model) || list[0], auto: false };
  const pick = (...ids) => ids.map((id) => list.find((m) => m.id === id)).find(Boolean) || list[0];
  const effort = settings.effort;
  let m;
  if (effort === 'max' || contextCount > 2 || text.length >= 1200) m = pick('colossus-4', 'colossus-3', 'colossus-2.2', 'colossus-2.1');
  else if (effort === 'high' || contextCount > 1 || text.length >= 600) m = pick('colossus-2.2', 'colossus-3', 'colossus-4', 'colossus-2.1');
  else if (mode === 'build' || contextCount > 0 || text.length >= 220) m = pick('colossus-2.1', 'colossus-2.2', 'colossus-3');
  else m = pick('colossus-2.1', 'colossus-2.2', 'colossus-3');
  return { model: m, auto: true };
}

// Another AI's API (OpenAI, xAI, Anthropic) with its models loaded: { provider, list, current }. Otherwise null.
const PROVIDER_NAME = { openai: 'OpenAI', grok: 'xAI', anthropic: 'Anthropic' };
export function providerPick(settings) {
  const p = settings?.provider;
  const got = p && p !== 'unsloth' && settings.providerModels?.[p];
  if (!got || !got.list?.length) return null;
  const want = settings.providerModel?.[p];
  const current = got.list.find((m) => m.id === want) || got.list.find((m) => m.id === got.default) || got.list[0];
  return { provider: p, label: PROVIDER_NAME[p] || p, list: got.list, current };
}

// What the model button shows: the model in white and the effort in grey ("Colossus 3  High").
// UltraCode shows as an effort, never as "Colossus 2.2 UC".
export function modelParts(info, settings) {
  const effort = (info?.efforts || []).find((e) => e.id === settings.effort);
  let name;
  const pp = providerPick(settings);
  if (pp) name = pp.current.name;
  else if (settings.mode === 'plan') name = 'Colossus 2.1';
  else if (settings.model === 'auto') name = 'Auto';
  else name = (info?.models || []).find((m) => m.id === settings.model)?.name || 'Model';
  return { name, effort: settings.fastMode ? 'Fast' : effort?.name || '' };
}

// Name shown on a reply. UltraCode runs Colossus 2.2 UC under the hood but is shown as an effort.
export function runLabel(info, settings, model, auto) {
  if (!model) return '';
  const pp = providerPick(settings);
  if (pp) return pp.current.name;
  if (model.id === 'colossus-2.2-uc') return `${modelParts(info, settings).name} · UltraCode`;
  return auto ? `${model.name} · Auto` : model.name;
}

export function modelLabel(info, settings) {
  const p = modelParts(info, settings);
  return p.effort ? `${p.name} ${p.effort}` : p.name;
}

// The provider's own models, by their names. A filter box shows up when the list is long.
function ProviderList({ pp, settings, onSettings, onClose }) {
  const [q, setQ] = useState('');
  const shown = pp.list.filter((m) => !q || (m.name + ' ' + m.id).toLowerCase().includes(q.toLowerCase()));
  const choose = (m) => { onSettings({ providerModel: { ...(settings.providerModel || {}), [pp.provider]: m.id } }); onClose(); };
  return (
    <>
      <div className="mm-label">{pp.label} models</div>
      {pp.list.length > 8 && <input className="mm-filter" autoFocus placeholder="Filter models" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="mm-scroll">
        {shown.map((m) => (
          <button key={m.id} className={'mm-item' + (m.id === pp.current.id ? ' sel' : '')} onClick={() => choose(m)} title={m.id}>
            <span className="nm">{m.name}</span>
            <span className="sp" />
            {m.id === pp.current.id && <Check size={18} className="ck" />}
          </button>
        ))}
        {!shown.length && <div className="mm-hint">No model matches.</div>}
      </div>
    </>
  );
}

export function ModelMenu({ info, settings, onSettings, onClose, onManage }) {
  const [view, setView] = useState('models'); // models | effort | more
  const pp = providerPick(settings);
  const enabled = enabledModels(info, settings);
  const list = enabled.filter((m) => !m.more); // the main list; the rest (Colossus 2.1) live under More models
  const moreList = enabled.filter((m) => m.more);
  const onMore = moreList.some((m) => m.id === settings.model);
  const efforts = info?.efforts || [];
  const effort = efforts.find((e) => e.id === settings.effort) || efforts.find((e) => e.id === 'normal') || efforts[0];
  const plan = settings.mode === 'plan';
  const fast = !!settings.fastMode;

  const choose = (m) => { onSettings({ model: m.id }); onClose(); };

  // Number keys pick a model, like the reference.
  useEffect(() => {
    const onKey = (e) => {
      if (pp || view !== 'models' || e.ctrlKey || e.altKey || e.metaKey || /input|textarea/i.test(e.target?.tagName || '')) return;
      const n = Number(e.key);
      if (n >= 1 && n <= list.length) { e.preventDefault(); choose(list[n - 1]); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (view === 'effort') return (
    <div className="mmenu">
      <button className="mm-back" onClick={() => setView('models')}><ChevronLeft size={16} /> Effort</button>
      <div className="mm-sep" />
      {efforts.map((e) => (
        <button key={e.id} className="mm-item two" onClick={() => { onSettings({ effort: e.id }); onClose(); }}>
          <span className="txt"><span className="nm">{e.name}</span><span className="desc">{e.description}</span></span>
          {e.id === effort?.id && <Check size={18} className="ck" />}
        </button>
      ))}
      {fast && <div className="mm-hint">Fast mode is on, so replies use the lightest effort.</div>}
    </div>
  );

  if (view === 'more') return (
    <div className="mmenu">
      <button className="mm-back" onClick={() => setView('models')}><ChevronLeft size={16} /> More models</button>
      <div className="mm-sep" />
      {moreList.map((m) => (
        <button key={m.id} className="mm-item two" onClick={() => choose(m)}>
          <span className="txt"><span className="nm">{m.name}</span><span className="desc">{m.description}</span></span>
          {settings.model === m.id && <Check size={18} className="ck" />}
        </button>
      ))}
      <button className="mm-item two" onClick={() => { onSettings({ model: 'auto' }); onClose(); }}>
        <span className="txt"><span className="nm">Auto</span><span className="desc">Picks a Colossus model for each request</span></span>
        {settings.model === 'auto' && <Check size={18} className="ck" />}
      </button>
      <div className="mm-sep" />
      <button className="mm-item" onClick={() => { onClose(); onManage(); }}>
        <SlidersHorizontal size={15} className="lead" />
        <span className="nm">Manage models…</span>
      </button>
    </div>
  );

  if (pp) return (
    <div className="mmenu">
      <ProviderList pp={pp} settings={settings} onSettings={onSettings} onClose={onClose} />
      <div className="mm-sep" />
      <button className="mm-item" onClick={() => setView('effort')}>
        <span className="nm">Effort</span>
        <span className="sp" />
        <span className="val">{fast ? 'Fast' : effort?.name}</span>
        <ChevronRight size={17} className="chev" />
      </button>
    </div>
  );

  return (
    <div className="mmenu">
      {plan && <div className="mm-hint">Plan mode always uses Colossus 2.1 to save usage. Your pick applies to Build and Ask.</div>}
      {list.map((m, i) => {
        const sel = settings.model === m.id;
        return (
          <button key={m.id} className={'mm-item' + (sel ? ' sel' : '')} onClick={() => choose(m)} title={m.description}>
            <span className="nm">{m.name}</span>
            {NOTE[m.id] && <span className="note"><Info size={12} /> {NOTE[m.id]}</span>}
            <span className="sp" />
            {sel ? <Check size={18} className="ck" /> : <span className="num">{i + 1}</span>}
          </button>
        );
      })}
      <div className="mm-sep" />
      <button className="mm-item" onClick={() => setView('effort')}>
        <span className="nm">Effort</span>
        <span className="sp" />
        <span className="val">{fast ? 'Fast' : effort?.name}</span>
        <ChevronRight size={17} className="chev" />
      </button>
      <div className="mm-sep" />
      <button className="mm-item" onClick={() => setView('more')}>
        <span className="nm">More models</span>
        <span className="sp" />
        {(settings.model === 'auto' || onMore) && <span className="val">{settings.model === 'auto' ? 'Auto' : moreList.find((m) => m.id === settings.model)?.name}</span>}
        <ChevronRight size={17} className="chev" />
      </button>
      <div className="mm-sep" />
      <div className="mm-label">Fast mode</div>
      <button className="mm-item" role="switch" aria-checked={fast} onClick={() => onSettings({ fastMode: !fast })}>
        <span className="nm">Enable fast mode</span>
        <span className="sp" />
        <span className={'mm-switch' + (fast ? ' on' : '')}><i /></span>
      </button>
    </div>
  );
}
