import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CornerUpLeft, CornerUpRight, MapPin, Undo2, X } from "lucide-react";
import type { ReactNode } from "react";
import { LIMIT, pointsOf } from "../app/game";
import { MPH } from "../model/types";
import { KERB, type Way } from "../sim/taxi";
import { Dialog } from "./Dialogs";
import { useGame, useTicking } from "./useGame";

const TURNS: Record<Way["turn"], ReactNode> = {
  left: <CornerUpLeft size={30} />, right: <CornerUpRight size={30} />, on: <ArrowUp size={30} />, back: <Undo2 size={30} />, stop: <MapPin size={30} />,
};
const SAY: Record<Way["turn"], string> = { left: "Left", right: "Right", on: "Straight on", back: "Turn round", stop: "Stop" };
const near = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);

/** The speed, the licence and the pedals. */
export function Drive() {
  const game = useGame();
  useTicking(100);
  const { ride } = game;
  if (!ride) return null;
  const { car, turn } = ride.wheel;
  const link = car.seg.link ?? car.link;
  const limit = link.road.mph ?? link.type.mph;
  const mph = Math.round(car.v / MPH);
  const points = pointsOf(ride.wheel);
  const pedal = (go: number, label: string, icon: ReactNode) => (
    <button className={go > 0 ? "pedal go" : "pedal"} aria-label={label} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); game.pedal(go); }} onPointerUp={() => game.pedal(0)} onPointerCancel={() => game.pedal(0)} onContextMenu={(e) => e.preventDefault()}>
      {icon}
    </button>
  );
  const { taxi, way } = game;
  return (
    <section className="drive" aria-label="You are driving">
      {taxi && (
        <div className="card fare">
          <p className="clock" data-low={taxi.clock < 15}>
            <b>{Math.ceil(taxi.clock)}</b> seconds
          </p>
          <p className="earned">
            <b>£{taxi.money}</b>
          </p>
          {taxi.fare && way && (
            <p className="go-to">
              {TURNS[way.turn]}
              <span>
                <b>{way.turn === "stop" ? (way.until < KERB ? "Stop here!" : `Stop in ${near(way.until)}`) : `${SAY[way.turn]} in ${near(way.until)}`}</b>
                <small>
                  {taxi.fare.aboard ? `Taking ${taxi.fare.name}` : `Collecting ${taxi.fare.name}`}, {near(way.metres)} to go
                </small>
              </span>
            </p>
          )}
        </div>
      )}
      <div className="card dash">
        <span className="limit" aria-label={`Speed limit ${limit}`}>{limit}</span>
        <p>
          <b data-over={mph > limit + 2}>{mph}</b> mph
        </p>
        <p className="points">
          <b>{points}</b> of {LIMIT} points
        </p>
        <button className="button" onClick={() => game.stopRide()}>
          <X size={16} /> Stop driving
        </button>
      </div>
      <div className="wheel">
        <div>
          <button className="pedal" aria-label="Left lane, or turn left" aria-pressed={turn === -1} onClick={() => game.signal(-1)}>
            <ArrowLeft size={26} />
          </button>
          <button className="pedal" aria-label="Right lane, or turn right" aria-pressed={turn === 1} onClick={() => game.signal(1)}>
            <ArrowRight size={26} />
          </button>
        </div>
        <div>
          {pedal(-1, "Brake", <ArrowDown size={26} />)}
          {pedal(1, "Go", <ArrowUp size={26} />)}
        </div>
      </div>
    </section>
  );
}

export function RideOver() {
  const game = useGame();
  const r = game.rideOver;
  if (!r) return null;
  const close = () => game.set({ rideOver: null });
  const banned = r.points >= LIMIT;
  return (
    <Dialog title={banned ? "You have lost your licence" : r.arrived ? "You made it" : "Journey over"} onClose={close}>
      <div className="result">
        <b>{r.metres >= 1000 ? `${(r.metres / 1000).toFixed(1)} km` : `${r.metres} m`}</b>
        <span>
          in {Math.floor(r.seconds / 60)}m {r.seconds % 60}s, with {r.points === 0 ? "a clean licence" : `${r.points} points`}
        </span>
      </div>
      <p>{banned ? "Twelve points and you are off the road. Perhaps take the bus." : r.points ? "Red lights cost 3 points and crashes cost 6." : "Not a scratch on it."}</p>
      <button className="button main" onClick={close}>
        Back to the map
      </button>
    </Dialog>
  );
}

export function TaxiOver() {
  const game = useGame();
  const t = game.taxiOver;
  if (!t) return null;
  const close = () => game.set({ taxiOver: null });
  return (
    <Dialog title={t.banned ? "They have taken your licence" : t.record && t.money ? "Best shift ever!" : "End of your shift"} onClose={close}>
      <div className="result">
        <b>£{t.money}</b>
        <span>
          from {t.fares} {t.fares === 1 ? "passenger" : "passengers"}
        </span>
      </div>
      <p>{t.money === 0 ? "Follow the yellow line, then brake to a stop beside your passenger." : t.record ? "Nobody has earned more on these roads." : `Your best is £${t.best}. Quick trips earn bigger tips.`}</p>
      <div className="row">
        <button className="button main" onClick={() => game.startTaxi()}>
          Another shift
        </button>
        <button className="button" onClick={close}>
          Back to the map
        </button>
      </div>
    </Dialog>
  );
}
