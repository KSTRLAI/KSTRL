// The Command key mark. spin: the thinking animation, a quarter turn at a time (the mark looks the same every 90°,
// so it reads as one continuous spin).
import React from 'react';

const D = 'M38 30V70M62 30V70M30 38H70M30 62H70M38 30A8 8 0 1 0 30 38M62 30A8 8 0 1 1 70 38M38 70A8 8 0 1 1 30 62M62 70A8 8 0 1 0 70 62';

export default function CommandMark({ size = 24, spin = false, tile = false, className = '' }) {
  return (
    <svg className={'cmark' + (spin ? ' spin' : '') + (tile ? ' tile' : '') + (className ? ' ' + className : '')} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      {tile && <rect x="2" y="2" width="96" height="96" rx="22" fill="#000" />}
      <g className="cmark-g"><path d={D} fill="none" stroke="currentColor" strokeWidth={tile ? 7.2 : 8.5} strokeLinecap="round" strokeLinejoin="round" transform={`translate(50 50) scale(${tile ? 0.82 : 1.12}) translate(-50 -50)`} /></g>
    </svg>
  );
}
