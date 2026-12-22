// Pilot's cursor: a glassy arrow with an iridescent edge. It's Pilot's logo, and the cursor Kestrel moves on screen.
import React, { useId } from 'react';

export default function PilotCursor({ size = 32, className = '', style }) {
  const id = 'pc' + useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg className={'pilot-cursor ' + className} style={style} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={id + 'f'} x1="0.15" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.55" stopColor="#f3f1f7" />
          <stop offset="1" stopColor="#d9d4e4" />
        </linearGradient>
        <linearGradient id={id + 'r'} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c7b8ff" />
          <stop offset="0.45" stopColor="#ff9ad5" />
          <stop offset="0.75" stopColor="#ffd9a8" />
          <stop offset="1" stopColor="#a99bff" />
        </linearGradient>
        <filter id={id + 's'} x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="2.5" stdDeviation="2.2" floodColor="#000" floodOpacity=".38" /></filter>
      </defs>
      <g filter={`url(#${id}s)`}>
        <path d="M13 7 L55 33 Q58 35 54.6 36.2 L36 39.5 Q34 40 33.2 41.8 L24.4 58 Q22.6 61 21.7 57.6 L11 10.6 Q10.4 6.4 13 7 Z" fill={`url(#${id}f)`} stroke={`url(#${id}r)`} strokeWidth="3.2" strokeLinejoin="round" />
        <path d="M16.5 13.5 L23.8 45.5" stroke="#fff" strokeOpacity=".9" strokeWidth="2" strokeLinecap="round" />
        <path d="M17.5 12.4 L44 29" stroke="#fff" strokeOpacity=".55" strokeWidth="1.4" strokeLinecap="round" />
      </g>
    </svg>
  );
}
