import { useState } from "react";
import { useGame } from "./useGame";

const W = 188;
const H = 46;

/** Flow over the last ten minutes, with a mark wherever the roads were changed. */
export function Chart() {
  const game = useGame();
  const [at, setAt] = useState<number | null>(null);
  const { history } = game;
  if (history.length < 4) return null;
  // Starts filling from the left, then scrolls.
  const span = Math.max(24, history.length - 1);
  const x = (i: number) => (i / span) * W;
  const y = (flow: number) => H - 3 - (flow / 100) * (H - 6);
  const line = history.map((m, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(m.flow).toFixed(1)}`).join("");
  const seen = at !== null && history[at] ? at : null;
  const point = seen === null ? null : history[seen];
  const ago = seen === null ? 0 : (history.length - 1 - seen) * 5;
  const when = ago === 0 ? "Now" : ago < 60 ? `${ago}s ago` : `${Math.floor(ago / 60)}m ${ago % 60}s ago`;
  return (
    <figure className="chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Flow over time. It was ${history[0].flow}% and is now ${history[history.length - 1].flow}%.`}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt(Math.max(0, Math.min(history.length - 1, Math.round(((e.clientX - box.left) / box.width) * span))));
        }}
        onPointerLeave={() => setAt(null)}
      >
        {[0, 50, 100].map((v) => (
          <path key={v} d={`M0 ${y(v)}H${W}`} className="grid" />
        ))}
        {history.map((m, i) => m.edit && <path key={i} d={`M${x(i)} 0V${H}`} className="edit" />)}
        <path d={line} className="line" />
        {point && (
          <>
            <path d={`M${x(seen!)} 0V${H}`} className="cross" />
            <circle cx={x(seen!)} cy={y(point.flow)} r="4" className="dot" />
          </>
        )}
      </svg>
      <figcaption>{point ? `${when}: ${point.flow}% flow, ${point.trips} trips a minute${point.edit ? ". You changed the roads" : ""}` : history.some((m) => m.edit) ? "Dashes show when you changed the roads" : "Flow over time"}</figcaption>
    </figure>
  );
}
