import React from 'react';
import { siGmail, siGithub, siNotion, siLinear, siFigma, siVercel, siSupabase, siStripe, siSentry, siHuggingface, siZapier } from 'simple-icons';
import { Plug } from 'lucide-react';

const SI = { gmail: siGmail, github: siGithub, notion: siNotion, linear: siLinear, figma: siFigma, vercel: siVercel, supabase: siSupabase, stripe: siStripe, sentry: siSentry, huggingface: siHuggingface, zapier: siZapier };
// Brands that would be invisible in their own colour on a dark tile get a white mark.
const LIGHT = new Set(['github', 'notion', 'vercel', 'sentry']);
const LETTER = { canva: ['C', 'linear-gradient(135deg,#00c4cc,#7d2ae8)'], context7: ['C7', '#2b2b2b'], playwright: ['P', '#2c8a3e'] };

// App logo for a plugin, on a small rounded tile.
export default function PluginIcon({ icon, size = 28 }) {
  const si = SI[icon];
  const r = Math.round(size * 0.28);
  if (si) {
    return (
      <span className="plug-ic" style={{ width: size, height: size, borderRadius: r, background: LIGHT.has(icon) ? '#2a2a2a' : '#f2f2f2' }}>
        <svg viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58} fill={LIGHT.has(icon) ? '#fff' : `#${si.hex}`} aria-hidden="true"><path d={si.path} /></svg>
      </span>
    );
  }
  const [t, bg] = LETTER[icon] || [null, '#2a2a2a'];
  return (
    <span className="plug-ic" style={{ width: size, height: size, borderRadius: r, background: bg, fontSize: size * (t && t.length > 1 ? 0.36 : 0.5) }}>
      {t || <Plug size={size * 0.55} />}
    </span>
  );
}
