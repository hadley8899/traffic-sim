import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, X } from "lucide-react";
import type { ReactNode } from "react";
import { LIMIT, pointsOf } from "../app/game";
import { MPH } from "../model/types";
import { Dialog } from "./Dialogs";
import { useGame, useTicking } from "./useGame";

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
  return (
    <section className="drive" aria-label="You are driving">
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
