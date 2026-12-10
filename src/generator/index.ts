// Build generator. Pure and deterministic: the same snapshot always gives the same builds.
//
// Inputs: the item catalog and hero data (assets API) and one hero's aggregate analytics
// (item-stats, ability-order-stats, item-permutation-stats). Nothing else - in particular no
// individual player's matches. See README "Scoring function" for the formula in words.

import type { ArchetypeId, Build, BuildItem, Hero, HeroAnalytics, Item, ItemStat, Phase, ScoreBreakdown, SlotType } from '../types';
import {
  ARCHETYPES,
  ARCHETYPE_ORDER,
  CONDITIONAL_FACTOR,
  ITEM_SLOTS,
  MAX_ACTIVES,
  MIN_PRIMARY_ITEMS,
  MIN_VITALITY_ITEMS,
  PAIR_FULL_LIFT,
  PHASES,
  PHASE_FALLOFF_S,
  PHASE_ORDER,
  SHRINK,
  STAT_PRICES,
  THRESHOLD_FULL_VALUE_PER_SOUL,
  THRESHOLD_SOULS_PER_POINT,
  WEIGHTS,
  WIN_RATE_FULL_LIFT,
  type Archetype,
} from './config';
import { buildKitProfile, type KitProfile } from './kit';
import { planAbilities } from './abilityOrder';

export interface GeneratorInput {
  hero: Hero;
  /** all active heroes, used only for roster medians in the kit profile */
  roster: Hero[];
  items: Item[];
  analytics: HeroAnalytics;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : 0;
};
const PROC_RE = /BuildUp|Proc/i;

interface Candidate {
  item: Item;
  winRate: number;
  usageShare: number;
  buyTime: number;
  sellRate: number;
  matches: number;
  /** soul value of the item's stats per archetype, before and after kit multipliers */
  baseValue: Record<ArchetypeId, number>;
  kitValue: Record<ArchetypeId, number>;
  bulletProc: boolean;
  hasPassive: boolean;
  winRateTerm: number;
  usageTerm: number;
}

/** Soul value of an item's stat lines for one archetype. */
function statValue(item: Item, arch: Archetype, kit: KitProfile, withKit: boolean): number {
  let total = 0;
  for (const p of Object.values(item.properties)) {
    const price = p.provided_property_type ? STAT_PRICES[p.provided_property_type] : undefined;
    if (!price) continue;
    let value = num(p.value);
    if (value === 0) continue;
    if (price.abs) value = Math.abs(value);
    let weight = arch.categoryWeights[price.category];
    // Weapon hits that feed a spirit-scaling ability make fire rate / ammo spirit stats too.
    if (arch.id === 'spirit' && (price.kit === 'fireRate' || price.kit === 'ammo')) {
      weight = Math.max(weight, 0.35 + 0.45 * kit.onHitSpirit);
    }
    const conditional = (p.usage_flags ?? []).some((f) => f.startsWith('Conditionally')) ? CONDITIONAL_FACTOR : 1;
    const kitMult = withKit && price.kit ? kit.mult[price.kit] : 1;
    total += value * price.souls * weight * conditional * kitMult;
  }
  return total;
}

function percentile(values: number[], q: number): number {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return 1;
  return v[Math.min(v.length - 1, Math.floor(q * v.length))];
}

function prepareCandidates(input: GeneratorInput, kit: KitProfile): Candidate[] {
  const all = new Map<number, ItemStat>(input.analytics.itemStats.map((s) => [s.item_id, s]));
  const high = new Map<number, ItemStat>(input.analytics.itemStatsHighRank.map((s) => [s.item_id, s]));
  const maxAll = Math.max(1, ...input.analytics.itemStats.map((s) => s.matches));
  const maxHigh = Math.max(1, ...input.analytics.itemStatsHighRank.map((s) => s.matches));

  const out: Candidate[] = [];
  for (const item of input.items) {
    if (!item.shopable || item.disabled || item.cost <= 0 || item.item_tier < 1 || item.item_tier > 4) continue;
    const a = all.get(item.id);
    if (!a || a.matches <= 0) continue;
    const h = high.get(item.id);
    const wrAll = a.wins / a.matches;
    const winRate = h ? (h.wins + SHRINK.highRankWinRate * wrAll) / (h.matches + SHRINK.highRankWinRate) : wrAll;
    const usageShare = h ? 0.5 * (a.matches / maxAll) + 0.5 * (h.matches / maxHigh) : 0.5 * (a.matches / maxAll);
    const buyTime = h && h.matches >= 200 ? 0.5 * a.avg_buy_time_s + 0.5 * h.avg_buy_time_s : a.avg_buy_time_s;
    out.push({
      item,
      winRate,
      usageShare,
      buyTime,
      sellRate: a.sold / a.matches,
      matches: a.matches,
      baseValue: { gun: statValue(item, ARCHETYPES.gun, kit, false), spirit: statValue(item, ARCHETYPES.spirit, kit, false) },
      kitValue: { gun: statValue(item, ARCHETYPES.gun, kit, true), spirit: statValue(item, ARCHETYPES.spirit, kit, true) },
      bulletProc: Object.entries(item.properties).some(([name, p]) => PROC_RE.test(name) && num(p.value) !== 0),
      hasPassive: item.tooltip_sections.some((s) => s.section_type === 'passive'),
      winRateTerm: 0,
      usageTerm: Math.sqrt(clamp01(usageShare)),
    });
  }

  // Win rate is scored as lift over the usage-weighted average of the same tier: expensive
  // items are bought by players who are already winning, so raw win rate would favour them.
  const tierBase = new Map<number, number>();
  for (const tier of [1, 2, 3, 4]) {
    const same = out.filter((c) => c.item.item_tier === tier);
    const w = same.reduce((s, c) => s + c.matches, 0);
    tierBase.set(tier, w > 0 ? same.reduce((s, c) => s + c.winRate * c.matches, 0) / w : 0.5);
  }
  for (const c of out) {
    c.winRateTerm = clamp01(0.5 + (0.5 * (c.winRate - (tierBase.get(c.item.item_tier) ?? 0.5))) / WIN_RATE_FULL_LIFT);
  }
  return out.sort((x, y) => x.item.id - y.item.id);
}

function thresholdBonus(hero: Hero, slot: SlotType, invested: number): number {
  let bonus = 0;
  for (const t of hero.cost_bonuses[slot] ?? []) if (invested >= t.gold_threshold) bonus = Math.max(bonus, t.bonus);
  return bonus;
}

function phaseFit(buyTime: number, phase: Phase): number {
  const [lo, hi] = PHASES[phase].window;
  const outside = buyTime < lo ? lo - buyTime : buyTime > hi ? buyTime - hi : 0;
  return clamp01(1 - outside / PHASE_FALLOFF_S);
}

const TERM_LABELS: Record<keyof ScoreBreakdown, string> = {
  winRate: 'win rate above its tier average',
  usage: 'widely bought on this hero',
  statValue: 'strong stats per soul',
  kitSynergy: 'stats the kit amplifies',
  slotFit: 'fits the build type',
  effects: 'useful passive/active',
  threshold: 'reaches a soul-investment bonus',
  phaseFit: 'usually bought at this stage',
  pairing: 'wins with the items already picked',
};

function buildOne(input: GeneratorInput, kit: KitProfile, candidates: Candidate[], arch: Archetype): BuildItem[] {
  const { hero } = input;
  const byClass = new Map(input.items.map((i) => [i.class_name, i]));
  const candById = new Map(candidates.map((c) => [c.item.id, c]));
  const pairs = new Map<string, [number, number]>(); // "a:b" -> [wins, matches]
  for (const [a, b, wins, matches] of input.analytics.itemPairs) pairs.set(`${a}:${b}`, [wins, matches]);
  const pairOf = (a: number, b: number) => pairs.get(a < b ? `${a}:${b}` : `${b}:${a}`);

  const valueNorm = Math.max(1e-9, percentile(candidates.map((c) => c.kitValue[arch.id] / c.item.cost), 0.9));
  const kitNorm = Math.max(1e-9, ...candidates.map((c) => Math.abs(c.kitValue[arch.id] - c.baseValue[arch.id]) / c.item.cost));
  const procBonus = Math.max(-0.15, Math.min(0.15, 0.15 * (kit.fireRateIndex - 1))) * (arch.id === 'gun' ? 1 : 0.5);

  const chosen: { cand: Candidate; phase: Phase; paid: number; upgradesFrom: number[]; score: number; breakdown: ScoreBreakdown }[] = [];
  const chosenIds = new Set<number>();
  const consumed = new Set<number>(); // components upgraded away
  const blockedClasses = new Set<string>(); // components of owned items: never buy the downgrade
  const invested: Record<SlotType, number> = { weapon: 0, vitality: 0, spirit: 0 };
  const slotCount: Record<SlotType, number> = { weapon: 0, vitality: 0, spirit: 0 };
  let actives = 0;

  const ownedComponents = (item: Item): Item[] =>
    item.component_items
      .map((cn) => byClass.get(cn))
      .filter((c): c is Item => !!c && chosenIds.has(c.id) && !consumed.has(c.id));

  const evaluate = (c: Candidate, phase: Phase) => {
    const comps = ownedComponents(c.item);
    const paid = Math.max(100, c.item.cost - comps.reduce((s, x) => s + x.cost, 0));
    const slot = c.item.item_slot_type;

    const statTerm = clamp01(c.kitValue[arch.id] / paid / valueNorm);
    const kitTerm = clamp01(0.5 + (0.5 * (c.kitValue[arch.id] - c.baseValue[arch.id])) / c.item.cost / kitNorm + (c.bulletProc ? procBonus : 0));

    const sameSlotComps = comps.filter((x) => x.item_slot_type === slot).reduce((s, x) => s + x.cost, 0);
    const gained = thresholdBonus(hero, slot, invested[slot] - sameSlotComps + c.item.cost) - thresholdBonus(hero, slot, invested[slot]);
    const thresholdTerm = clamp01((gained * THRESHOLD_SOULS_PER_POINT[slot] * arch.thresholdWeights[slot]) / paid / THRESHOLD_FULL_VALUE_PER_SOUL);

    let effects = 0.4 + (c.hasPassive ? 0.3 : 0);
    if (c.item.is_active_item) effects += actives < 2 ? 0.3 : 0.1;

    // Pairing: with the items already picked, (a) does the pair win more than the two items
    // do on their own, and (b) how often are they actually bought together.
    let pairing = 0.5;
    if (chosen.length) {
      let lift = 0;
      let together = 0;
      for (const ch of chosen) {
        const p = pairOf(c.item.id, ch.cand.item.id);
        const expected = (c.winRate + ch.cand.winRate) / 2;
        if (p) {
          const wr = (p[0] + SHRINK.pairWinRate * expected) / (p[1] + SHRINK.pairWinRate);
          lift += wr - expected;
          together += Math.min(1, p[1] / Math.max(1, Math.min(c.matches, ch.cand.matches)));
        }
      }
      lift /= chosen.length;
      together /= chosen.length;
      pairing = 0.5 * clamp01(0.5 + (0.5 * lift) / PAIR_FULL_LIFT) + 0.5 * together;
    }

    const breakdown: ScoreBreakdown = {
      winRate: c.winRateTerm,
      usage: c.usageTerm,
      statValue: statTerm,
      kitSynergy: kitTerm,
      slotFit: arch.slotFit[slot],
      effects: clamp01(effects),
      threshold: thresholdTerm,
      phaseFit: phaseFit(c.buyTime, phase),
      pairing,
    };
    let score = 0;
    for (const k of Object.keys(WEIGHTS) as (keyof ScoreBreakdown)[]) score += WEIGHTS[k] * breakdown[k];
    return { paid, comps, breakdown, score };
  };

  for (const phase of PHASE_ORDER) {
    const rule = PHASES[phase];
    const cheapest = Math.min(...candidates.filter((c) => rule.tiers.includes(c.item.item_tier)).map((c) => c.item.cost), Infinity);
    let budget = rule.budget;
    const phaseSlots: Record<SlotType, number> = { weapon: 0, vitality: 0, spirit: 0 };

    for (let picksLeft = rule.picks; picksLeft > 0; picksLeft--) {
      // Slots still owed: per-phase minimums, plus the build-wide minimums once in the last phase.
      const need = new Map<SlotType, number>();
      for (const [slot, min] of Object.entries(rule.minSlots) as [SlotType, number][]) {
        if (phaseSlots[slot] < min) need.set(slot, min - phaseSlots[slot]);
      }
      if (phase === 'late') {
        const owed: [SlotType, number][] = [
          [arch.primarySlot, MIN_PRIMARY_ITEMS - slotCount[arch.primarySlot]],
          ['vitality', MIN_VITALITY_ITEMS - slotCount.vitality],
        ];
        for (const [slot, n] of owed) if (n > 0) need.set(slot, Math.max(need.get(slot) ?? 0, n));
      }
      const owedTotal = [...need.values()].reduce((s, n) => s + n, 0);

      const base = candidates.filter(
        (c) =>
          !chosenIds.has(c.item.id) &&
          rule.tiers.includes(c.item.item_tier) &&
          !blockedClasses.has(c.item.class_name) &&
          !(c.item.is_active_item && actives >= MAX_ACTIVES),
      );
      const scored = base.map((c) => ({ c, ...evaluate(c, phase) }));
      const affordable = scored.filter((s) => s.paid <= budget - (picksLeft - 1) * cheapest);
      let pool = affordable.length ? affordable : scored.filter((s) => s.paid <= Math.max(budget, cheapest));
      if (!pool.length) pool = scored;
      if (owedTotal >= picksLeft) {
        const forced = pool.filter((s) => need.has(s.c.item.item_slot_type));
        if (forced.length) pool = forced;
      }
      if (!pool.length) break;
      pool.sort((x, y) => y.score - x.score || x.c.item.id - y.c.item.id);
      const pick = pool[0];

      const slot = pick.c.item.item_slot_type;
      chosen.push({ cand: pick.c, phase, paid: pick.paid, upgradesFrom: pick.comps.map((x) => x.id), score: pick.score, breakdown: pick.breakdown });
      chosenIds.add(pick.c.item.id);
      for (const comp of pick.comps) {
        consumed.add(comp.id);
        invested[comp.item_slot_type] -= comp.cost;
      }
      for (const cn of pick.c.item.component_items) blockedClasses.add(cn);
      invested[slot] += pick.c.item.cost;
      slotCount[slot] += 1;
      phaseSlots[slot] += 1;
      if (pick.c.item.is_active_item) actives += 1;
      budget -= pick.paid;
    }
  }

  // Buy order: by phase, then by when players actually buy the item; a component always
  // comes before the item it upgrades into.
  const phaseIndex = (p: Phase) => PHASE_ORDER.indexOf(p);
  chosen.sort((x, y) => phaseIndex(x.phase) - phaseIndex(y.phase) || x.cand.buyTime - y.cand.buyTime || x.cand.item.id - y.cand.item.id);
  for (let i = 0; i < chosen.length; i++) {
    for (const compId of chosen[i].upgradesFrom) {
      const j = chosen.findIndex((ch) => ch.cand.item.id === compId);
      if (j > i) {
        const [moved] = chosen.splice(j, 1);
        chosen.splice(i, 0, moved);
        i++;
      }
    }
  }

  // Slot bookkeeping: 12 slots. When a purchase would need a 13th, sell the owned early item
  // that players sell most often (item-stats `sold / matches`).
  const owned: number[] = [];
  const sellAt = new Map<number, number>(); // sold item id -> index of purchase that forces the sale
  chosen.forEach((ch, idx) => {
    for (const compId of ch.upgradesFrom) {
      const k = owned.indexOf(compId);
      if (k >= 0) owned.splice(k, 1);
    }
    if (owned.length >= ITEM_SLOTS) {
      const sellable = owned
        .map((id) => candById.get(id)!)
        .sort((x, y) => x.item.item_tier - y.item.item_tier || y.sellRate - x.sellRate || x.item.id - y.item.id);
      const sold = sellable[0];
      owned.splice(owned.indexOf(sold.item.id), 1);
      sellAt.set(sold.item.id, idx);
    }
    owned.push(ch.cand.item.id);
  });

  let running = 0;
  const nameOf = (id: number) => candById.get(id)?.item.name ?? String(id);
  return chosen.map((ch, idx) => {
    running += ch.paid;
    const item = ch.cand.item;
    const notes: string[] = [];
    const top = (Object.keys(WEIGHTS) as (keyof ScoreBreakdown)[])
      .map((k) => ({ k, v: WEIGHTS[k] * ch.breakdown[k] }))
      .sort((x, y) => y.v - x.v || x.k.localeCompare(y.k))
      .slice(0, 2);
    notes.push(`Picked for: ${top.map((t) => TERM_LABELS[t.k]).join(', ')}.`);
    if (ch.upgradesFrom.length) notes.push(`Upgrades from ${ch.upgradesFrom.map(nameOf).join(' + ')}: pay ${ch.paid.toLocaleString('en-US')} instead of ${item.cost.toLocaleString('en-US')}.`);
    const soldHere = [...sellAt.entries()].filter(([, at]) => at === idx).map(([id]) => id);
    if (soldHere.length) notes.push(`All ${ITEM_SLOTS} slots are full: sell ${soldHere.map(nameOf).join(', ')} to make room.`);
    if (sellAt.has(item.id)) notes.push(`Stepping stone: sold later for ${nameOf(chosen[sellAt.get(item.id)!].cand.item.id)}.`);
    return {
      itemId: item.id,
      name: item.name,
      phase: ch.phase,
      order: idx + 1,
      tier: item.item_tier,
      slot: item.item_slot_type,
      cost: item.cost,
      paid: ch.paid,
      runningTotal: running,
      isActive: item.is_active_item,
      upgradesFrom: ch.upgradesFrom[0] ?? null,
      sellLater: sellAt.has(item.id),
      score: Math.round(ch.score * 10000) / 10000,
      breakdown: ch.breakdown,
      winRate: ch.cand.winRate,
      usageShare: ch.cand.usageShare,
      avgBuyTimeS: ch.cand.buyTime,
      notes,
    };
  });
}

function archetypeNaming(kit: KitProfile, id: ArchetypeId): { name: string; subtitle: string; description: string } {
  if (id === 'gun') {
    const onHit = kit.abilities.find((a) => a.onHit);
    return {
      name: 'Gun Damage',
      subtitle: onHit ? `Weapon damage and fire rate, feeding ${onHit.name}` : 'Weapon damage, fire rate and ammo',
      description: 'Weapon-slot items first: weapon damage, fire rate, ammo and bullet procs, with enough vitality to stay in the fight.',
    };
  }
  const dot = [...kit.abilities]
    .filter((a) => a.dot && a.spiritScaling > 0)
    .sort((x, y) => Number(y.onHit) - Number(x.onHit) || y.spiritScaling - x.spiritScaling || x.id - y.id)[0];
  const top = [...kit.abilities].sort((x, y) => y.spiritScaling - x.spiritScaling || x.id - y.id)[0];
  return {
    name: dot ? `Spirit / ${dot.name}` : 'Spirit',
    subtitle: dot ? `Spirit power and duration for ${dot.name}'s damage over time` : `Spirit power for ${top?.name ?? 'abilities'}`,
    description: 'Spirit-slot items first: spirit power, duration, range and cooldowns, plus whatever the kit converts into ability damage.',
  };
}

/** Generates the named builds for one hero. Deterministic for a given snapshot. */
export function generateBuilds(input: GeneratorInput): Build[] {
  const kit = buildKitProfile(input.hero, input.roster);
  const candidates = prepareCandidates(input, kit);
  return ARCHETYPE_ORDER.map((id) => {
    const arch = ARCHETYPES[id];
    const items = buildOne(input, kit, candidates, arch);
    return {
      id,
      ...archetypeNaming(kit, id),
      items,
      totalSouls: items.length ? items[items.length - 1].runningTotal : 0,
      abilityPlan: planAbilities(input.hero, input.analytics.abilityOrders, kit, id),
      kitNotes: kit.notes,
    };
  });
}

export { WEIGHTS, PHASES } from './config';
