// An agent's face: one of the pixel characters, in the agent's colour. Animations come with the character.
// Agents made before these characters get one worked out from the agent itself, so their face stays the same.
import React from 'react';
import PixelBuddy, { BUDDY, lookFromSeed, characterOf } from './PixelBuddy.jsx';

export const AGENT_CHARACTERS = BUDDY.CHARACTERS;
export const CHARACTER_NAMES = BUDDY.NAMES;
export const AGENT_COLORS = BUDDY.COLORS;
export function defaultLook(seed = '') { return lookFromSeed(seed); }

export function lookOf(a = {}) {
  const auto = lookFromSeed(a.id ? a.id + (a.name || '') : `${a.shape}${a.color}`);
  return { character: characterOf(a) || auto.character, color: a.color || auto.color };
}

export default function AgentAvatar({ agent, character, color, size = 40, animate = true, className = '' }) {
  return <PixelBuddy look={lookOf(agent || { character, color })} size={size} animate={animate} className={'agent-av ' + className} />;
}
