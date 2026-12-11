// Offline self-check of the snapshots and the generator. Run with: npm test
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Hero, HeroAnalytics, Item } from '../src/types';
import { generateBuilds } from '../src/generator/index';
import { CHECKS, computeCoreSet, validateBuild, ZERGGGY_PURCHASES_FILE } from '../src/validation/zergggy';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'public', 'data');
const read = <T>(rel: string): T => JSON.parse(readFileSync(path.join(DATA, rel), 'utf8')) as T;

let failed = 0;
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
}

const items = read<Item[]>('items.json');
const heroes = read<Hero[]>('heroes.json');
const byId = new Map(items.map((i) => [i.id, i]));

// --- snapshots ---
const shopable = items.filter((i) => i.shopable);
check('catalog has >= 200 shopable items', shopable.length >= 200, `${shopable.length} shopable of ${items.length}; the live game catalog is smaller than the spec assumed`);
const missingAnalytics = heroes.filter((h) => !existsSync(path.join(DATA, 'analytics', `hero-${h.id}.json`)));
check('per-hero analytics for every active hero', heroes.length > 0 && missingAnalytics.length === 0, `${heroes.length} heroes`);
const emptyAnalytics = heroes.filter((h) => {
  const a = read<HeroAnalytics>(`analytics/hero-${h.id}.json`);
  return !a.itemStats?.length || !a.abilityOrders?.length;
});
check('every analytics file has item stats and ability orders', emptyAnalytics.length === 0, emptyAnalytics.map((h) => h.name).join(', '));
const zerg = read<{ matches: { match_id: number; match_mode: number; items: unknown[] }[] }>(ZERGGGY_PURCHASES_FILE);
const withPurchases = zerg.matches.filter((m) => m.items?.length > 0 && (m.match_mode === 1 || m.match_mode === 4));
check('>= 20 Zergggy Infernus matches with purchase data', withPurchases.length >= 20, `${withPurchases.length}`);

// --- generator ---
const run = (h: Hero) => generateBuilds({ hero: h, roster: heroes, items, analytics: read<HeroAnalytics>(`analytics/hero-${h.id}.json`) });
const problems: string[] = [];
for (const h of heroes) {
  const builds = run(h);
  const abilityNames = new Set(Object.values(h.abilities ?? {}).map((a) => a.name));
  if (builds.length < 2) problems.push(`${h.name}: ${builds.length} builds`);
  for (const b of builds) {
    const tag = `${h.name}/${b.name}`;
    if (b.items.length < 12) problems.push(`${tag}: ${b.items.length} items`);
    if (new Set(b.items.map((i) => i.itemId)).size !== b.items.length) problems.push(`${tag}: duplicate item`);
    for (const p of ['early', 'mid', 'late'] as const) if (!b.items.some((i) => i.phase === p)) problems.push(`${tag}: no ${p} items`);
    let total = 0;
    for (const it of b.items) {
      total += it.paid;
      if (it.runningTotal !== total) problems.push(`${tag}: running total wrong at ${it.name}`);
      if (!byId.get(it.itemId)?.shopable) problems.push(`${tag}: ${it.name} is not shopable`);
    }
    const names = new Set(b.abilityPlan.steps.map((s) => s.name));
    if (names.size !== 4) problems.push(`${tag}: ${names.size} abilities in order`);
    for (const n of names) if (!abilityNames.has(n)) problems.push(`${tag}: unknown ability ${n}`);
    if (b.abilityPlan.steps.filter((s) => s.kind === 'unlock').length !== 4) problems.push(`${tag}: unlock count`);
    if (b.abilityPlan.steps.length !== 16) problems.push(`${tag}: ${b.abilityPlan.steps.length} ability steps`);
  }
  if (JSON.stringify(run(h)) !== JSON.stringify(builds)) problems.push(`${h.name}: rerun differs`);
}
check('every hero: >=2 builds, >=12 items, 3 phases, correct totals, 16 ability steps with 4 real abilities, identical on rerun', problems.length === 0, problems.slice(0, 8).join('; '));

const infernus = heroes.find((h) => h.id === 1)!;
const want = ['Afterburn', 'Flame Dash', 'Napalm', 'Concussive Combustion'];
const got = new Set(run(infernus)[0].abilityPlan.steps.map((s) => s.name));
check('Infernus ability order uses its 4 real abilities', want.every((n) => got.has(n)), [...got].join(', '));

// --- separation: only the validation module may know about Zergggy's snapshot ---
const offenders: string[] = [];
const genDir = path.join(ROOT, 'src', 'generator');
for (const f of readdirSync(genDir)) {
  const text = readFileSync(path.join(genDir, f), 'utf8');
  if (/zergggy|35187362|validation\//i.test(text)) offenders.push(f);
  for (const m of text.matchAll(/from\s+'([^']+)'/g)) {
    if (!/^\.\/(config|kit|abilityOrder|index)$|^\.\.\/types$/.test(m[1])) offenders.push(`${f} imports ${m[1]}`);
  }
}
check('generator modules have no reference to Zergggy data and import only generator files + types', offenders.length === 0, offenders.join(', '));

// --- validation runs and is a separate step ---
const core = computeCoreSet(read(ZERGGGY_PURCHASES_FILE), items);
const vals = run(infernus).map((b) => validateBuild(b, core));
check('validation yields an agreement % per Infernus build', vals.length >= 2 && vals.every((v) => v.agreement >= 0 && v.agreement <= 1), vals.map((v) => `${(v.agreement * 100).toFixed(1)}%`).join(', '));
check('core set uses the >=30% rule', core.core.every((c) => c.frequency >= 0.3) && core.experiments.every((c) => c.frequency < 0.3), `${core.core.length} core, ${core.experiments.length} experiments`);
for (const c of CHECKS) {
  const h = heroes.find((x) => x.id === c.heroId)!;
  const data = read<{ account_id: number; hero_id: number; matches: unknown[] }>(c.file);
  const cs = computeCoreSet(read(c.file), items);
  const vs = run(h).map((b) => validateBuild(b, cs));
  check(`player check ${c.player} on ${c.heroName}: >= 20 matches of the right hero, an agreement % per build`, data.hero_id === c.heroId && data.matches.length >= 20 && vs.length >= 2 && vs.every((v) => v.agreement > 0 && v.agreement <= 1), `${data.matches.length} matches; ${vs.map((v) => `${(v.agreement * 100).toFixed(1)}%`).join(', ')}`);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
