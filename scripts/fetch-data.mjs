#!/usr/bin/env node
// Downloads everything the app needs into public/data/ so the app works offline.
// Usage: npm run fetch-data
//
// Sources (all free, no key):
//   https://api.deadlock-api.com/v1/assets/...      item catalog, heroes, abilities, weapons
//   https://api.deadlock-api.com/v1/analytics/...   aggregate item / ability-order / pair stats
//   https://api.deadlock-api.com/v1/players/...     match histories (Zergggy, the user)
//   https://api.deadlock-api.com/v1/matches/...     Zergggy's per-match item purchases
//
// Rate limits: analytics calls run one at a time with a pause between them, the
// `ratelimit-remaining` header is watched, and 429/503 answers wait for `Retry-After`.

import { mkdir, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API = 'https://api.deadlock-api.com';
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');

const ZERGGGY_ID = 35187362;
const USER_ID = 267836488;
const VALIDATION_HERO_ID = 1; // Infernus
const ZERGGGY_SAMPLE = 30;
const HIGH_RANK_MIN_BADGE = 91; // Oracle 1 and above (tier 9, subtier 1)
const ABILITY_ORDER_ROWS = 300;
const PAIR_ROWS = 3000;
const PAUSE_MS = 350;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

async function getJson(url, { tries = 6, timeoutMs = 120000 } = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: 'application/json', 'user-agent': 'deadlock-build-optimizer (local script)' },
      });
      const remaining = Number(res.headers.get('ratelimit-remaining'));
      if (res.status === 429 || res.status === 503 || res.status === 504) {
        const wait = Math.min(120, Number(res.headers.get('retry-after')) || 5 * attempt);
        log(`  ${res.status} from ${url} - waiting ${wait}s (attempt ${attempt}/${tries})`);
        await sleep(wait * 1000);
        continue;
      }
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} for ${url}`);
        err.status = res.status;
        if (res.status >= 400 && res.status < 500) throw Object.assign(err, { fatal: true });
        throw err;
      }
      const json = await res.json();
      // Budget is in MB read; one analytics call costs a few hundred at most.
      if (Number.isFinite(remaining) && remaining < 2500) {
        const reset = Math.min(60, Number(res.headers.get('ratelimit-reset')) || 30);
        log(`  rate budget low (${remaining} left) - pausing ${reset}s`);
        await sleep(reset * 1000);
      }
      return json;
    } catch (e) {
      lastErr = e;
      if (e.fatal) throw e;
      await sleep(1500 * attempt);
    }
  }
  throw lastErr ?? new Error(`gave up on ${url}`);
}

async function writeJson(rel, data) {
  const file = path.join(OUT, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(data));
  return file;
}

async function exists(file) {
  try {
    return (await stat(file)).size > 0;
  } catch {
    return false;
  }
}

/** Downloads images with a small worker pool. Returns the list of failures. */
async function downloadImages(jobs) {
  const failed = [];
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++];
      const file = path.join(OUT, job.rel);
      if (await exists(file)) continue;
      await mkdir(path.dirname(file), { recursive: true });
      let ok = false;
      for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
        try {
          const res = await fetch(job.url, { signal: AbortSignal.timeout(30000) });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          await writeFile(file, Buffer.from(await res.arrayBuffer()));
          ok = true;
        } catch {
          await sleep(500 * attempt);
        }
      }
      if (!ok) failed.push(job);
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  return failed;
}

// ---------- trimming helpers ----------

const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

function trimProperty(p) {
  const out = { value: p.value ?? null };
  for (const k of ['label', 'prefix', 'postfix', 'provided_property_type', 'usage_flags', 'css_class', 'negative_attribute']) {
    if (p[k] != null && p[k] !== '') out[k] = p[k];
  }
  if (p.scale_function) {
    const s = p.scale_function;
    out.scale = {};
    if (s.specific_stat_scale_type) out.scale.stat = s.specific_stat_scale_type;
    if (s.stat_scale != null) out.scale.amount = s.stat_scale;
    if (s.class_name) out.scale.fn = s.class_name;
    if (Array.isArray(s.scaling_stats)) out.scale.stats = s.scaling_stats;
  }
  return out;
}

/** Keeps properties that carry information: shown in a tooltip, a real stat, or non-default. */
function trimProperties(properties, sections) {
  const referenced = new Set();
  for (const s of sections ?? []) {
    for (const a of s.section_attributes ?? []) {
      for (const key of ['properties', 'elevated_properties', 'important_properties']) {
        for (const name of a[key] ?? []) referenced.add(name);
      }
    }
  }
  const out = {};
  for (const [name, p] of Object.entries(properties ?? {})) {
    if (!p || typeof p !== 'object') continue;
    const v = num(p.value);
    const dv = num(p.disable_value);
    const nonDefault = v !== null && v !== 0 && v !== dv;
    if (referenced.has(name) || (nonDefault && (p.provided_property_type || p.label || p.scale_function))) {
      out[name] = trimProperty(p);
    }
  }
  return out;
}

function trimItem(i) {
  return {
    id: i.id,
    class_name: i.class_name,
    name: i.name,
    cost: i.cost ?? 0,
    item_tier: i.item_tier ?? 0,
    item_slot_type: i.item_slot_type ?? 'weapon',
    shopable: i.shopable === true,
    disabled: i.disabled === true,
    is_active_item: i.is_active_item === true,
    activation: i.activation ?? 'passive',
    description: i.description?.desc ?? null,
    component_items: i.component_items ?? [],
    tooltip_sections: i.tooltip_sections ?? [],
    properties: trimProperties(i.properties, i.tooltip_sections),
    image: `img/items/${i.id}.webp`,
    image_remote: i.shop_image_webp ?? i.image_webp ?? null,
  };
}

function trimAbility(a) {
  return {
    id: a.id,
    class_name: a.class_name,
    name: a.name,
    ability_type: a.ability_type ?? null,
    description: a.description?.desc ?? null,
    behaviours: a.behaviours ?? [],
    properties: trimProperties(a.properties, a.tooltip_details?.info_sections ?? []),
    upgrades: (a.upgrades ?? []).map((u) => ({
      property_upgrades: (u.property_upgrades ?? []).map((pu) => ({
        name: pu.name,
        bonus: pu.bonus,
        scale_stat_filter: pu.scale_stat_filter ?? null,
        upgrade_type: pu.upgrade_type ?? null,
      })),
    })),
    upgrade_descriptions: ['t1_desc', 't2_desc', 't3_desc'].map((k) => a.description?.[k] ?? null),
    image: `img/abilities/${a.id}.webp`,
    image_remote: a.image_webp ?? null,
  };
}

function trimHero(h, abilityByClass, weaponByClass) {
  const abilities = ['signature1', 'signature2', 'signature3', 'signature4']
    .map((slot) => abilityByClass.get(h.items?.[slot]))
    .filter(Boolean)
    .map(trimAbility);
  const w = weaponByClass.get(h.items?.weapon_primary)?.weapon_info ?? {};
  const starting = {};
  for (const [k, v] of Object.entries(h.starting_stats ?? {})) starting[k] = v?.value ?? null;
  return {
    id: h.id,
    class_name: h.class_name,
    name: h.name,
    hero_type: h.hero_type ?? null,
    tags: h.tags ?? [],
    gun_tag: h.gun_tag ?? null,
    complexity: h.complexity ?? null,
    starting_stats: starting,
    level_up: h.standard_level_up_upgrades ?? {},
    cost_bonuses: h.cost_bonuses ?? {},
    weapon: {
      bullet_damage: w.bullet_damage ?? null,
      bullets: w.bullets ?? 1,
      clip_size: w.clip_size ?? null,
      cycle_time: w.cycle_time ?? null,
      shots_per_second: w.shots_per_second ?? null,
      bullets_per_second: w.bullets_per_second ?? null,
      damage_per_second: w.damage_per_second ?? null,
      reload_duration: w.reload_duration ?? null,
      damage_falloff_start_range: w.damage_falloff_start_range ?? null,
      damage_falloff_end_range: w.damage_falloff_end_range ?? null,
    },
    abilities,
    image: `img/heroes/${h.id}.webp`,
    image_remote: h.images?.icon_image_small_webp ?? h.images?.icon_hero_card_webp ?? null,
  };
}

const trimItemStat = (r) => ({
  item_id: r.item_id,
  wins: r.wins,
  losses: r.losses,
  matches: r.matches,
  players: r.players,
  avg_buy_time_s: Math.round(r.avg_buy_time_s * 10) / 10,
  avg_buy_time_relative: Math.round(r.avg_buy_time_relative * 100) / 100,
  sold: r.sold ?? 0,
});

const isRealMatchmaking = (m) => m.game_mode === 1 && (m.match_mode === 1 || m.match_mode === 4);

// ---------- main ----------

async function main() {
  const started = Date.now();
  await mkdir(OUT, { recursive: true });

  log('1/6 assets: item catalog, heroes, abilities, weapons');
  const [rawItems, rawHeroes, rawAbilities, rawWeapons] = await Promise.all([
    getJson(`${API}/v1/assets/items/by-type/upgrade`),
    getJson(`${API}/v1/assets/heroes`),
    getJson(`${API}/v1/assets/items/by-type/ability`),
    getJson(`${API}/v1/assets/items/by-type/weapon`),
  ]);
  const items = rawItems.map(trimItem).sort((a, b) => a.id - b.id);
  const abilityByClass = new Map(rawAbilities.map((a) => [a.class_name, a]));
  const weaponByClass = new Map(rawWeapons.map((w) => [w.class_name, w]));
  const heroes = rawHeroes
    .filter((h) => h.player_selectable && !h.disabled && !h.in_development)
    .map((h) => trimHero(h, abilityByClass, weaponByClass))
    .sort((a, b) => a.name.localeCompare(b.name));
  await writeJson('items.json', items);
  await writeJson('heroes.json', heroes);
  const shopable = items.filter((i) => i.shopable).length;
  log(`   ${items.length} catalog items (${shopable} shopable), ${heroes.length} active heroes`);

  log('2/6 images');
  const jobs = [];
  for (const i of items) if (i.image_remote) jobs.push({ rel: i.image, url: i.image_remote, kind: 'item', shopable: i.shopable });
  for (const h of heroes) {
    if (h.image_remote) jobs.push({ rel: h.image, url: h.image_remote, kind: 'hero' });
    for (const a of h.abilities) if (a.image_remote) jobs.push({ rel: a.image, url: a.image_remote, kind: 'ability' });
  }
  const failedImages = await downloadImages(jobs);
  log(`   ${jobs.length - failedImages.length}/${jobs.length} images present`);
  for (const f of failedImages.slice(0, 10)) log(`   image failed: ${f.url}`);

  log(`3/6 per-hero analytics (${heroes.length} heroes, sequential)`);
  const analyticsSummary = [];
  for (const [n, h] of heroes.entries()) {
    const q = `hero_id=${h.id}`;
    const itemStats = await getJson(`${API}/v1/analytics/item-stats?${q}`);
    await sleep(PAUSE_MS);
    const itemStatsHigh = await getJson(`${API}/v1/analytics/item-stats?${q}&min_average_badge=${HIGH_RANK_MIN_BADGE}`);
    await sleep(PAUSE_MS);
    let orders = await getJson(`${API}/v1/analytics/ability-order-stats?${q}&min_matches=50`);
    if (orders.length < 20) {
      await sleep(PAUSE_MS);
      orders = await getJson(`${API}/v1/analytics/ability-order-stats?${q}`);
    }
    await sleep(PAUSE_MS);
    const pairs = await getJson(`${API}/v1/analytics/item-permutation-stats?${q}&comb_size=2`);
    await sleep(PAUSE_MS);

    const abilityOrders = orders
      .sort((a, b) => b.matches - a.matches || a.abilities.join().localeCompare(b.abilities.join()))
      .slice(0, ABILITY_ORDER_ROWS)
      .map((r) => ({ abilities: r.abilities, wins: r.wins, losses: r.losses, matches: r.matches }));
    const itemPairs = pairs
      .map((r) => {
        const [a, b] = r.item_ids[0] < r.item_ids[1] ? r.item_ids : [r.item_ids[1], r.item_ids[0]];
        return [a, b, r.wins, r.matches];
      })
      .sort((x, y) => y[3] - x[3] || x[0] - y[0] || x[1] - y[1])
      .slice(0, PAIR_ROWS);

    await writeJson(`analytics/hero-${h.id}.json`, {
      hero_id: h.id,
      itemStats: itemStats.map(trimItemStat).sort((a, b) => a.item_id - b.item_id),
      itemStatsHighRank: itemStatsHigh.map(trimItemStat).sort((a, b) => a.item_id - b.item_id),
      abilityOrders,
      itemPairs,
    });
    analyticsSummary.push({ hero_id: h.id, items: itemStats.length, itemsHighRank: itemStatsHigh.length, abilityOrders: abilityOrders.length, pairs: itemPairs.length });
    log(`   [${n + 1}/${heroes.length}] ${h.name}: ${itemStats.length} items, ${itemStatsHigh.length} high-rank, ${abilityOrders.length} ability orders, ${itemPairs.length} pairs`);
  }

  log('4/6 Zergggy match list (validation only)');
  const zHistory = await getJson(`${API}/v1/players/${ZERGGGY_ID}/match-history`);
  const zInfernus = zHistory
    .filter((m) => m.hero_id === VALIDATION_HERO_ID)
    .sort((a, b) => b.start_time - a.start_time)
    .map((m) => ({
      match_id: m.match_id,
      start_time: m.start_time,
      game_mode: m.game_mode,
      match_mode: m.match_mode,
      match_duration_s: m.match_duration_s,
      net_worth: m.net_worth,
      won: m.match_result === m.player_team,
      real_matchmaking: isRealMatchmaking(m),
    }));
  await writeJson('validation/zergggy-infernus-matches.json', {
    account_id: ZERGGGY_ID,
    hero_id: VALIDATION_HERO_ID,
    matches: zInfernus,
  });
  log(`   ${zInfernus.length} Infernus matches, ${zInfernus.filter((m) => m.real_matchmaking).length} real matchmaking`);

  log(`5/6 Zergggy item purchases from his ${ZERGGGY_SAMPLE} most recent real Infernus matches`);
  const catalogIds = new Set(items.map((i) => i.id));
  const purchases = [];
  const skipped = [];
  for (const m of zInfernus.filter((x) => x.real_matchmaking)) {
    if (purchases.length >= ZERGGGY_SAMPLE || purchases.length + skipped.length >= ZERGGGY_SAMPLE + 20) break;
    try {
      const meta = await getJson(`${API}/v1/matches/${m.match_id}/metadata`, { tries: 4 });
      const info = meta.match_info ?? meta;
      const p = (info.players ?? []).find((x) => x.account_id === ZERGGGY_ID);
      const bought = (p?.items ?? [])
        .filter((e) => catalogIds.has(e.item_id))
        .map((e) => ({ item_id: e.item_id, game_time_s: e.game_time_s, sold_time_s: e.sold_time_s ?? 0 }))
        .sort((a, b) => a.game_time_s - b.game_time_s);
      if (!p || bought.length < 6) {
        skipped.push({ match_id: m.match_id, reason: p ? 'fewer than 6 item purchases' : 'player not in metadata' });
      } else {
        purchases.push({
          match_id: m.match_id,
          start_time: m.start_time,
          match_mode: m.match_mode,
          duration_s: info.duration_s ?? m.match_duration_s,
          won: p.team === info.winning_team,
          net_worth: p.net_worth ?? m.net_worth,
          items: bought,
        });
        log(`   [${purchases.length}/${ZERGGGY_SAMPLE}] match ${m.match_id}: ${bought.length} item purchases`);
      }
    } catch (e) {
      skipped.push({ match_id: m.match_id, reason: String(e.message ?? e) });
    }
    await sleep(PAUSE_MS);
  }
  await writeJson('validation/zergggy-infernus-purchases.json', {
    account_id: ZERGGGY_ID,
    hero_id: VALIDATION_HERO_ID,
    matches: purchases,
    skipped,
  });

  log('6/6 user match history (personal insight only)');
  const uHistory = await getJson(`${API}/v1/players/${USER_ID}/match-history`);
  const uMatches = uHistory
    .filter(isRealMatchmaking)
    .sort((a, b) => b.start_time - a.start_time)
    .map((m) => ({
      match_id: m.match_id,
      hero_id: m.hero_id,
      start_time: m.start_time,
      match_duration_s: m.match_duration_s,
      net_worth: m.net_worth,
      won: m.match_result === m.player_team,
    }));
  await writeJson('user/match-history.json', { account_id: USER_ID, matches: uMatches });
  log(`   ${uMatches.length} standard matches`);

  await writeJson('meta.json', {
    fetched_at: new Date().toISOString(),
    api: API,
    analytics_window: 'API default: last 30 days, ranked + unranked, normal game mode',
    high_rank_min_average_badge: HIGH_RANK_MIN_BADGE,
    counts: {
      catalog_items: items.length,
      shopable_items: shopable,
      heroes: heroes.length,
      zergggy_infernus_matches: zInfernus.length,
      zergggy_sampled_matches: purchases.length,
      user_matches: uMatches.length,
      images: jobs.length - failedImages.length,
      images_failed: failedImages.length,
    },
    heroes: analyticsSummary,
  });

  log(`done in ${Math.round((Date.now() - started) / 1000)}s -> ${OUT}`);
  const problems = [];
  if (failedImages.some((f) => f.kind === 'item' && f.shopable)) problems.push('some shop images could not be downloaded');
  if (analyticsSummary.some((s) => s.items === 0)) problems.push('a hero has no item stats');
  if (purchases.length < 20) problems.push(`only ${purchases.length} Zergggy matches with purchase data`);
  if (problems.length) {
    console.error('PROBLEMS: ' + problems.join('; '));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('fetch-data failed:', e);
  process.exit(1);
});
