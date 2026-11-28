import React from 'react';

const COLORS = ['#7a2e2e', '#6b4a1f', '#2f5d3a', '#24506b', '#4b3a75', '#6b2f5a', '#3f4a52'];

// The user's initial on a muted colour circle (picked from their email so it stays the same).
export default function Avatar({ size = 28, name = '' }) {
  const n = String(name || '').trim();
  const letter = (n.match(/[A-Za-z0-9]/) || ['?'])[0].toUpperCase();
  let h = 0;
  for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.44, background: n ? COLORS[h % COLORS.length] : '#3a3a3a' }} aria-hidden="true">{n ? letter : ''}</span>
  );
}
