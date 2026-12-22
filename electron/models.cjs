// Kestrel model catalog. Each Colossus model is served by a configurable backend model ID
// (Settings → Models). Defaults map the line-up onto the Claude family via the Anthropic API.
const MODELS = [
  {
    id: 'colossus-4.1',
    name: 'Colossus 4.1',
    tag: 'Flagship',
    description: 'The flagship. Maximum capability for the hardest work.',
    backend: 'claude-fable-5-2',
    fallback: true,
    weight: 8,
  },
  {
    id: 'colossus-4',
    name: 'Colossus 4',
    tag: 'Advanced',
    description: 'The previous flagship: strong on hard, multi-step work.',
    backend: 'claude-fable-5-2',
    fallback: true,
    weight: 6,
  },
  {
    id: 'colossus-3',
    name: 'Colossus 3',
    tag: 'Reasoning',
    description: 'Deep reasoning for hard, long tasks.',
    backend: 'claude-fable-5-2',
    fallback: true,
    weight: 4,
  },
  {
    id: 'colossus-2.2',
    name: 'Colossus 2.2',
    tag: 'Fast',
    description: 'Quick and light on usage, for everyday coding.',
    backend: 'claude-sonnet-5-5',
    fallback: true,
    more: true, // under "More models" in the picker, not the main list
    weight: 1.6,
  },
];

// Effort levels from kstrlsi — Flash / Normal / High (+ Max for Kestrel MAX-style deep runs).
const EFFORTS = [
  { id: 'normal', name: 'Normal', api: 'medium', description: 'Balanced speed and depth' },
  { id: 'high', name: 'High', api: 'high', description: 'Takes its time on multi-step work' },
  { id: 'max', name: 'Max', api: 'max', description: 'Full effort for the hardest problems' },
];

// Daily usage. A request costs credits = (input tokens + 3 × output tokens) / 1000
// × the model's weight (above) × the mode's weight (below). Build costs the most.
const MODES = [
  { id: 'build', name: 'Build', weight: 1 },
  { id: 'plan', name: 'Plan', weight: 0.5, model: 'colossus-2.2' }, // planning always runs Colossus 2.2 to save usage
  { id: 'ask', name: 'Ask', weight: 0.35 },
];
const PLANS = {
  free: { id: 'free', name: 'Free', daily: 2500 },
  max: { id: 'max', name: 'Kestrel MAX', daily: 50000 }, // 20× Free
};

// Usage weights for things that aren't chat modes.
const EXTRA_WEIGHTS = { complete: 0.15, commit: 0.35 };

module.exports = { MODELS, EFFORTS, MODES, PLANS, EXTRA_WEIGHTS };
