// What this browser remembers: coins in the bank, best runs, goals done, hats, and settings.

import type { Life } from './core/goals.ts';
import { HATS, type Outfit } from './render/runner.ts';

export type Quality = 'auto' | 'low' | 'medium' | 'high';
export interface Save {
  bank: number;
  best: number;
  far: number;
  done: string[];
  life: Life;
  hats: number[];
  outfit: Outfit;
  vol: number;
  sens: number;
  quality: Quality;
  invert: boolean;
}
const KEY = 'idol-hands';
export const HAT_COST = [0, 0, 60, 120, 200, 250, 350, 450, 550, 700, 850, 1000, 1500, 3000];

export function load(): Save {
  const s: Save = {
    bank: 0, best: 0, far: 0, done: [], life: { coins: 0, metres: 0, jumps: 0, slides: 0, smashes: 0, relics: 0, saves: 0, shoves: 0, runs: 0 }, hats: [0, 1],
    outfit: { skin: Math.floor(Math.random() * 4), shirt: Math.floor(Math.random() * 8), face: Math.floor(Math.random() * 5), hat: 1 }, vol: 0.5, sens: 1, quality: 'auto', invert: false,
  };
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Save> | null;
    if (!d) return s;
    const n = (v: unknown, or: number, lo = 0, hi = 1e12) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
    s.bank = Math.floor(n(d.bank, 0));
    s.best = n(d.best, 0);
    s.far = n(d.far, 0);
    s.vol = n(d.vol, 0.5, 0, 1);
    s.sens = n(d.sens, 1, 0.2, 3);
    if (d.quality && ['auto', 'low', 'medium', 'high'].includes(d.quality)) s.quality = d.quality;
    if (Array.isArray(d.done)) s.done = d.done.filter((x) => typeof x === 'string');
    if (Array.isArray(d.hats)) s.hats = [...new Set([0, 1, ...d.hats.filter((x) => Number.isInteger(x) && x >= 0 && x < HATS.length)])];
    for (const k of Object.keys(s.life) as (keyof Life)[]) s.life[k] = n(d.life?.[k], 0);
    for (const k of ['skin', 'shirt', 'face', 'hat'] as const) s.outfit[k] = Math.floor(n(d.outfit?.[k], s.outfit[k], 0, 20));
    if (!s.hats.includes(s.outfit.hat)) s.outfit.hat = 1;
  } catch {
    // A save we can't read is a fresh start.
  }
  return s;
}

export function store(s: Save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private windows can refuse; the game goes on.
  }
}
