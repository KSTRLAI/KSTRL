import React from 'react';

// Agent avatars: a soft blob in one of 13 shapes and 11 colours, with the Kestrel cog's two square eyes.
// Every shape is drawn here from a simple formula (polar curves, rounded polygons, a heart curve).

export const AGENT_COLORS = ['#f2f2f2', '#a0693a', '#ef3b3b', '#f26a1b', '#f5a10f', '#1fbf6b', '#12b3a3', '#2f86f6', '#8b5cf6', '#f0399a', '#8a8a8a'];

const TAU = Math.PI * 2;
const polar = (r, rot = 0, n = 180) => {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * TAU;
    const rr = r(t);
    pts.push([50 + rr * Math.cos(t + rot), 50 + rr * Math.sin(t + rot)]);
  }
  return pts;
};
// Regular polygon with soft, rounded corners (a curve through each corner instead of a point).
const roundPoly = (n, R, k, rot) => {
  const v = [];
  for (let i = 0; i < n; i++) { const t = rot + (i / n) * TAU; v.push([50 + R * Math.cos(t), 50 + R * Math.sin(t)]); }
  const lerp = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  let d = '';
  for (let i = 0; i < n; i++) {
    const cur = v[i], prev = v[(i + n - 1) % n], next = v[(i + 1) % n];
    const a = lerp(cur, prev, k), b = lerp(cur, next, k);
    d += `${i ? 'L' : 'M'}${a[0].toFixed(2)} ${a[1].toFixed(2)}Q${cur[0].toFixed(2)} ${cur[1].toFixed(2)} ${b[0].toFixed(2)} ${b[1].toFixed(2)}`;
  }
  return d + 'Z';
};
const toPath = (pts) => typeof pts === 'string' ? pts : 'M' + pts.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L') + 'Z';

const SHAPES = {
  round: () => polar(() => 40),
  cloud: () => polar((t) => 36 + 5 * Math.cos(3 * t + 0.6) + 2.5 * Math.cos(5 * t)),
  tile: () => polar((t) => 36 / Math.pow(Math.pow(Math.abs(Math.cos(t)), 5) + Math.pow(Math.abs(Math.sin(t)), 5), 1 / 5), -0.3),
  sparkle: () => polar((t) => 29 + 17 * Math.pow(0.5 + 0.5 * Math.cos(4 * t), 1.5), Math.PI / 4),
  clover: () => polar((t) => 27 + 14 * Math.pow(0.5 + 0.5 * Math.cos(4 * t), 0.75), Math.PI / 4),
  heart: () => {
    const pts = [];
    for (let i = 0; i < 180; i++) {
      const t = (i / 180) * TAU;
      const x = 16 * Math.pow(Math.sin(t), 3);
      const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      pts.push([50 + x * 2.55, 47 - y * 2.55]);
    }
    return pts;
  },
  flower: () => polar((t) => 34 + 6 * Math.cos(6 * t)),
  drop: () => polar((t) => 34 + 8 * Math.cos(t + Math.PI * 0.75) - 1.5 * Math.cos(2 * t)),
  pebble: () => polar((t) => 40 * 30 / Math.sqrt(Math.pow(30 * Math.cos(t), 2) + Math.pow(40 * Math.sin(t), 2)) * 1.0, -0.35),
  pyramid: () => roundPoly(3, 47, 0.3, -0.25),
  gem: () => roundPoly(5, 44, 0.24, -Math.PI / 2),
  burst: () => polar((t) => 33 + 9 * Math.pow(0.5 + 0.5 * Math.cos(8 * t), 1.3), 0.2),
  hexa: () => roundPoly(6, 43, 0.24, 0.25),
};
export const AGENT_SHAPES = Object.keys(SHAPES);
const PATHS = Object.fromEntries(AGENT_SHAPES.map((k) => [k, toPath(SHAPES[k]())]));

// A stable look for agents made before avatars existed.
export function defaultLook(seed = '') {
  let h = 0;
  for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { shape: AGENT_SHAPES[h % AGENT_SHAPES.length], color: AGENT_COLORS[2 + (h >> 4) % (AGENT_COLORS.length - 3)] };
}

export default function AgentAvatar({ shape = 'round', color = '#2f86f6', size = 40, className = '' }) {
  const d = PATHS[shape] || PATHS.round;
  const light = /^#f[0-9a-f]f/i.test(color) || color === '#f2f2f2';
  return (
    <svg className={'agent-av ' + className} viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <path d={d} fill={color} stroke={light ? 'rgba(0,0,0,.12)' : 'none'} strokeWidth="1.5" />
      <rect x="41" y="38" width="9" height="19" rx="4.5" fill="rgba(10,10,14,.82)" />
      <rect x="56" y="38" width="9" height="19" rx="4.5" fill="rgba(10,10,14,.82)" />
    </svg>
  );
}
