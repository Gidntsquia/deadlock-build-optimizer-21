import type { ItemProperty } from './types';

export const souls = (n: number) => Math.round(n).toLocaleString('en-US');
export const pct = (x: number, digits = 0) => `${(x * 100).toFixed(digits)}%`;
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "+30% Max Ammo" from an assets-API property. Returns null for empty / zero lines. */
export function statLine(p: ItemProperty | undefined): { value: string; label: string; negative: boolean } | null {
  if (!p || !p.label) return null;
  const raw = String(p.value ?? '').trim();
  const n = parseFloat(raw);
  if (raw === '' || !Number.isFinite(n) || n === 0) return null;
  const numeric = /^-?\d+(\.\d+)?$/.test(raw);
  let text = numeric ? String(Math.round(n * 100) / 100) : raw;
  const postfix = p.postfix ?? '';
  if (postfix && !(!numeric && raw.endsWith(postfix.trim()))) text += postfix;
  let prefix = p.prefix ?? '';
  if (prefix === '{s:sign}') prefix = n > 0 ? '+' : '';
  if (prefix === '-' && n < 0) prefix = '';
  if (prefix === '+' && n < 0) prefix = '';
  return { value: `${prefix}${text}`, label: p.label, negative: p.negative_attribute === true };
}
