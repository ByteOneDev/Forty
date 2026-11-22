/** Forty's logo (variant C1 « Escalier »): a pixel F followed by a terminal cursor. */
export const MARK_PIXELS: { x: number; y: number; s: number }[] = [
  { x: 6, y: 6, s: 6 }, // half pixel: the stair in the first corner
  { x: 15, y: 0, s: 12 }, { x: 30, y: 0, s: 12 }, { x: 45, y: 0, s: 12 }, { x: 60, y: 0, s: 12 },
  { x: 0, y: 15, s: 12 }, { x: 0, y: 30, s: 12 },
  { x: 0, y: 45, s: 12 }, { x: 15, y: 45, s: 12 }, { x: 30, y: 45, s: 12 }, { x: 45, y: 45, s: 12 },
  { x: 60, y: 45, s: 6 }, // half pixel: the stair after the middle bar
  { x: 0, y: 60, s: 12 }, { x: 0, y: 75, s: 12 }, { x: 0, y: 90, s: 12 },
];
export const MARK_CURSOR = { x: 80, y: 75, w: 12, h: 27 };

export function FortyMark({ size = 22 }: { size?: number }) {
  return (
    <svg role="img" aria-label="Forty" viewBox="0 0 92 102" height={size} width={Math.round((size * 92) / 102)}>
      {MARK_PIXELS.map((p) => (
        <rect key={`${p.x}-${p.y}`} className="forty-px" x={p.x} y={p.y} width={p.s} height={p.s} fill="var(--text)" />
      ))}
      <rect className="forty-cursor" x={MARK_CURSOR.x} y={MARK_CURSOR.y} width={MARK_CURSOR.w} height={MARK_CURSOR.h} fill="var(--accent)" />
    </svg>
  );
}
