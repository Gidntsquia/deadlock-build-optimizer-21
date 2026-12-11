// CLI: run the generator (and the player check, for the heroes that have one) on the snapshots.
//   npm run generate            -> Infernus
//   npm run generate -- 13      -> hero id 13
//   npm run generate -- all     -> every hero, one line each
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Hero, HeroAnalytics, Item } from '../src/types';
import { generateBuilds } from '../src/generator/index';
import { CHECKS, computeCoreSet, validateBuild } from '../src/validation/zergggy';

const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
const read = <T>(rel: string): T => JSON.parse(readFileSync(path.join(DATA, rel), 'utf8')) as T;

const items = read<Item[]>('items.json');
const heroes = read<Hero[]>('heroes.json');
const arg = process.argv[2] ?? '1';

function run(hero: Hero) {
  const analytics = read<HeroAnalytics>(`analytics/hero-${hero.id}.json`);
  return generateBuilds({ hero, roster: heroes, items, analytics });
}
const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);

if (arg === 'all') {
  for (const hero of heroes) {
    const builds = run(hero);
    console.log(
      `${hero.name.padEnd(16)} ${builds.map((b) => `${b.name}: ${b.items.length} items, ${b.totalSouls} souls, ${b.abilityPlan.steps.length} ability steps`).join(' | ')}  #${hash(builds)}`,
    );
  }
} else {
  const hero = heroes.find((h) => String(h.id) === arg || h.name.toLowerCase() === arg.toLowerCase());
  if (!hero) throw new Error(`unknown hero ${arg}`);
  const builds = run(hero);
  for (const b of builds) {
    console.log(`\n== ${hero.name} - ${b.name} (${b.subtitle}) ==`);
    for (const it of b.items) {
      console.log(
        `${String(it.order).padStart(2)} ${it.phase.padEnd(5)} T${it.tier} ${it.slot.padEnd(8)} ${it.name.padEnd(24)} paid ${String(it.paid).padStart(5)} total ${String(it.runningTotal).padStart(6)} score ${it.score.toFixed(3)}${it.isActive ? ' [active]' : ''}${it.sellLater ? ' [sell later]' : ''}`,
      );
    }
    console.log('abilities: ' + b.abilityPlan.steps.map((s) => `${s.step}.${s.name}${s.kind === 'unlock' ? '(unlock)' : `(T${s.tier})`}`).join(' '));
  }
  console.log('\nkit: ' + builds[0].kitNotes.join('\n     '));
  console.log(`\nbuild hash: ${hash(builds)}`);
  const playerCheck = CHECKS.find((c) => c.heroId === hero.id);
  if (playerCheck && process.argv[3] !== '--no-validation') {
    const core = computeCoreSet(read(playerCheck.file), items);
    console.log(`\n${playerCheck.player} core set (${core.sampleSize} matches, ${core.wins} wins): ${core.core.map((c) => `${c.name} ${(c.frequency * 100).toFixed(0)}%`).join(', ')}`);
    for (const b of builds) {
      const v = validateBuild(b, core);
      console.log(
        `${b.name}: agreement ${(v.agreement * 100).toFixed(1)}% (overlap ${(v.overlap * 100).toFixed(1)}%, order ${v.orderAgreement === null ? 'n/a' : (v.orderAgreement * 100).toFixed(1) + '%'}; ${v.shared.length} shared, ${v.missed.length} missed)`,
      );
    }
  }
}
