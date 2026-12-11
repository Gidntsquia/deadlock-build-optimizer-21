// Held-out test on another player: fetch a player's recent matches on one hero, build
// their core set the same way as Zergggy's, and score the generator's builds against it.
// Nothing here feeds the generator. The purchases are cached in the given file.
//   npx tsx scripts/test-player.ts <account_id> <hero_id> <cache.json>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Hero, HeroAnalytics, Item } from '../src/types';
import { generateBuilds } from '../src/generator/index';
import { ARCHETYPES, WEIGHTS } from '../src/generator/config';
import { computeCoreSet, validateBuild } from '../src/validation/zergggy';

const [accountArg, heroArg, cache] = process.argv.slice(2);
const ACCOUNT = Number(accountArg);
const HERO = Number(heroArg);
const SAMPLE = 30;
const API = 'https://api.deadlock-api.com';
const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
const read = <T>(rel: string): T => JSON.parse(readFileSync(path.join(DATA, rel), 'utf8')) as T;
const items = read<Item[]>('items.json');
const heroes = read<Hero[]>('heroes.json');
const hero = heroes.find((h) => h.id === HERO)!;
const analytics = read<HeroAnalytics>(`analytics/hero-${HERO}.json`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string): Promise<any> {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'deadlock-build-optimizer (local script)' } });
    if ([429, 503, 504].includes(res.status)) {
      await sleep(Math.min(120, Number(res.headers.get('retry-after')) || 5 * attempt) * 1000);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const json = await res.json();
    const remaining = Number(res.headers.get('ratelimit-remaining'));
    if (Number.isFinite(remaining) && remaining < 2500) await sleep(Math.min(60, Number(res.headers.get('ratelimit-reset')) || 30) * 1000);
    return json;
  }
  throw new Error(`gave up on ${url}`);
}

async function fetchPurchases() {
  const history: any[] = await getJson(`${API}/v1/players/${ACCOUNT}/match-history`);
  const mine = history
    .filter((m) => m.hero_id === HERO && m.game_mode === 1 && (m.match_mode === 1 || m.match_mode === 4))
    .sort((a, b) => b.start_time - a.start_time);
  console.log(`${mine.length} real matchmaking matches on ${hero.name}`);
  const ids = new Set(items.map((i) => i.id));
  const matches: any[] = [];
  let tried = 0;
  for (const m of mine) {
    if (matches.length >= SAMPLE || tried >= SAMPLE + 20) break;
    tried++;
    try {
      const meta = await getJson(`${API}/v1/matches/${m.match_id}/metadata`);
      const info = meta.match_info ?? meta;
      const p = (info.players ?? []).find((x: any) => x.account_id === ACCOUNT);
      const bought = (p?.items ?? [])
        .filter((e: any) => ids.has(e.item_id))
        .map((e: any) => ({ item_id: e.item_id, game_time_s: e.game_time_s, sold_time_s: e.sold_time_s ?? 0 }))
        .sort((a: any, b: any) => a.game_time_s - b.game_time_s);
      if (!p || bought.length < 6) continue;
      matches.push({ match_id: m.match_id, start_time: m.start_time, match_mode: m.match_mode, duration_s: info.duration_s ?? m.match_duration_s, won: p.team === info.winning_team, net_worth: p.net_worth ?? m.net_worth, items: bought });
      console.log(`  [${matches.length}/${SAMPLE}] match ${m.match_id}: ${bought.length} purchases`);
    } catch (e) {
      console.log(`  skipped ${m.match_id}: ${(e as Error).message}`);
    }
    await sleep(350);
  }
  return { account_id: ACCOUNT, hero_id: HERO, matches };
}

const purchases = existsSync(cache) ? JSON.parse(readFileSync(cache, 'utf8')) : await fetchPurchases();
if (!existsSync(cache)) writeFileSync(cache, JSON.stringify(purchases));
const core = computeCoreSet(purchases, items);
const first = new Date(Math.min(...purchases.matches.map((m: any) => m.start_time)) * 1000).toISOString().slice(0, 10);
const last = new Date(Math.max(...purchases.matches.map((m: any) => m.start_time)) * 1000).toISOString().slice(0, 10);
console.log(`${purchases.matches.length} matches (${purchases.matches.filter((m: any) => m.won).length} wins), ${first} to ${last}`);
console.log(JSON.stringify(core, (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v)).slice(0, 1500));

function report(label: string) {
  console.log(`-- ${label}`);
  for (const b of generateBuilds({ hero, roster: heroes, items, analytics })) {
    const v = validateBuild(b, core);
    console.log(`${b.name}: agreement ${(v.agreement * 100).toFixed(1)}% (overlap ${(v.overlap * 100).toFixed(1)}%, order ${v.orderAgreement === null ? 'n/a' : (v.orderAgreement * 100).toFixed(1) + '%'}; ${v.shared.length} shared, ${v.missed.length} missed)`);
    console.log('   missed: ' + JSON.stringify(v.missed).slice(0, 600));
  }
}
report('current (tuned on Zergggy Infernus) numbers');
// The numbers before tuning, for comparison.
Object.assign(WEIGHTS, { winRate: 0.2, usage: 0.18, statValue: 0.16, kitSynergy: 0.12, slotFit: 0.08, effects: 0.05, threshold: 0.06, phaseFit: 0.08, pairing: 0.07 });
Object.assign(ARCHETYPES.gun.categoryWeights, { spirit: 0.35, tank: 0.7, utility: 0.5 });
Object.assign(ARCHETYPES.gun.slotFit, { vitality: 0.6, spirit: 0.25 });
Object.assign(ARCHETYPES.spirit.categoryWeights, { gun: 0.35, tank: 0.7, utility: 0.5 });
Object.assign(ARCHETYPES.spirit.slotFit, { weapon: 0.25, vitality: 0.6 });
report('numbers before tuning');
