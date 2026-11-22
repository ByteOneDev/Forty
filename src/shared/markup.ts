// Tiny inline markup for course texts: `code`, **bold**, [[term]] and [[label|term]].
// Never HTML: the renderer turns nodes into React text, <code> and <strong> only.

export type InlineNode =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'bold'; v: string }
  | { t: 'term'; label: string; key: string };

const MARKERS: { open: string; close: string }[] = [
  { open: '`', close: '`' },
  { open: '**', close: '**' },
  { open: '[[', close: ']]' },
];

export function parseInline(text: string): InlineNode[] {
  const out: InlineNode[] = [];
  const pushText = (v: string) => {
    if (!v) return;
    const last = out[out.length - 1];
    if (last?.t === 'text') last.v += v;
    else out.push({ t: 'text', v });
  };
  let i = 0;
  let plain = '';
  while (i < text.length) {
    const m = MARKERS.find((mk) => text.startsWith(mk.open, i));
    const end = m ? text.indexOf(m.close, i + m.open.length) : -1;
    if (!m || end < 0 || end === i + m.open.length) {
      plain += text[i];
      i += 1;
      continue;
    }
    pushText(plain);
    plain = '';
    const inner = text.slice(i + m.open.length, end);
    if (m.open === '`') out.push({ t: 'code', v: inner });
    else if (m.open === '**') out.push({ t: 'bold', v: inner });
    else {
      const bar = inner.indexOf('|');
      const label = bar < 0 ? inner : inner.slice(0, bar);
      const key = (bar < 0 ? inner : inner.slice(bar + 1)).toLowerCase();
      out.push({ t: 'term', label, key });
    }
    i = end + m.close.length;
  }
  pushText(plain);
  return out;
}

export function glossaryTerms(text: string): string[] {
  return parseInline(text).flatMap((n) => (n.t === 'term' ? [n.key] : []));
}
