// An agent's face: one of the little pixel characters (PixelBuddy). Agents made before them had other shape names;
// those get a pixel look worked out from the agent itself, so every agent keeps the same face from then on.
import React from 'react';
import PixelBuddy, { BUDDY, lookFromSeed } from './PixelBuddy.jsx';

export const AGENT_SHAPES = BUDDY.SHAPES;
export const AGENT_COLORS = BUDDY.COLORS;
export const AGENT_FACES = BUDDY.FACES;
export const AGENT_ANIMS = BUDDY.ANIMS;
export function defaultLook(seed = '') { return lookFromSeed(seed); }

// The look to draw for an agent (or for explicit shape/color/face/anim props).
export function lookOf(a = {}) {
  const auto = lookFromSeed(a.id ? a.id + (a.name || '') : `${a.shape}${a.color}`);
  return {
    shape: AGENT_SHAPES.includes(a.shape) ? a.shape : auto.shape,
    color: a.color || auto.color,
    face: AGENT_FACES.includes(a.face) ? a.face : auto.face,
    anim: AGENT_ANIMS.includes(a.anim) ? a.anim : auto.anim,
  };
}

export default function AgentAvatar({ agent, shape, color, face, anim, size = 40, animate = true, className = '' }) {
  const look = lookOf(agent || { shape, color, face, anim });
  return <PixelBuddy look={look} size={size} animate={animate} className={'agent-av ' + className} />;
}
