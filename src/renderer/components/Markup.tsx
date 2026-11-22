import { Fragment, useId, useState } from 'react';
import { parseInline } from '@shared/markup';

function Term({ label, definition }: { label: string; definition: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="term-wrap">
      <button
        type="button" className="term" aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
      >
        {label}
      </button>
      {open && <span role="tooltip" id={id} className="term-tip">{definition}</span>}
    </span>
  );
}

/** Course text: `code`, **bold** and [[glossary words]]. Never rendered as HTML. */
export function Markup({ text, glossary }: { text: string; glossary: Record<string, string> }) {
  return (
    <>
      {parseInline(text).map((n, i) => {
        if (n.t === 'code') return <code key={i}>{n.v}</code>;
        if (n.t === 'bold') return <strong key={i}>{n.v}</strong>;
        if (n.t === 'term') return <Term key={i} label={n.label} definition={glossary[n.key] ?? ''} />;
        return <Fragment key={i}>{n.v}</Fragment>;
      })}
    </>
  );
}
