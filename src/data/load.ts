// Snapshot loading for the browser. Every request goes to the local ./data folder that
// `npm run fetch-data` wrote; the app never calls the network API.
import type { Hero, HeroAnalytics, Item, Meta } from '../types';

export const dataUrl = (rel: string) => `${import.meta.env.BASE_URL}data/${rel}`;

export async function loadJson<T>(rel: string): Promise<T> {
  const res = await fetch(dataUrl(rel));
  if (!res.ok) throw new Error(`Missing snapshot ${rel} (HTTP ${res.status}). Run "npm run fetch-data" first.`);
  return (await res.json()) as T;
}

export interface Catalog {
  items: Item[];
  heroes: Hero[];
  meta: Meta;
}

export async function loadCatalog(): Promise<Catalog> {
  const [items, heroes, meta] = await Promise.all([loadJson<Item[]>('items.json'), loadJson<Hero[]>('heroes.json'), loadJson<Meta>('meta.json')]);
  return { items, heroes, meta };
}

export const loadHeroAnalytics = (heroId: number) => loadJson<HeroAnalytics>(`analytics/hero-${heroId}.json`);
