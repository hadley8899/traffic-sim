import { Award, Building2, CalendarDays, CarTaxiFront, Lock } from "lucide-react";
import { useMemo, useState } from "react";
import { BADGES } from "../model/badges";
import { record, townPoints } from "../model/storage";
import { today } from "../sim/boom";
import { bestBoom, BoomStart } from "./BoomTown";
import { Challenges } from "./Challenges";
import { Dialog } from "./Dialogs";
import { Scores } from "./Scores";
import { useGame } from "./useGame";

/** Every game there is to play. */
export function Play({ onClose }: { onClose: () => void }) {
  const game = useGame();
  const saved = useMemo(() => (game.boom && !game.boom.over ? null : game.savedBoom()?.boom), [game]);
  const go = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const best = bestBoom();
  const day = bestBoom(today());
  const fares = record("taxi");
  const [setup, setSetup] = useState(false);
  if (setup) return <BoomStart onClose={() => setSetup(false)} onStart={onClose} />;
  return (
    <Dialog title="Play" onClose={onClose}>
      <div className="games">
        <button onClick={best || townPoints() ? () => setSetup(true) : go(() => game.startBoom())}>
          <Building2 size={34} />
          <b>Boom Town</b>
          <span>A town that never stops growing. Join up every new place before they lose patience.</span>
          <small>{best ? `Best: ${best} trips` : "Start here"}</small>
        </button>
        <button onClick={go(() => game.startBoom(true))}>
          <CalendarDays size={34} />
          <b>Today's town</b>
          <span>One town a day, the same for everybody. Compare scores with a friend.</span>
          <small>{day ? `Today: ${day} trips` : "Not played yet"}</small>
        </button>
        <button onClick={go(() => game.startTaxi())}>
          <CarTaxiFront size={34} />
          <b>Taxi</b>
          <span>Drive a taxi round your own map. Collect people, beat the clock and earn tips.</span>
          <small>{fares ? `Best: £${fares}` : "Mind the lights"}</small>
        </button>
      </div>
      {saved && (
        <button className="button main" onClick={go(() => game.resumeBoom())}>
          Carry on with {saved.daily ? "today's town" : "your town"}: week {saved.week}, {saved.trips} trips
        </button>
      )}
      <Scores day={today()} />
      <h3>Challenges</h3>
      <Challenges onClose={onClose} />
      <h3>
        Badges <small>{game.badges.length} of {BADGES.length}</small>
      </h3>
      <ul className="badges">
        {BADGES.map((b) => {
          const won = game.badges.includes(b.id);
          return (
            <li key={b.id} data-won={won}>
              {won ? <Award size={24} aria-label="Won" /> : <Lock size={20} aria-label="Not won yet" />}
              <span>
                <b>{b.name}</b>
                <small>{b.about}</small>
              </span>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
