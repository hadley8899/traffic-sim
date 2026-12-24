import { CloudRain, CloudSun, Moon, Snowflake, Sun, SunMoon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Choice, Slider, Switch } from "./bits";
import { useGame, useTicking } from "./useGame";

const clock = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.floor((h % 1) * 60)).padStart(2, "0")}`;

/** Weather, time of day, ambulances and sound. */
export function Sky() {
  const game = useGame();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useTicking(game.days ? 500 : 60000);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const { days, night } = game;
  const { weather } = game.sim;
  const fixed = !!game.rules || !!game.boom;
  const Icon = weather === "rain" ? CloudRain : weather === "snow" ? Snowflake : game.dark > 0.5 ? Moon : fixed || !days ? Sun : CloudSun;
  return (
    <div className="sky" ref={box}>
      <button className={days && !fixed ? "icon timed" : "icon"} aria-label="Weather, time and sound" title="Weather, time and sound" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon size={18} /> {days && !fixed && clock(game.sim.clock)}
      </button>
      {open && (
        <div className="card pop">
          <Choice<"day" | "night" | "days">
            label="Time of day"
            value={days && !fixed ? "days" : night ? "night" : "day"}
            options={[
              { id: "day", name: "Day", icon: <Sun size={18} /> },
              { id: "night", name: "Night", icon: <Moon size={18} /> },
              ...(fixed ? [] : [{ id: "days" as const, name: "Real days", icon: <SunMoon size={18} /> }]),
            ]}
            onChange={(v) => game.sky({ night: v === "night", days: v === "days" })}
          />
          {fixed ? (
            <p>{game.boom ? "The weather looks after itself in Boom Town." : "Weather and rush hours are off in challenges, so that everyone gets the same traffic."}</p>
          ) : (
            <>
              {days && (
                <>
                  <Slider label="Time" value={Math.round(game.sim.clock * 4) / 4} min={0} max={23.75} step={0.25} show={clock(game.sim.clock)} onChange={(v) => { game.sim.clock = v; game.changed(); }} />
                  <p>Quiet nights, with a rush hour morning and evening. A day takes 24 minutes, or 6 at 4×.</p>
                </>
              )}
              <Choice
                label="Weather"
                value={weather}
                options={[
                  { id: "dry", name: "Dry", icon: <Sun size={18} /> },
                  { id: "rain", name: "Rain", icon: <CloudRain size={18} /> },
                  { id: "snow", name: "Snow", icon: <Snowflake size={18} /> },
                ]}
                onChange={(v) => game.sky({ weather: v })}
              />
              {weather !== "dry" && <p>{weather === "rain" ? "Drivers slow down a little and leave more room." : "Everyone crawls, with big gaps between cars."}</p>}
              <Switch label="Ambulances" hint="One every minute or two. Traffic pulls over for it" on={game.emergencies} onChange={(v) => game.sky({ emergencies: v })} />
            </>
          )}
          <Switch label="Sound" on={!game.sound.quiet} onChange={(v) => { game.sound.setQuiet(!v); game.changed(); }} />
        </div>
      )}
    </div>
  );
}
