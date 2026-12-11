// Every number the scoring function uses lives here. The nine score weights and the
// archetype category / slot-fit numbers were later adjusted by hand from a tuning search
// (see README, "Tuning"); the code in this folder still reads aggregate data only.

import type { ArchetypeId, Phase, ScoreBreakdown, SlotType } from '../types';

/** Weights of the nine score terms. They sum to 1; each term is normalised to 0..1. */
export const WEIGHTS: ScoreBreakdown = {
  winRate: 0.089,
  usage: 0.297,
  statValue: 0.04,
  kitSynergy: 0.105,
  slotFit: 0.065,
  effects: 0.105,
  threshold: 0.089,
  phaseFit: 0.065,
  pairing: 0.145,
};

/** Shrinkage strengths (pseudo-matches) for small samples. */
export const SHRINK = {
  /** high-rank win rate is pulled toward the all-rank win rate of the same item */
  highRankWinRate: 400,
  /** pair win rate is pulled toward the mean of the two items' own win rates */
  pairWinRate: 200,
};

/** A win-rate lift of this much over the same-tier average maps to a full score. */
export const WIN_RATE_FULL_LIFT = 0.04;
/** Pair win-rate lift (pair vs. mean of the two items) that maps to a full score. */
export const PAIR_FULL_LIFT = 0.03;

export interface PhaseRule {
  picks: number;
  tiers: number[];
  /** soul budget for this phase's purchases */
  budget: number;
  /** typical buy-time window in seconds, used for the phase-fit term */
  window: [number, number];
  /** slots that must appear at least this often in the phase */
  minSlots: Partial<Record<SlotType, number>>;
}

export const PHASES: Record<Phase, PhaseRule> = {
  early: { picks: 5, tiers: [1, 2], budget: 5600, window: [0, 540], minSlots: {} },
  mid: { picks: 5, tiers: [2, 3], budget: 14400, window: [540, 1320], minSlots: { vitality: 1 } },
  late: { picks: 6, tiers: [3, 4], budget: 32000, window: [1320, 3600], minSlots: { vitality: 1 } },
};
export const PHASE_ORDER: Phase[] = ['early', 'mid', 'late'];
/** Seconds outside the window over which phase fit falls to 0. */
export const PHASE_FALLOFF_S = 420;

export const ITEM_SLOTS = 12;
export const MAX_ACTIVES = 4;
/** Minimum number of purchases from the archetype's own slot, and of vitality, per build. */
export const MIN_PRIMARY_ITEMS = 6;
export const MIN_VITALITY_ITEMS = 3;

export type StatCategory = 'gun' | 'spirit' | 'tank' | 'utility';
export type KitKey = 'weaponDamage' | 'fireRate' | 'ammo' | 'spiritPower' | 'duration' | 'range' | 'cooldown' | 'charges';

export interface StatPrice {
  /** soul value of one unit of the stat (reference prices from tier-1/2 shop items) */
  souls: number;
  category: StatCategory;
  /** which hero-kit multiplier applies, if any */
  kit?: KitKey;
  /** the stat is a debuff on enemies stored as a negative number: use its magnitude */
  abs?: boolean;
}

/** Soul value per stat point, keyed by the assets API `provided_property_type`. */
export const STAT_PRICES: Record<string, StatPrice> = {
  MODIFIER_VALUE_WEAPON_DAMAGE_INCREASE: { souls: 60, category: 'gun', kit: 'weaponDamage' },
  MODIFIER_VALUE_FIRE_RATE: { souls: 70, category: 'gun', kit: 'fireRate' },
  MODIFIER_VALUE_AMMO_CLIP_SIZE_PERCENT: { souls: 12, category: 'gun', kit: 'ammo' },
  MODIFIER_VALUE_AMMO_CLIP_SIZE: { souls: 30, category: 'gun', kit: 'ammo' },
  MODIFIER_VALUE_BONUS_BULLET_SPEED_PERCENT: { souls: 4, category: 'gun' },
  MODIFIER_VALUE_BULLET_LIFESTEAL: { souls: 45, category: 'gun' },
  MODIFIER_VALUE_CLOSE_RANGE_WEAPON_DAMAGE_INCREASE: { souls: 30, category: 'gun', kit: 'weaponDamage' },
  MODIFIER_VALUE_LONG_RANGE_BULLET_DAMAGE_INCREASE: { souls: 25, category: 'gun', kit: 'weaponDamage' },
  MODIFIER_VALUE_WEAPON_DAMAGE_TO_NPC_INCREASE: { souls: 8, category: 'gun' },
  MODIFIER_VALUE_MELEE_DAMAGE_INCREASE: { souls: 15, category: 'gun' },
  MODIFIER_VALUE_BULLET_AND_MELEE_RESIST_REDUCTION: { souls: 90, category: 'gun', abs: true },
  MODIFIER_VALUE_RELOAD_SPEED: { souls: 15, category: 'gun' },

  MODIFIER_VALUE_TECH_POWER: { souls: 70, category: 'spirit', kit: 'spiritPower' },
  MODIFIER_VALUE_TECH_POWER_PERCENT: { souls: 250, category: 'spirit', kit: 'spiritPower' },
  MODIFIER_VALUE_TECH_RANGE_PERCENT: { souls: 20, category: 'spirit', kit: 'range' },
  MODIFIER_VALUE_TECH_RADIUS_PERCENT: { souls: 15, category: 'spirit', kit: 'range' },
  MODIFIER_VALUE_BONUS_ABILITY_DURATION_PERCENTAGE: { souls: 45, category: 'spirit', kit: 'duration' },
  MODIFIER_VALUE_COOLDOWN_REDUCTION_PERCENTAGE: { souls: 90, category: 'spirit', kit: 'cooldown' },
  MODIFIER_VALUE_ULTIMATE_COOLDOWN_REDUCTION_PERCENTAGE: { souls: 40, category: 'spirit', kit: 'cooldown' },
  MODIFIER_VALUE_COOLDOWN_BETWEEN_CHARGE_REDUCTION_PERCENTAGE: { souls: 15, category: 'spirit', kit: 'charges' },
  MODIFIER_VALUE_BONUS_ABILITY_CHARGES: { souls: 500, category: 'spirit', kit: 'charges' },
  MODIFIER_VALUE_TECH_LIFESTEAL: { souls: 45, category: 'spirit' },
  MODIFIER_VALUE_TECH_RESIST_REDUCTION: { souls: 110, category: 'spirit', abs: true },
  MODIFIER_VALUE_TECH_DAMAGE_MULTIPLIER: { souls: 60, category: 'spirit', kit: 'spiritPower' },
  MODIFIER_VALUE_ITEM_COOLDOWN_REDUCTION_PERCENTAGE: { souls: 20, category: 'utility' },

  MODIFIER_VALUE_HEALTH_MAX: { souls: 4.5, category: 'tank' },
  MODIFIER_VALUE_BARRIER_HEALTH: { souls: 2.5, category: 'tank' },
  MODIFIER_VALUE_BASE_HEALTH_PERCENT: { souls: 100, category: 'tank' },
  MODIFIER_VALUE_HEALTH_MAX_PERCENT: { souls: 100, category: 'tank' },
  MODIFIER_VALUE_OUT_OF_COMBAT_HEALTH_REGEN: { souls: 150, category: 'tank' },
  MODIFIER_VALUE_HEALTH_REGEN_PER_SECOND: { souls: 220, category: 'tank' },
  MODIFIER_VALUE_BULLET_ARMOR_DAMAGE_RESIST: { souls: 75, category: 'tank' },
  MODIFIER_VALUE_TECH_RESIST: { souls: 75, category: 'tank' },
  MODIFIER_VALUE_MELEE_RESIST: { souls: 15, category: 'tank' },
  MODIFIER_VALUE_STATUS_RESISTANCE: { souls: 25, category: 'tank' },

  MODIFIER_VALUE_STAMINA: { souls: 500, category: 'utility' },
  MODIFIER_VALUE_STAMINA_REGEN_PER_SECOND_PERCENTAGE: { souls: 15, category: 'utility' },
  MODIFIER_VALUE_MOVEMENT_SLOW_RESISTANCE: { souls: 10, category: 'utility' },
  MODIFIER_VALUE_MOVEMENT_SPEED_SLOW_PERCENT: { souls: 20, category: 'utility', abs: true },
  MODIFIER_VALUE_FIRE_RATE_SLOW: { souls: 20, category: 'utility', abs: true },
  MODIFIER_VALUE_HEAL_AMP_RECEIVE_PERCENT: { souls: 15, category: 'utility', abs: true },
  MODIFIER_VALUE_HEAL_AMP_CAST_PERCENT: { souls: 15, category: 'utility' },
};

/** Stats flagged `ConditionallyApplied` (need a trigger or an active) count for this much. */
export const CONDITIONAL_FACTOR = 0.5;

export interface Archetype {
  id: ArchetypeId;
  name: string;
  primarySlot: SlotType;
  /** how much each stat category is worth to this archetype */
  categoryWeights: Record<StatCategory, number>;
  /** slot-fit term per shop slot */
  slotFit: Record<SlotType, number>;
  /** how much each slot's investment-threshold bonus is worth */
  thresholdWeights: Record<SlotType, number>;
}

export const ARCHETYPES: Record<ArchetypeId, Archetype> = {
  gun: {
    id: 'gun',
    name: 'Gun',
    primarySlot: 'weapon',
    categoryWeights: { gun: 1, spirit: 0.52, tank: 0.58, utility: 0.56 },
    slotFit: { weapon: 1, vitality: 0.49, spirit: 0.36 },
    thresholdWeights: { weapon: 1, vitality: 0.6, spirit: 0.35 },
  },
  spirit: {
    id: 'spirit',
    name: 'Spirit',
    primarySlot: 'spirit',
    categoryWeights: { gun: 0.52, spirit: 1, tank: 0.58, utility: 0.56 },
    slotFit: { weapon: 0.36, vitality: 0.49, spirit: 1 },
    thresholdWeights: { weapon: 0.35, vitality: 0.6, spirit: 1 },
  },
};
export const ARCHETYPE_ORDER: ArchetypeId[] = ['gun', 'spirit'];

/** Soul value of one point of each slot's investment bonus (weapon %, vitality %, spirit power). */
export const THRESHOLD_SOULS_PER_POINT: Record<SlotType, number> = { weapon: 60, vitality: 40, spirit: 70 };
/** Threshold value per soul spent that maps to a full score. */
export const THRESHOLD_FULL_VALUE_PER_SOUL = 1.2;

/** How strongly an ability's fit with the archetype tilts the ability order (0 = pure data). */
export const ABILITY_AFFINITY_TILT = 0.2;
export const ABILITY_STEPS = 16;
export const ABILITY_POINT_COSTS = [0, 1, 2, 5];
