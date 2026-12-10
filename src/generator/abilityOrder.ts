// Ability level-up order from the aggregate ability-order-stats snapshot.
//
// The snapshot holds full level-up sequences with match and win counts. Exact sequences
// are fragmented, so the plan is built one step at a time: at step n, look at every
// recorded sequence that has put the same number of points into each ability as the plan
// so far (the same "state"), and take the next ability with the most win-weighted support.
// The archetype tilts close calls toward abilities that fit it.

import type { AbilityOrderRow, AbilityPlan, AbilityStep, ArchetypeId, Hero } from '../types';
import { ABILITY_AFFINITY_TILT, ABILITY_POINT_COSTS, ABILITY_STEPS } from './config';
import type { KitProfile } from './kit';

const MAX_POINTS = 4; // unlock + 3 upgrade tiers

export function abilityAffinity(kit: KitProfile, archetype: ArchetypeId): Map<number, number> {
  const maxSpirit = Math.max(1e-9, ...kit.abilities.map((a) => a.spiritScaling));
  const out = new Map<number, number>();
  for (const a of kit.abilities) {
    out.set(a.id, archetype === 'gun' ? (a.onHit ? 1 : 0) : a.spiritScaling / maxSpirit);
  }
  return out;
}

export function planAbilities(hero: Hero, rows: AbilityOrderRow[], kit: KitProfile, archetype: ArchetypeId): AbilityPlan {
  const ids = hero.abilities.map((a) => a.id);
  const nameOf = new Map(hero.abilities.map((a) => [a.id, a.name]));
  const affinity = abilityAffinity(kit, archetype);
  const usable = rows.filter((r) => r.matches > 0 && r.abilities.every((id) => nameOf.has(id)));
  const totalWins = usable.reduce((s, r) => s + r.wins, 0);
  const totalMatches = usable.reduce((s, r) => s + r.matches, 0);
  const baseWr = totalMatches > 0 ? totalWins / totalMatches : 0.5;
  // Win-weighted support of a row: matches scaled by its (shrunk) win rate relative to average.
  const weightOf = (r: AbilityOrderRow) => {
    const wr = (r.wins + 100 * baseWr) / (r.matches + 100);
    return r.matches * (wr / Math.max(1e-9, baseWr));
  };

  const counts = new Map<number, number>(ids.map((id) => [id, 0]));
  // Per row, running counts so far (advanced as the plan grows) and whether it still matches.
  const rowCounts = usable.map(() => new Map<number, number>(ids.map((id) => [id, 0])));
  const steps: AbilityStep[] = [];
  const totalSteps = Math.min(ABILITY_STEPS, ids.length * MAX_POINTS);

  for (let n = 0; n < totalSteps; n++) {
    const open = ids.filter((id) => (counts.get(id) ?? 0) < MAX_POINTS);
    if (!open.length) break;
    const support = new Map<number, number>(open.map((id) => [id, 0]));
    let matched = 0;
    usable.forEach((r, i) => {
      if (r.abilities.length <= n) return;
      const rc = rowCounts[i];
      if (!ids.every((id) => rc.get(id) === counts.get(id))) return;
      const next = r.abilities[n];
      if (!support.has(next)) return;
      const w = weightOf(r);
      support.set(next, (support.get(next) ?? 0) + w);
      matched += w;
    });
    if (matched === 0) {
      // Back-off 1: ignore the state, use what players level at this position.
      usable.forEach((r) => {
        const next = r.abilities[n];
        if (next !== undefined && support.has(next)) {
          const w = weightOf(r);
          support.set(next, (support.get(next) ?? 0) + w);
          matched += w;
        }
      });
    }
    let best = open[0];
    let bestScore = -1;
    for (const id of open) {
      // Back-off 2 (no data at all): finish the ability closest to maxed, in kit order.
      const s = matched > 0 ? (support.get(id) ?? 0) * (1 + ABILITY_AFFINITY_TILT * (affinity.get(id) ?? 0)) : (counts.get(id) ?? 0) + 0.001;
      if (s > bestScore) {
        bestScore = s;
        best = id;
      }
    }
    const tier = counts.get(best) ?? 0;
    counts.set(best, tier + 1);
    steps.push({
      step: n + 1,
      abilityId: best,
      name: nameOf.get(best) ?? String(best),
      kind: tier === 0 ? 'unlock' : 'upgrade',
      tier,
      apCost: ABILITY_POINT_COSTS[tier] ?? 0,
      support: matched > 0 ? (support.get(best) ?? 0) / matched : null,
    });
    // Advance every row past position n.
    usable.forEach((r, i) => {
      const id = r.abilities[n];
      if (id !== undefined) rowCounts[i].set(id, (rowCounts[i].get(id) ?? 0) + 1);
    });
  }

  return {
    steps,
    unlockOrder: steps.filter((s) => s.kind === 'unlock').map((s) => s.abilityId),
    maxOrder: steps.filter((s) => s.tier === MAX_POINTS - 1).map((s) => s.abilityId),
  };
}
