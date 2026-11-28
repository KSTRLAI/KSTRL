import React, { useId, useMemo } from 'react';
import { Plug } from 'lucide-react';
import LOGOS from './pluginLogos.json';

// The company's own full-colour logo for a plugin, on a small rounded tile (see scripts/make-plugin-logos.mjs).
export default function PluginIcon({ icon, size = 28 }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const logo = LOGOS[icon];
  // Gradient ids must be unique on the page, or a hidden copy of a logo breaks every other copy.
  const body = useMemo(() => logo && logo.body
    .replace(/id="([^"]+)"/g, (_, id) => `id="${id}-${uid}"`)
    .replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${id}-${uid})`)
    .replace(/href="#([^"]+)"/g, (_, id) => `href="#${id}-${uid}"`), [logo, uid]);
  const r = Math.round(size * 0.28);
  if (!logo) {
    return <span className="plug-ic" style={{ width: size, height: size, borderRadius: r, background: '#2a2a2a' }}><Plug size={size * 0.55} /></span>;
  }
  const pad = logo.pad ?? 0.2;
  const inner = Math.round(size * (1 - pad * 2));
  return (
    <span className="plug-ic" style={{ width: size, height: size, borderRadius: r, background: logo.bg || '#fff' }}>
      <svg viewBox={logo.vb} width={inner} height={inner} preserveAspectRatio="xMidYMid meet" aria-hidden="true" dangerouslySetInnerHTML={{ __html: body }} />
    </span>
  );
}
