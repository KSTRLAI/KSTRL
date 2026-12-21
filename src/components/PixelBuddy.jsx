// Little pixel characters for the personal agent team: a body shape, a colour, a face on a dark screen, and an idle
// animation. Every agent gets its own look (picked in its settings, or made up from its id).
import React from 'react';

// 16×16 bodies. b = body, d = darker (feet, shading), h = highlight. The face screen is drawn on top (rows 5–9).
const SHAPES = {
  robot: [
    '.......h........', '.......d........', '...bbbbbbbbbb...', '..bbbbbbbbbbbb..', '..bhbbbbbbbbbb..', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..',
    '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '...bbbbbbbbbb...', '....bb....bb....', '....dd....dd....', '................', '................'],
  bean: [
    '.....bbbbbb.....', '....bhbbbbbb....', '...bhbbbbbbbb...', '...bbbbbbbbbb...', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..',
    '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '...bbbbbbbbbb...', '...bbbbbbbbbb...', '....bbbbbbbb....', '.....bb..bb.....', '.....dd..dd.....', '................'],
  cat: [
    '................', '..b..........b..', '..bb........bb..', '..bbbbbbbbbbbb..', '..bhbbbbbbbbbb..', '.bbbbbbbbbbbbbb.', '.bbbbbbbbbbbbbb.', '.bbbbbbbbbbbbbb.',
    '.bbbbbbbbbbbbbb.', '.bbbbbbbbbbbbbb.', '.bbbbbbbbbbbbbb.', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '...bb......bb...', '...dd......dd...', '................'],
  ghost: [
    '................', '.....bbbbbb.....', '....bhbbbbbb....', '...bhbbbbbbbb...', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..',
    '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '..bb.bbbb.bbbb..', '..b...bb...bb...', '................'],
  mushroom: [
    '................', '....bbbbbbbb....', '..bbhhbbbbhhbb..', '.bbbhhbbbbhhbbb.', 'bbbbbbbbbbbbbbbb', 'bbbbbbbbbbbbbbbb', '..dbbbbbbbbbbd..', '..bbbbbbbbbbbb..',
    '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '..bbbbbbbbbbbb..', '...bbbbbbbbbb...', '....bb....bb....', '....dd....dd....', '................', '................'],
  blob: [
    '................', '................', '.....bbbbbb.....', '...bbbbbbbbbb...', '..bhbbbbbbbbbb..', '.bbbbbbbbbbbbbb.', '.bbbbbbbbbbbbbb.', '.bbbbbbbbbbbbbb.',
    '.bbbbbbbbbbbbbb.', '.bbbbbbbbbbbbbb.', '.bbbbbbbbbbbbbb.', '..bbbbbbbbbbbb..', '...dbbbbbbbbd...', '...bb......bb...', '...dd......dd...', '................'],
};

// Faces: lit pixels on the screen (x, y), and whether the eyes blink.
const FACES = {
  dots: { px: [[5, 6], [5, 7], [10, 6], [10, 7]], blink: true },
  happy: { px: [[4, 7], [5, 6], [6, 7], [9, 7], [10, 6], [11, 7]], blink: false },
  sleepy: { px: [[4, 7], [5, 7], [6, 7], [9, 7], [10, 7], [11, 7]], blink: false },
  wink: { px: [[5, 6], [5, 7], [9, 7], [10, 7], [11, 7]], blink: false },
  prompt: { px: [[4, 6], [5, 7], [4, 8], [8, 8], [9, 8], [10, 8], [11, 8]], blink: false },
  wow: { px: [[4, 6], [5, 6], [4, 7], [5, 7], [10, 6], [11, 6], [10, 7], [11, 7], [7, 8], [8, 8]], blink: true },
  smile: { px: [[5, 6], [10, 6], [5, 8], [10, 8], [6, 9], [7, 9], [8, 9], [9, 9]], blink: true },
};
const COLORS = ['#ffb38a', '#ff8fab', '#ffd166', '#2dd4a7', '#f4a261', '#b392f0', '#e7e7e7', '#ef476f', '#90be6d', '#5f5f66'];
const ANIMS = ['bob', 'bounce', 'wiggle', 'hop', 'breathe'];
export const BUDDY = { SHAPES: Object.keys(SHAPES), FACES: Object.keys(FACES), COLORS, ANIMS };

const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
export function lookFromSeed(seed) {
  const h = hash(seed || 'agent');
  return { shape: BUDDY.SHAPES[h % 6], color: COLORS[(h >>> 3) % COLORS.length], face: BUDDY.FACES[(h >>> 7) % 7], anim: ANIMS[(h >>> 11) % ANIMS.length] };
}

const shade = (hex, f) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f))));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
};

// The face screen: x 3–12, y 5–9 with the corners left off.
const SCREEN = []; for (let y = 5; y <= 9; y++) for (let x = 3; x <= 12; x++) if (!((y === 5 || y === 9) && (x === 3 || x === 12))) SCREEN.push([x, y]);

export default function PixelBuddy({ look, seed, size = 48, animate = true, className = '' }) {
  const L = { ...lookFromSeed(seed), ...(look || {}) };
  const rows = SHAPES[L.shape] || SHAPES.robot;
  const face = FACES[L.face] || FACES.dots;
  const col = { b: L.color, d: shade(L.color, -0.35), h: shade(L.color, 0.45) };
  const glow = shade(L.color, 0.75);
  const body = [];
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (col[ch]) body.push(<rect key={`${x}-${y}`} x={x} y={y} width="1.02" height="1.02" fill={col[ch]} />); }));
  return (
    <svg className={`pbuddy ${animate ? 'pb-' + L.anim : ''} ${className}`} width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
      <g className="pb-body">
        {body}
        {SCREEN.map(([x, y]) => <rect key={`s${x}-${y}`} x={x} y={y} width="1.02" height="1.02" fill="#15161c" />)}
        <g className={face.blink && animate ? 'pb-eyes' : ''}>
          {face.px.map(([x, y]) => <rect key={`f${x}-${y}`} x={x} y={y} width="1" height="1" fill={glow} />)}
        </g>
      </g>
    </svg>
  );
}
