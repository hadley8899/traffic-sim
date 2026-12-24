import { LANE, ROAD_TYPES, roadHalfWidth, type RoadTypeId } from "../model/types";

/** A little picture of the road from above, so the types can be told apart at a glance. */
export function RoadIcon({ type }: { type: RoadTypeId }) {
  const t = ROAD_TYPES[type];
  const half = roadHalfWidth(t);
  if (type === "rail")
    return (
      <svg viewBox="-17 -12 34 24" className="road-icon" aria-hidden>
        <rect x={-5} y={-12} width={10} height={24} fill="#a39c90" />
        {[-10, -6, -2, 2, 6, 10].map((y) => (
          <rect key={y} x={-4} y={y - 0.8} width={8} height={1.6} fill="#5d4c3e" />
        ))}
        <path d="M-2.2-12V12M2.2-12V12" stroke="#e7eaec" strokeWidth="1.1" />
      </svg>
    );
  const lines: number[] = [];
  const base = t.back ? t.median / 2 : (-t.fwd * LANE) / 2;
  for (let i = 1; i < t.fwd; i++) lines.push(base + i * LANE);
  for (let i = 1; i < t.back; i++) lines.push(-base - i * LANE);
  return (
    <svg viewBox="-17 -12 34 24" className="road-icon" aria-hidden>
      <rect x={-half} y={-12} width={half * 2} height={24} fill="#4b4f57" />
      {t.median > 0 && <rect x={-t.median / 2} y={-12} width={t.median} height={24} fill="#87aa62" />}
      {t.back > 0 && !t.median && <path d="M0-12V12" stroke="#fff" strokeWidth="0.8" />}
      {lines.map((x) => (
        <path key={x} d={`M${x}-12V12`} stroke="#fff" strokeWidth="0.6" strokeDasharray="3 3" />
      ))}
      {!t.back && Array.from({ length: t.fwd }, (_, i) => <path key={i} d={`M${base + (i + 0.5) * LANE} 6v-9m-1.3 2.2 1.3-2.2 1.3 2.2`} stroke="#ffd23f" strokeWidth="0.9" fill="none" />)}
    </svg>
  );
}
