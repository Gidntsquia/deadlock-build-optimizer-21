import type { ReactNode } from 'react';

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

/**
 * Renders tooltip text from the assets API. The source is HTML with inline SVG icons;
 * icons are dropped, <br> becomes a line break, highlighted spans become <strong>, and
 * every other tag is removed. No raw HTML is injected.
 */
export function RichText({ html }: { html: string | null | undefined }) {
  if (!html) return null;
  const cleaned = html.replace(/<svg[\s\S]*?<\/svg>/gi, '').replace(/<img[^>]*>/gi, '');
  const parts = cleaned.split(/(<[^>]+>)/);
  const out: ReactNode[] = [];
  const stack: boolean[] = [];
  let key = 0;
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('<')) {
      if (/^<br/i.test(part)) out.push(<br key={key++} />);
      else if (/^<span/i.test(part)) stack.push(/highlight|inline-attribute/i.test(part));
      else if (/^<\/span/i.test(part)) stack.pop();
      continue;
    }
    const text = part.replace(/&[a-z#0-9]+;/gi, (m) => ENTITIES[m] ?? m).replace(/\s+/g, ' ');
    if (!text.trim() && !out.length) continue;
    out.push(stack.some(Boolean) ? <strong key={key++}>{text}</strong> : <span key={key++}>{text}</span>);
  }
  return <>{out}</>;
}
