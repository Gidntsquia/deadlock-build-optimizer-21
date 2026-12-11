// Player checks: compare the generated builds with what three strong players actually buy.
//   Zergggy (account 35187362) on Infernus - the score weights were tuned against this one
//   Deathy  (account 87624911) on Lash     - never used for tuning
//   Zergggy (account 35187362) on Mina     - other hero, same player as the tuning sample
//
// This is the only module that reads the player snapshots (validation/*-purchases.json). It runs
// after the builds exist and only measures them; nothing here flows back into the generator.

import type { Build, Item } from '../types';

export const ZERGGGY_PURCHASES_FILE = 'validation/zergggy-infernus-purchases.json';
export const ZERGGGY_MATCHES_FILE = 'validation/zergggy-infernus-matches.json';
export const VALIDATION_HERO_ID = 1;

export interface PlayerCheck {
  id: string;
  player: string;
  heroId: number;
  heroName: string;
  file: string;
  /** true when the score weights were tuned against this sample */
  tuned: boolean;
  /** agreement of the two builds with the numbers used before tuning (recorded, for reference) */
  before: [number, number];
  note: string;
}

export const CHECKS: PlayerCheck[] = [
  { id: 'zergggy-infernus', player: 'Zergggy', heroId: 1, heroName: 'Infernus', file: ZERGGGY_PURCHASES_FILE, tuned: true, before: [0.421, 0.622], note: 'The score weights were tuned to raise this number, so it is an in-sample fit, not a held-out test.' },
  { id: 'deathy-lash', player: 'Deathy', heroId: 31, heroName: 'Lash', file: 'validation/deathy-lash-purchases.json', tuned: false, before: [0.387, 0.596], note: 'A different player and hero from the ones the weights were tuned on, so this is the cleanest held-out test.' },
  { id: 'zergggy-mina', player: 'Zergggy', heroId: 63, heroName: 'Mina', file: 'validation/zergggy-mina-purchases.json', tuned: false, before: [0.59, 0.568], note: 'A different hero, but the same player the weights were tuned on, so it is only partly independent.' },
];

/** An item is "core" when it appears in at least this share of sampled matches (wins weighted). */
export const CORE_THRESHOLD = 0.3;
/** A won match counts this much, a lost match counts 1. */
export const WIN_WEIGHT = 1.5;
/** Agreement = OVERLAP_WEIGHT * item overlap + ORDER_WEIGHT * buy-order agreement. */
export const OVERLAP_WEIGHT = 0.7;
export const ORDER_WEIGHT = 0.3;

export interface ZergggyPurchases {
  account_id: number;
  hero_id: number;
  matches: {
    match_id: number;
    start_time: number;
    match_mode: number;
    duration_s: number;
    won: boolean;
    net_worth: number;
    items: { item_id: number; game_time_s: number; sold_time_s: number }[];
  }[];
  skipped?: { match_id: number; reason: string }[];
}

export interface CoreItem {
  itemId: number;
  name: string;
  /** win-weighted share of sampled matches containing the item */
  frequency: number;
  /** unweighted number of matches containing it */
  matches: number;
  medianBuyTimeS: number;
}

export interface CoreSet {
  sampleSize: number;
  wins: number;
  core: CoreItem[];
  /** items the player bought in under 30% of matches: experiments, excluded */
  experiments: CoreItem[];
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return 0;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export function computeCoreSet(data: ZergggyPurchases, items: Item[]): CoreSet {
  const nameOf = new Map(items.map((i) => [i.id, i.name]));
  const weightOf = (won: boolean) => (won ? WIN_WEIGHT : 1);
  const totalWeight = data.matches.reduce((s, m) => s + weightOf(m.won), 0);
  const agg = new Map<number, { weight: number; matches: number; times: number[] }>();
  for (const m of data.matches) {
    const first = new Map<number, number>();
    for (const e of m.items) if (!first.has(e.item_id)) first.set(e.item_id, e.game_time_s);
    for (const [id, t] of first) {
      const a = agg.get(id) ?? { weight: 0, matches: 0, times: [] };
      a.weight += weightOf(m.won);
      a.matches += 1;
      a.times.push(t);
      agg.set(id, a);
    }
  }
  const all: CoreItem[] = [...agg.entries()]
    .map(([itemId, a]) => ({
      itemId,
      name: nameOf.get(itemId) ?? `item ${itemId}`,
      frequency: totalWeight > 0 ? a.weight / totalWeight : 0,
      matches: a.matches,
      medianBuyTimeS: median(a.times),
    }))
    .sort((x, y) => y.frequency - x.frequency || x.itemId - y.itemId);
  return {
    sampleSize: data.matches.length,
    wins: data.matches.filter((m) => m.won).length,
    core: all.filter((c) => c.frequency >= CORE_THRESHOLD),
    experiments: all.filter((c) => c.frequency < CORE_THRESHOLD),
  };
}

export interface BuildValidation {
  buildId: string;
  /** itemId -> is it in the player's core set */
  isCore: Record<number, boolean>;
  shared: number[];
  /** core items the build did not recommend */
  missed: CoreItem[];
  precision: number;
  recall: number;
  /** F1 of precision and recall */
  overlap: number;
  /** share of shared-item pairs bought in the same relative order; null with fewer than 2 shared items */
  orderAgreement: number | null;
  agreement: number;
}

export function validateBuild(build: Build, coreSet: CoreSet): BuildValidation {
  const core = new Map(coreSet.core.map((c) => [c.itemId, c]));
  const isCore: Record<number, boolean> = {};
  for (const it of build.items) isCore[it.itemId] = core.has(it.itemId);
  const shared = build.items.filter((it) => core.has(it.itemId));
  const precision = build.items.length ? shared.length / build.items.length : 0;
  const recall = core.size ? shared.length / core.size : 0;
  const overlap = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  let concordant = 0;
  let pairs = 0;
  for (let i = 0; i < shared.length; i++) {
    for (let j = i + 1; j < shared.length; j++) {
      const ti = core.get(shared[i].itemId)!.medianBuyTimeS;
      const tj = core.get(shared[j].itemId)!.medianBuyTimeS;
      if (ti === tj) continue;
      pairs += 1;
      if (ti < tj) concordant += 1; // build lists i before j
    }
  }
  const orderAgreement = pairs > 0 ? concordant / pairs : null;
  const agreement = orderAgreement === null ? overlap : OVERLAP_WEIGHT * overlap + ORDER_WEIGHT * orderAgreement;
  const inBuild = new Set(build.items.map((it) => it.itemId));
  return {
    buildId: build.id,
    isCore,
    shared: shared.map((s) => s.itemId),
    missed: coreSet.core.filter((c) => !inBuild.has(c.itemId)),
    precision,
    recall,
    overlap,
    orderAgreement,
    agreement,
  };
}
