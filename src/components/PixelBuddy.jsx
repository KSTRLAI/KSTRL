// The agent team's little pixel characters. You pick the character and its colour; each one comes with its own
// animations (an idle move, blinking, glancing around, and moving parts like a tail or an antenna light).
// Drawn on a 24×24 grid: shapes are laid down, then a dark outline, shading and highlights are worked out from the
// colour, so every colour looks finished.
import React from 'react';

const N = 24;

// ---- drawing helpers on a layer (Map "x,y" -> code) ----
const put = (L, x, y, c) => { if (x >= 0 && y >= 0 && x < N && y < N) L.set(`${x},${y}`, c); };
const rect = (L, x, y, w, h, c) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) put(L, i, j, c); };
const ell = (L, cx, cy, rx, ry, c) => { for (let j = Math.floor(cy - ry); j <= Math.ceil(cy + ry); j++) for (let i = Math.floor(cx - rx); i <= Math.ceil(cx + rx); i++) if (((i + 0.5 - cx) / rx) ** 2 + ((j + 0.5 - cy) / ry) ** 2 <= 1) put(L, i, j, c); };
const rrect = (L, x, y, w, h, r, c) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const dx = Math.max(x + r - i - 0.5, 0, i + 0.5 - (x + w - r)), dy = Math.max(y + r - j - 0.5, 0, j + 0.5 - (y + h - r)); if (dx * dx + dy * dy <= r * r) put(L, i, j, c); } };
const pts = (L, list, c) => { for (const [x, y] of list) put(L, x, y, c); };

// ---- the characters: base layer, and parts that move on their own ----
// Codes: b body (your colour, shaded automatically), a accent, s screen, g glow (lit eyes/lights), k dark (eyes, mouth),
// w white (eye shine, spots), p pink, c cream, l leaf green, m metal grey, o orange.
const CHARACTERS = {
  bolt: { name: 'Bolt', move: 'bob', draw(B, P) {
    rrect(B, 4, 5, 16, 11, 3, 'b'); rrect(B, 6, 7, 12, 7, 2, 's');
    rect(B, 11, 3, 2, 2, 'm'); ell(P.light, 12, 2, 1.6, 1.6, 'g');
    rect(B, 2, 9, 2, 4, 'm'); rect(B, 20, 9, 2, 4, 'm');
    rrect(B, 7, 16, 10, 5, 1, 'b'); rect(B, 10, 17, 4, 2, 'a'); put(B, 11, 17, 'g'); put(B, 12, 18, 'g');
    rect(B, 5, 17, 2, 3, 'b'); rect(B, 17, 17, 2, 3, 'b'); rect(B, 8, 21, 3, 2, 'm'); rect(B, 13, 21, 3, 2, 'm');
    rect(P.eyes, 9, 9, 1, 2, 'g'); rect(P.eyes, 14, 9, 1, 2, 'g'); pts(P.eyes, [[10, 12], [11, 12], [12, 12], [13, 12]], 'g');
  } },
  whiskers: { name: 'Whiskers', move: 'bounce', draw(B, P) {
    pts(B, [[5, 3], [5, 4], [6, 4], [5, 5], [6, 5], [7, 5], [5, 6], [6, 6], [7, 6], [8, 6]], 'b');
    pts(B, [[18, 3], [17, 4], [18, 4], [16, 5], [17, 5], [18, 5], [15, 6], [16, 6], [17, 6], [18, 6]], 'b');
    pts(B, [[6, 5], [6, 6]], 'p'); pts(B, [[17, 5], [17, 6]], 'p');
    ell(B, 12, 10.5, 8, 5.5, 'b'); ell(B, 12, 19, 6, 4, 'b'); ell(B, 12, 19.5, 3, 2.6, 'c');
    rect(B, 8, 22, 2, 1, 'b'); rect(B, 14, 22, 2, 1, 'b');
    put(B, 12, 12, 'p'); pts(B, [[11, 13], [13, 13]], 'k'); pts(B, [[3, 11], [4, 11], [3, 13], [4, 12], [20, 11], [19, 11], [20, 13], [19, 12]], 'm');
    pts(P.tail, [[18, 19], [19, 18], [20, 17], [21, 16], [21, 15], [21, 14], [20, 13]], 'b');
    rect(P.eyes, 8, 9, 2, 2, 'k'); rect(P.eyes, 14, 9, 2, 2, 'k'); put(P.eyes, 8, 9, 'w'); put(P.eyes, 14, 9, 'w');
  } },
  boo: { name: 'Boo', move: 'float', draw(B, P) {
    ell(B, 12, 10, 8, 7.5, 'b'); rect(B, 4, 10, 16, 9, 'b');
    for (let i = 4; i < 20; i++) if ((i - 4) % 4 < 2) put(B, i, 19, 'b'); for (let i = 4; i < 20; i++) if ((i - 4) % 4 === 0) put(B, i, 20, 'b');
    pts(B, [[7, 14], [8, 14], [16, 14], [17, 14]], 'p'); ell(B, 12, 15, 1.2, 1.2, 'k');
    ell(P.eyes, 9, 11, 1.6, 2.2, 'k'); ell(P.eyes, 15, 11, 1.6, 2.2, 'k'); put(P.eyes, 8, 10, 'w'); put(P.eyes, 14, 10, 'w');
  } },
  sprout: { name: 'Sprout', move: 'hop', draw(B, P) {
    ell(B, 12, 15, 7.5, 7, 'b'); rect(B, 8, 21, 2, 2, 'b'); rect(B, 14, 21, 2, 2, 'b');
    pts(B, [[6, 16], [7, 16], [17, 16], [18, 16]], 'p'); pts(B, [[11, 17], [12, 18], [13, 17]], 'k');
    rect(P.leaf, 12, 5, 1, 4, 'l'); ell(P.leaf, 9, 5, 3, 1.6, 'l'); ell(P.leaf, 15.5, 3.8, 3, 1.6, 'l');
    rect(P.eyes, 9, 13, 2, 2, 'k'); rect(P.eyes, 14, 13, 2, 2, 'k'); put(P.eyes, 9, 13, 'w'); put(P.eyes, 14, 13, 'w');
  } },
  beats: { name: 'Beats', move: 'groove', draw(B, P) {
    ell(B, 12, 13, 8, 8, 'b'); rrect(B, 7, 10, 10, 6, 2, 's');
    for (let i = 6; i <= 17; i++) put(B, i, i < 8 || i > 15 ? 5 : 4, 'm'); pts(B, [[5, 6], [5, 7], [18, 6], [18, 7]], 'm');
    rrect(B, 2, 9, 4, 7, 1, 'm'); rrect(B, 18, 9, 4, 7, 1, 'm'); rect(B, 3, 11, 2, 3, 'a'); rect(B, 19, 11, 2, 3, 'a');
    rect(B, 9, 21, 2, 2, 'b'); rect(B, 13, 21, 2, 2, 'b');
    rect(P.eyes, 9, 12, 2, 2, 'g'); rect(P.eyes, 13, 12, 2, 2, 'g');
  } },
  cap: { name: 'Cap', move: 'breathe', draw(B, P) {
    ell(B, 12, 9, 10, 6.5, 'b'); for (let i = 0; i < N; i++) for (let j = 12; j < N; j++) if (B.get(`${i},${j}`) === 'b') B.delete(`${i},${j}`);
    ell(B, 7.5, 6, 1.6, 1.4, 'w'); ell(B, 15, 4.6, 1.8, 1.4, 'w'); ell(B, 17.5, 9, 1.2, 1.1, 'w'); ell(B, 11, 9.5, 1, 1, 'w');
    rrect(B, 7, 11, 10, 10, 3, 'c'); pts(B, [[11, 17], [12, 17]], 'k'); pts(B, [[8, 16], [15, 16]], 'p');
    rect(B, 8, 21, 3, 2, 'b'); rect(B, 13, 21, 3, 2, 'b');
    rect(P.eyes, 9, 14, 1, 2, 'k'); rect(P.eyes, 14, 14, 1, 2, 'k');
  } },
  hoot: { name: 'Hoot', move: 'tilt', draw(B, P) {
    ell(B, 12, 13.5, 8, 8.5, 'b'); pts(B, [[5, 3], [5, 4], [6, 4], [5, 5], [6, 5], [7, 5], [18, 3], [17, 4], [18, 4], [16, 5], [17, 5], [18, 5]], 'b');
    ell(B, 9, 11, 3, 3, 'c'); ell(B, 15, 11, 3, 3, 'c'); pts(B, [[12, 13], [11, 14], [12, 14], [13, 14], [12, 15]], 'o');
    for (const [x, y] of [[10, 17], [11, 18], [12, 17], [13, 18], [14, 17], [9, 19], [11, 20], [13, 20], [15, 19]]) put(B, x, y, 'a');
    rect(B, 8, 22, 3, 1, 'o'); rect(B, 13, 22, 3, 1, 'o');
    ell(P.eyes, 9, 11, 1.4, 1.4, 'k'); ell(P.eyes, 15, 11, 1.4, 1.4, 'k'); put(P.eyes, 8, 10, 'w'); put(P.eyes, 14, 10, 'w');
  } },
  tank: { name: 'Tank', move: 'roll', draw(B, P) {
    rrect(B, 3, 18, 18, 5, 2, 'm'); for (const x of [6, 10, 14, 18]) ell(B, x, 20.5, 1.4, 1.4, 'k');
    rrect(B, 6, 11, 12, 7, 1, 'b'); rect(B, 8, 13, 8, 3, 'a'); pts(B, [[9, 14], [11, 14], [13, 14], [15, 14]], 'g');
    rrect(B, 8, 4, 8, 7, 2, 'b'); ell(B, 12, 7.5, 2.6, 2.6, 's'); rect(B, 16, 2, 1, 3, 'm'); put(P.light, 16, 1, 'g');
    rect(B, 3, 12, 3, 2, 'm'); rect(B, 18, 12, 3, 2, 'm');
    ell(P.eyes, 12, 7.5, 1.2, 1.2, 'g'); put(P.eyes, 11, 7, 'w');
  } },
};
const OLD = { robot: 'bolt', cat: 'whiskers', ghost: 'boo', bean: 'beats', mushroom: 'cap', blob: 'sprout' }; // looks from before

const COLORS = ['#ffb38a', '#ff8fab', '#ffd166', '#2dd4a7', '#f4a261', '#b392f0', '#e7e7e7', '#ef476f', '#90be6d', '#7a7a85'];
export const BUDDY = { CHARACTERS: Object.keys(CHARACTERS), NAMES: Object.fromEntries(Object.entries(CHARACTERS).map(([k, v]) => [k, v.name])), COLORS };

const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
export function lookFromSeed(seed) {
  const h = hash(seed || 'agent');
  return { character: BUDDY.CHARACTERS[h % BUDDY.CHARACTERS.length], color: COLORS[(h >>> 4) % COLORS.length] };
}
export const characterOf = (look = {}) => (CHARACTERS[look.character] ? look.character : OLD[look.shape] || null);

const shade = (hex, f) => {
  const n = parseInt(String(hex).slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f))));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
};

// Builds a character once per character+colour: layers of [x, y, colour] runs, ready to draw.
const cache = new Map();
function build(character, color) {
  const key = character + color;
  if (cache.has(key)) return cache.get(key);
  const B = new Map(); const P = { eyes: new Map(), light: new Map(), tail: new Map(), leaf: new Map() };
  CHARACTERS[character].draw(B, P);
  const all = new Map([...B, ...P.tail, ...P.leaf, ...P.light]);
  const pal = { b: color, a: shade(color, -0.3), s: '#15161c', g: shade(color, 0.8), k: '#17171c', w: '#ffffff', p: '#ff9ab8', c: '#f6e7cc', l: '#62c37a', m: '#3b3c45', o: '#f5a524' };
  const outline = shade(color, -0.78);
  const colorAt = (L, x, y) => {
    const c = L.get(`${x},${y}`);
    if (c !== 'b') return pal[c];
    const inB = (i, j) => all.get(`${i},${j}`) === 'b';
    if (!inB(x + 1, y + 1) || !inB(x, y + 1)) return shade(color, -0.22); // shading toward the bottom-right
    if (!inB(x - 1, y - 1) || !inB(x, y - 1)) return shade(color, 0.32);  // light from the top-left
    return color;
  };
  // Outline: every empty pixel next to the character, drawn in the layer it borders (so moving parts carry theirs).
  const layers = { base: B, tail: P.tail, leaf: P.leaf, light: P.light };
  const out = { base: [], tail: [], leaf: [], light: [], eyes: [] };
  for (const [name, L] of Object.entries(layers)) for (const k of L.keys()) {
    const [x, y] = k.split(',').map(Number);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nk = `${x + dx},${y + dy}`;
      if (!all.has(nk) && !out.base.concat(out.tail, out.leaf, out.light).some((r) => r[0] === x + dx && r[1] === y + dy)) out[name].push([x + dx, y + dy, outline]);
    }
  }
  for (const [name, L] of Object.entries({ ...layers, eyes: P.eyes })) for (const k of L.keys()) { const [x, y] = k.split(',').map(Number); out[name].push([x, y, colorAt(L, x, y)]); }
  cache.set(key, out);
  return out;
}
const Px = ({ cells }) => cells.map(([x, y, c], i) => <rect key={i} x={x} y={y} width="1.02" height="1.02" fill={c} />);

export default function PixelBuddy({ look, seed, size = 48, animate = true, className = '' }) {
  const auto = lookFromSeed(seed);
  const character = characterOf(look || {}) || auto.character;
  const color = (look && look.color) || auto.color;
  const L = build(character, color);
  const move = CHARACTERS[character].move;
  return (
    <svg className={`pbuddy ${animate ? 'pb-' + move : ''} ${className}`} width={size} height={size} viewBox="-1 -1 26 26" shapeRendering="crispEdges" aria-hidden="true">
      <g className="pb-body">
        <g className="pb-tail"><Px cells={L.tail} /></g>
        <Px cells={L.base} />
        <g className="pb-leaf"><Px cells={L.leaf} /></g>
        <g className="pb-light"><Px cells={L.light} /></g>
        <g className="pb-eyes"><Px cells={L.eyes} /></g>
      </g>
    </svg>
  );
}
