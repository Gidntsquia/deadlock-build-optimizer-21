// Tuning search: looks for generator numbers that raise agreement with Zergggy's core set.
// NOTE: using this makes the Zergggy check an in-sample fit, not a held-out test (see README).
// It mutates the config objects in memory and prints the best values; it writes no files.
//   npx tsx scripts/tune.ts [iterations] [seed]
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Hero, HeroAnalytics, Item } from '../src/types';
import { generateBuilds } from '../src/generator/index';
import { ARCHETYPES, WEIGHTS } from '../src/generator/config';
import { computeCoreSet, validateBuild, ZERGGGY_PURCHASES_FILE } from '../src/validation/zergggy';

const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
const read = <T>(rel: string): T => JSON.parse(readFileSync(path.join(DATA, rel), 'utf8')) as T;
const items = read<Item[]>('items.json');
const heroes = read<Hero[]>('heroes.json');
const hero = heroes.find((h) => h.id === 1)!;
const analytics = read<HeroAnalytics>('analytics/hero-1.json');
const core = computeCoreSet(read(ZERGGGY_PURCHASES_FILE), items);

type P = { w: number[]; vit: number; off: number; tank: number; util: number; offCat: number };
const keys = Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[];
const current = (): P => ({ w: keys.map((k) => WEIGHTS[k]), vit: ARCHETYPES.gun.slotFit.vitality, off: ARCHETYPES.gun.slotFit.spirit, tank: ARCHETYPES.gun.categoryWeights.tank, util: ARCHETYPES.gun.categoryWeights.utility, offCat: ARCHETYPES.gun.categoryWeights.spirit });
const round = (x: number) => Math.round(x * 100) / 100;
function apply(p: P) {
  const sum = p.w.reduce((s, x) => s + x, 0);
  keys.forEach((k, i) => (WEIGHTS[k] = p.w[i] / sum));
  for (const a of [ARCHETYPES.gun, ARCHETYPES.spirit]) {
    const other = a.id === 'gun' ? 'spirit' : 'weapon';
    a.slotFit.vitality = p.vit;
    a.slotFit[other] = p.off;
    a.categoryWeights.tank = p.tank;
    a.categoryWeights.utility = p.util;
    a.categoryWeights[a.id === 'gun' ? 'spirit' : 'gun'] = p.offCat;
  }
}
function score(p: P) {
  apply(p);
  const v = generateBuilds({ hero, roster: heroes, items, analytics }).map((b) => validateBuild(b, core).agreement);
  return { mean: v.reduce((s, x) => s + x, 0) / v.length, each: v };
}
let seed = Number(process.argv[3] ?? 1);
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

let best = current();
let bestS = score(best);
console.log('start', bestS.each.map((x) => (x * 100).toFixed(1)).join(' / '));
const iters = Number(process.argv[2] ?? 3000);
for (let i = 0; i < iters; i++) {
  const c: P = { ...best, w: [...best.w] };
  const n = 1 + Math.floor(rnd() * 3);
  for (let j = 0; j < n; j++) {
    const k = Math.floor(rnd() * (keys.length + 5));
    const d = (rnd() - 0.5) * 0.12;
    if (k < keys.length) c.w[k] = clamp(round(c.w[k] + d), 0.05, 0.4);
    else if (k === keys.length) c.vit = clamp(round(c.vit + d * 3), 0.3, 1);
    else if (k === keys.length + 1) c.off = clamp(round(c.off + d * 3), 0.1, 1);
    else if (k === keys.length + 2) c.tank = clamp(round(c.tank + d * 3), 0.3, 1.2);
    else if (k === keys.length + 3) c.util = clamp(round(c.util + d * 3), 0.2, 1.2);
    else c.offCat = clamp(round(c.offCat + d * 3), 0.1, 1);
  }
  const s = score(c);
  if (s.mean > bestS.mean + 1e-9) {
    best = c;
    bestS = s;
    console.log(i, (s.mean * 100).toFixed(1), s.each.map((x) => (x * 100).toFixed(1)).join(' / '));
  }
}
const sum = best.w.reduce((s, x) => s + x, 0);
console.log(JSON.stringify({ weights: Object.fromEntries(keys.map((k, i) => [k, Math.round((best.w[i] / sum) * 1000) / 1000])), vitalitySlotFit: best.vit, offSlotFit: best.off, tank: best.tank, utility: best.util, offCategory: best.offCat }, null, 1));
