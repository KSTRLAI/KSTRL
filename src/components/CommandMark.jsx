// The Command key mark. spin: the thinking animation, a quarter turn at a time (the mark looks the same every 90°,
// so it reads as one continuous spin).
import React, { useId } from 'react';

const D = 'M38 30V70M62 30V70M30 38H70M30 62H70M38 30A8 8 0 1 0 30 38M62 30A8 8 0 1 1 70 38M38 70A8 8 0 1 1 30 62M62 70A8 8 0 1 0 70 62';

// metal: the logo's brushed-chrome finish (gradient, dark rim, top sheen) instead of a flat colour.
export default function CommandMark({ size = 24, spin = false, tile = false, metal = false, className = '' }) {
  const id = useId().replace(/:/g, '');
  const sw = tile ? 7.2 : 8.5;
  const t = `translate(50 50) scale(${tile ? 0.82 : 1.12}) translate(-50 -50)`;
  const line = (stroke, w, extra = {}) => <path d={D} fill="none" stroke={stroke} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" {...extra} />;
  return (
    <svg className={'cmark' + (spin ? ' spin' : '') + (tile ? ' tile' : '') + (className ? ' ' + className : '')} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      {tile && <rect x="2" y="2" width="96" height="96" rx="22" fill="#000" />}
      {metal && (
        <defs>
          <linearGradient id={id + 'c'} gradientUnits="userSpaceOnUse" x1="24" y1="20" x2="76" y2="80">
            <stop offset="0" stopColor="#fff" /><stop offset=".28" stopColor="#e3e5e8" /><stop offset=".47" stopColor="#9a9ea6" />
            <stop offset=".53" stopColor="#7d828a" /><stop offset=".56" stopColor="#c9ccd1" /><stop offset=".78" stopColor="#f4f5f6" /><stop offset="1" stopColor="#8e939b" />
          </linearGradient>
          <linearGradient id={id + 's'} gradientUnits="userSpaceOnUse" x1="0" y1="22" x2="0" y2="78">
            <stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset=".45" stopColor="#fff" stopOpacity=".15" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        </defs>
      )}
      <g className="cmark-g"><g transform={t}>
        {metal ? <>
          {line('#2c2f34', sw + 1.3)}
          {line(`url(#${id}c)`, sw)}
          {line(`url(#${id}s)`, sw * 0.3, { transform: 'translate(-.45 -.6)', opacity: 0.8 })}
        </> : line('currentColor', sw)}
      </g></g>
    </svg>
  );
}
