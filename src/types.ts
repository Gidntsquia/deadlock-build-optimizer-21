// Shapes of the JSON snapshots written by scripts/fetch-data.mjs, and of generator output.

export type SlotType = 'weapon' | 'vitality' | 'spirit';

export interface PropertyScale {
  stat?: string;
  amount?: number;
  fn?: string;
  stats?: string[];
}

export interface ItemProperty {
  value: string | number | null;
  label?: string;
  prefix?: string;
  postfix?: string;
  provided_property_type?: string;
  usage_flags?: string[];
  css_class?: string;
  negative_attribute?: boolean;
  scale?: PropertyScale;
}

export interface TooltipAttribute {
  loc_string?: string | null;
  properties?: string[] | null;
  elevated_properties?: string[] | null;
  important_properties?: string[] | null;
  important_properties_with_icon?: { name: string; localized_name?: string }[] | null;
}

export interface TooltipSection {
  section_type?: string | null;
  section_attributes?: TooltipAttribute[] | null;
}

export interface Item {
  id: number;
  class_name: string;
  name: string;
  cost: number;
  item_tier: number;
  item_slot_type: SlotType;
  shopable: boolean;
  disabled: boolean;
  is_active_item: boolean;
  activation: string;
  description: string | null;
  component_items: string[];
  tooltip_sections: TooltipSection[];
  properties: Record<string, ItemProperty>;
  image: string;
  image_remote: string | null;
}

export interface Ability {
  id: number;
  class_name: string;
  name: string;
  ability_type: string | null;
  description: string | null;
  behaviours: string[];
  properties: Record<string, ItemProperty>;
  upgrades: { property_upgrades: { name: string; bonus: string | number; scale_stat_filter: string | null; upgrade_type: string | null }[] }[];
  upgrade_descriptions: (string | null)[];
  image: string;
  image_remote: string | null;
}

export interface CostBonus {
  gold_threshold: number;
  bonus: number;
}

export interface Hero {
  id: number;
  class_name: string;
  name: string;
  hero_type: string | null;
  tags: string[];
  gun_tag: string | null;
  complexity: number | null;
  starting_stats: Record<string, number | null>;
  level_up: Record<string, number>;
  cost_bonuses: Partial<Record<SlotType, CostBonus[]>>;
  weapon: {
    bullet_damage: number | null;
    bullets: number | null;
    clip_size: number | null;
    cycle_time: number | null;
    shots_per_second: number | null;
    bullets_per_second: number | null;
    damage_per_second: number | null;
    reload_duration: number | null;
    damage_falloff_start_range: number | null;
    damage_falloff_end_range: number | null;
  };
  abilities: Ability[];
  image: string;
  image_remote: string | null;
}

export interface ItemStat {
  item_id: number;
  wins: number;
  losses: number;
  matches: number;
  players: number;
  avg_buy_time_s: number;
  avg_buy_time_relative: number;
  sold: number;
}

export interface AbilityOrderRow {
  abilities: number[];
  wins: number;
  losses: number;
  matches: number;
}

/** [item_a, item_b, wins, matches] with item_a < item_b */
export type ItemPair = [number, number, number, number];

export interface HeroAnalytics {
  hero_id: number;
  itemStats: ItemStat[];
  itemStatsHighRank: ItemStat[];
  abilityOrders: AbilityOrderRow[];
  itemPairs: ItemPair[];
}

export interface Meta {
  fetched_at: string;
  api: string;
  analytics_window: string;
  high_rank_min_average_badge: number;
  counts: Record<string, number>;
}

// ---------- generator output ----------

export type Phase = 'early' | 'mid' | 'late';
export type ArchetypeId = 'gun' | 'spirit';

export interface ScoreBreakdown {
  winRate: number;
  usage: number;
  statValue: number;
  kitSynergy: number;
  slotFit: number;
  effects: number;
  threshold: number;
  phaseFit: number;
  pairing: number;
}

export interface BuildItem {
  itemId: number;
  name: string;
  phase: Phase;
  order: number;
  tier: number;
  slot: SlotType;
  cost: number;
  /** souls actually paid: cost minus the component already owned */
  paid: number;
  runningTotal: number;
  isActive: boolean;
  /** item id of an owned component this purchase upgrades (frees no new slot) */
  upgradesFrom: number | null;
  /** early item to sell once all 12 slots are full */
  sellLater: boolean;
  score: number;
  breakdown: ScoreBreakdown;
  winRate: number;
  usageShare: number;
  avgBuyTimeS: number;
  notes: string[];
}

export interface AbilityStep {
  step: number;
  abilityId: number;
  name: string;
  kind: 'unlock' | 'upgrade';
  /** 0 = unlock, 1..3 = upgrade tier */
  tier: number;
  apCost: number;
  /** share of matching players in the snapshot that took this step (0..1), null when filled by fallback */
  support: number | null;
}

export interface AbilityPlan {
  steps: AbilityStep[];
  unlockOrder: number[];
  maxOrder: number[];
}

export interface Build {
  id: ArchetypeId;
  name: string;
  subtitle: string;
  description: string;
  items: BuildItem[];
  totalSouls: number;
  abilityPlan: AbilityPlan;
  kitNotes: string[];
}
