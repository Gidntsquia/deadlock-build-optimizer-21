// Personal insight from the user's own match history (account 267836488, standard modes).
// It annotates a finished build ("your games usually end here"); it does not change which
// items the generator picks.

import type { Build } from '../types';

export const USER_HISTORY_FILE = 'user/match-history.json';

export interface UserHistory {
  account_id: number;
  matches: { match_id: number; hero_id: number; start_time: number; match_duration_s: number; net_worth: number; won: boolean }[];
}

export interface PersonalInsight {
  /** 'hero' when the numbers come from matches on the selected hero, 'all' otherwise */
  scope: 'hero' | 'all';
  matches: number;
  winRate: number;
  medianDurationS: number;
  medianNetWorth: number;
  soulsPerMin: number;
}

const MIN_HERO_MATCHES = 10;

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return 0;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export function computeInsight(history: UserHistory, heroId: number): PersonalInsight | null {
  const valid = history.matches.filter((m) => m.match_duration_s > 300 && m.net_worth > 0);
  const onHero = valid.filter((m) => m.hero_id === heroId);
  const pool = onHero.length >= MIN_HERO_MATCHES ? onHero : valid;
  if (!pool.length) return null;
  const medianDurationS = median(pool.map((m) => m.match_duration_s));
  const medianNetWorth = median(pool.map((m) => m.net_worth));
  return {
    scope: pool === onHero ? 'hero' : 'all',
    matches: pool.length,
    winRate: pool.filter((m) => m.won).length / pool.length,
    medianDurationS,
    medianNetWorth,
    soulsPerMin: median(pool.map((m) => m.net_worth / (m.match_duration_s / 60))),
  };
}

/** Number of purchases in the build the user can afford in their median game. */
export function affordableCount(build: Build, insight: PersonalInsight): number {
  return build.items.filter((it) => it.runningTotal <= insight.medianNetWorth).length;
}
