// Hero kit profile: turns the assets-API hero data (weapon, stat growth per level, the four
// abilities and what they scale with) into multipliers on stat values. Everything is
// measured relative to the roster median, so the same code works for every hero.

import type { Ability, Hero } from '../types';
import type { KitKey } from './config';

export interface AbilityProfile {
  id: number;
  name: string;
  /** sum of spirit-power scaling coefficients on the ability's properties */
  spiritScaling: number;
  /** the ability is fed by weapon hits (build-up per bullet, on-hit effects) */
  onHit: boolean;
  /** has damage-over-time properties */
  dot: boolean;
  durationProps: number;
  rangeProps: number;
  cooldown: number;
  charges: number;
}

export interface KitProfile {
  heroId: number;
  abilities: AbilityProfile[];
  /** multipliers applied to stat values, 1 = roster-average hero */
  mult: Record<KitKey, number>;
  /** 0..1: how much weapon hits feed a spirit-scaling ability (Infernus' Afterburn = 1) */
  onHitSpirit: number;
  /** bullets per second relative to the roster median */
  fireRateIndex: number;
  notes: string[];
}

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : 0;
};
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function median(values: number[]): number {
  const v = values.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!v.length) return 1;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

const ON_HIT_RE = /BuildUp.*(Hit|Shot|Bullet)|PerHit|PerBullet|PerShot|OnHit|BulletPercent/i;
const DOT_RE = /^(DPS|Dot)|Burn|Bleed|DamagePerSecond/i;

export function profileAbility(a: Ability): AbilityProfile {
  let spiritScaling = 0;
  let onHit = false;
  let dot = false;
  let durationProps = 0;
  let rangeProps = 0;
  for (const [name, p] of Object.entries(a.properties)) {
    const value = num(p.value);
    const s = p.scale;
    if (s && (s.stat === 'ETechPower' || (s.fn ?? '').includes('tech_damage')) && s.amount) spiritScaling += Math.abs(s.amount);
    if (ON_HIT_RE.test(name) && value !== 0) onHit = true;
    if (DOT_RE.test(name) && value !== 0) dot = true;
    if (s && (s.fn ?? '').includes('duration') && value > 0) durationProps += 1;
    if (s && (s.stat === 'ETechRange' || (s.fn ?? '').includes('range')) && value > 0) rangeProps += 1;
  }
  return {
    id: a.id,
    name: a.name,
    spiritScaling,
    onHit,
    dot,
    durationProps,
    rangeProps,
    cooldown: Math.max(0, num(a.properties.AbilityCooldown?.value)),
    charges: Math.max(0, num(a.properties.AbilityCharges?.value)),
  };
}

function heroNumbers(h: Hero) {
  const abilities = h.abilities.map(profileAbility);
  const bulletDamage = num(h.weapon.bullet_damage) * Math.max(1, num(h.weapon.bullets));
  const sps = num(h.weapon.shots_per_second);
  const bps = sps * Math.max(1, num(h.weapon.bullets));
  const clipSeconds = sps > 0 ? num(h.weapon.clip_size) / sps : 0;
  const growth = num(h.level_up.MODIFIER_VALUE_BASE_BULLET_DAMAGE_FROM_LEVEL);
  return {
    abilities,
    bps,
    sps,
    clipSeconds,
    /** bullet damage gained per level as a share of base bullet damage */
    gunGrowth: num(h.weapon.bullet_damage) > 0 ? growth / num(h.weapon.bullet_damage) : 0,
    spiritGrowth: num(h.level_up.MODIFIER_VALUE_TECH_POWER),
    spiritScaling: abilities.reduce((s, a) => s + a.spiritScaling, 0),
    durationProps: abilities.reduce((s, a) => s + a.durationProps, 0),
    rangeProps: abilities.reduce((s, a) => s + a.rangeProps, 0),
    avgCooldown: abilities.length ? abilities.reduce((s, a) => s + a.cooldown, 0) / abilities.length : 0,
    charges: abilities.reduce((s, a) => s + a.charges, 0),
    dps: bulletDamage * sps,
  };
}

/** Ratio to the roster median, squeezed so no single stat dominates. */
const rel = (value: number, med: number, lo = 0.7, hi = 1.5) => clamp(med > 0 ? value / med : 1, lo, hi);

export function buildKitProfile(hero: Hero, roster: Hero[]): KitProfile {
  const all = roster.map(heroNumbers);
  const me = heroNumbers(hero);
  const med = {
    bps: median(all.map((x) => x.bps)),
    clipSeconds: median(all.map((x) => x.clipSeconds)),
    gunGrowth: median(all.map((x) => x.gunGrowth)),
    spiritGrowth: median(all.map((x) => x.spiritGrowth)),
    spiritScaling: median(all.map((x) => x.spiritScaling)),
    durationProps: median(all.map((x) => x.durationProps)),
    rangeProps: median(all.map((x) => x.rangeProps)),
    avgCooldown: median(all.map((x) => x.avgCooldown)),
  };

  const onHitAbilities = me.abilities.filter((a) => a.onHit);
  const onHit = onHitAbilities.length > 0 ? 1 : 0;
  const onHitSpirit = onHitAbilities.some((a) => a.spiritScaling > 0) ? 1 : 0;
  const fireRateIndex = rel(me.bps, med.bps, 0.5, 2);

  const mult: Record<KitKey, number> = {
    // gun damage growth per level (relative to base damage) vs. roster
    weaponDamage: clamp(0.5 + 0.5 * rel(me.gunGrowth, med.gunGrowth), 0.8, 1.3),
    // fire rate: on-hit abilities proc more often; fast guns gain more absolute procs
    fireRate: clamp(1 + 0.35 * onHit + 0.25 * (fireRateIndex - 1), 0.8, 1.7),
    // ammo: short magazines (in seconds of firing) and on-hit kits value uptime
    ammo: clamp(1 + 0.25 * onHit + 0.3 * (1 / rel(me.clipSeconds, med.clipSeconds) - 1), 0.8, 1.6),
    // spirit power: ability spirit coefficients and spirit gained per level vs. roster
    spiritPower: clamp(0.6 * rel(me.spiritScaling, med.spiritScaling) + 0.4 * rel(me.spiritGrowth, med.spiritGrowth), 0.75, 1.45),
    duration: clamp(0.4 + 0.6 * rel(me.durationProps, med.durationProps, 0.3, 2), 0.6, 1.5),
    range: clamp(0.4 + 0.6 * rel(me.rangeProps, med.rangeProps, 0.3, 2), 0.6, 1.5),
    cooldown: clamp(0.5 + 0.5 * rel(me.avgCooldown, med.avgCooldown), 0.8, 1.3),
    charges: me.charges > 0 ? 1.3 : 0.6,
  };

  const notes: string[] = [];
  const pct = (m: number) => `${m >= 1 ? '+' : ''}${Math.round((m - 1) * 100)}%`;
  for (const a of onHitAbilities) {
    notes.push(
      a.spiritScaling > 0
        ? `${a.name} builds up from weapon hits and scales with spirit (x${a.spiritScaling.toFixed(2)}): fire rate and ammo are valued ${pct(mult.fireRate)} / ${pct(mult.ammo)}, and count for spirit builds too.`
        : `${a.name} is fed by weapon hits: fire rate valued ${pct(mult.fireRate)}.`,
    );
  }
  notes.push(
    `Abilities scale with spirit by a total of x${me.spiritScaling.toFixed(2)} (roster median x${med.spiritScaling.toFixed(2)}); +${me.spiritGrowth} spirit per level: spirit power valued ${pct(mult.spiritPower)}.`,
  );
  notes.push(
    `Gun: ${me.bps.toFixed(1)} bullets/s (median ${med.bps.toFixed(1)}), ${(me.gunGrowth * 100).toFixed(1)}% bullet damage per level (median ${(med.gunGrowth * 100).toFixed(1)}%): weapon damage valued ${pct(mult.weaponDamage)}.`,
  );
  if (me.durationProps > 0) notes.push(`${me.durationProps} duration-scaled ability effects: duration valued ${pct(mult.duration)}.`);

  return { heroId: hero.id, abilities: me.abilities, mult, onHitSpirit, fireRateIndex, notes };
}
