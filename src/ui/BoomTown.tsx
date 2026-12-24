import { Bus, CalendarOff, CircleCheck, Circle, Clock, Lock, PiggyBank, Snowflake, Store, TrainFront, Handshake, Waves, Coffee, Coins, Cable, GraduationCap, HandCoins, Landmark, LogOut, PaintRoller, TrafficCone, TriangleAlert } from "lucide-react";
import { useState, type ReactNode } from "react";
import { pounds } from "../model/cost";
import { record, townPoints } from "../model/storage";
import { STARTS, TOWNS, upNext, type HeadStart, type TownKind, type Unlock } from "../model/town";
import { PERKS, WEEK } from "../sim/boom";
import { Dialog } from "./Dialogs";
import { DailyResult } from "./Scores";
import { useGame, useTicking } from "./useGame";

const ICONS: Record<string, ReactNode> = {
  grant: <Landmark size={30} />, tarmac: <PaintRoller size={30} />, bridges: <Cable size={30} />, junctions: <TrafficCone size={30} />, buses: <Bus size={30} />,
  tolls: <HandCoins size={30} />, tea: <Coffee size={30} />, lessons: <GraduationCap size={30} />, holiday: <CalendarOff size={30} />,
};

const PICTURES: Record<TownKind | HeadStart, ReactNode> = {
  market: <Store size={26} />, river: <Waves size={26} />, winter: <Snowflake size={26} />, commuter: <TrainFront size={26} />,
  "": <Circle size={26} />, savings: <PiggyBank size={26} />, perk: <Handshake size={26} />, patience: <Clock size={26} />,
};

function Goals({ list }: { list: { text: string; done: boolean }[] }) {
  if (!list.length) return null;
  return (
    <ul className="goals" aria-label="Goals">
      {list.map((g) => (
        <li key={g.text} data-done={g.done}>
          {g.done ? <CircleCheck size={17} aria-label="Done" /> : <Circle size={17} aria-label="To do" />}
          {g.text}
        </li>
      ))}
    </ul>
  );
}

function Options<T extends TownKind | HeadStart>({ label, list, points, value, onChange }: { label: string; list: Unlock<T>[]; points: number; value: T; onChange: (id: T) => void }) {
  return (
    <div className="unlocks" role="group" aria-label={label}>
      {list.map((u) => {
        const open = u.at <= points;
        return (
          <button key={u.id} aria-pressed={value === u.id} disabled={!open} onClick={() => onChange(u.id)}>
            {open ? PICTURES[u.id] : <Lock size={26} aria-label="Locked" />}
            <b>{u.name}</b>
            <span>{u.about}</span>
            {!open && <small>{u.at} points</small>}
          </button>
        );
      })}
    </div>
  );
}

/** Choose a town and a head start. */
export function BoomStart({ onClose, onStart }: { onClose: () => void; onStart: () => void }) {
  const game = useGame();
  const points = townPoints();
  const [kind, setKind] = useState<TownKind>("market");
  const [start, setStart] = useState<HeadStart>("");
  const next = upNext(points);
  return (
    <Dialog title="Boom Town" onClose={onClose}>
      <p>
        Every town sets you three goals, worth up to six points. You have {points} {points === 1 ? "point" : "points"}
        {next ? `, and “${next.name}” opens at ${next.at}.` : ", and everything is open."}
      </p>
      <h3>Town</h3>
      <Options label="Town" list={TOWNS} points={points} value={kind} onChange={setKind} />
      <h3>Head start</h3>
      <Options label="Head start" list={STARTS} points={points} value={start} onChange={setStart} />
      <button
        className="button main"
        onClick={() => {
          game.startBoom(false, kind, start);
          onStart();
        }}
      >
        Start building
      </button>
    </Dialog>
  );
}

/** The week, the money and who is unhappy. */
export function BoomCard() {
  const game = useGame();
  useTicking(250);
  const boom = game.boom!;
  const worried = boom.places.filter((p) => p.anger > 0.08 || p.cut).sort((a, b) => b.anger - a.anger).slice(0, 4);
  return (
    <section className="card stats boom" aria-label="Boom Town">
      <div className="week">
        <b>Week {boom.week}</b>
        <span>{game.weekday}</span>
        <i>
          <u style={{ width: `${(boom.clock / WEEK) * 100}%` }} />
        </i>
      </div>
      <div className="purse-big">
        <Coins size={20} aria-hidden />
        <b>{pounds(Math.floor(boom.money))}</b>
        <span>to spend</span>
      </div>
      <dl>
        <div>
          <dt>Trips</dt>
          <dd>{boom.trips}</dd>
        </div>
        <div>
          <dt>Each earns</dt>
          <dd>{pounds(Math.round(boom.fare))}</dd>
        </div>
        <div>
          <dt>Flow</dt>
          <dd>{game.sim.stats().flow}%</dd>
        </div>
      </dl>
      <Goals list={game.goals(boom)} />
      {worried.length > 0 && (
        <ul className="worried" aria-label="Unhappy places">
          {worried.map((p) => (
            <li key={p.id}>
              <button onClick={() => game.lookAt(p.id)} title="Show me">
                <TriangleAlert size={15} aria-hidden />
                <span>
                  {p.name}
                  <small>{p.cut ? "needs a road" : "stuck in a queue"}</small>
                </span>
                <i>
                  <u style={{ width: `${Math.max(3, p.anger * 100)}%` }} />
                </i>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button className="button leave" aria-label="Back to my map" title="Your town is kept, so you can come back" onClick={() => game.goHome()}>
        <LogOut size={16} /> <span>Back to my map</span>
      </button>
    </section>
  );
}

export function PerkChoice() {
  const game = useGame();
  const { boom } = game;
  if (!boom?.offer.length || boom.over) return null;
  return (
    // There is no way to close it but to choose.
    <Dialog title={`Week ${boom.week}`} onClose={() => undefined} must>
      <ul className="news">
        {boom.news.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
      <Goals list={game.goals(boom)} />
      <h3>Pick one to help you along</h3>
      <div className="perks">
        {boom.offer.map((id) => {
          const p = PERKS.find((o) => o.id === id)!;
          return (
            <button key={id} onClick={() => game.takePerk(id)}>
              {ICONS[id]}
              <b>{p.name}</b>
              <span>{p.about}</span>
              {boom.has(id) > 0 && p.most < 99 && <small>You have {boom.has(id)} already</small>}
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}

export function BoomOver() {
  const game = useGame();
  const o = game.boomOver;
  if (!o) return null;
  const home = () => game.goHome();
  const next = upNext(townPoints());
  return (
    <Dialog title={o.record ? "Your best town yet!" : "The town has ground to a halt"} onClose={() => game.set({ boomOver: null })}>
      <p>{o.place} lost patience in week {o.week}. Before that, your roads got</p>
      <div className="result">
        <b>{o.trips}</b>
        <span>people where they wanted to go</span>
      </div>
      <p>{o.record ? (o.daily ? "Everybody gets the same town today, so see if a friend can beat it." : "That is a new record.") : `Your best is ${o.best}.`}</p>
      {o.daily && <DailyResult over={o} />}
      <Goals list={o.goals} />
      {!o.daily && next && <p>You have {townPoints()} points. “{next.name}” opens at {next.at}.</p>}
      <div className="row">
        <button className={o.daily ? "button" : "button main"} onClick={() => game.startBoom(!!o.daily, game.boom?.kind, game.boom?.start)}>
          {o.daily ? "Try again" : "Build another"}
        </button>
        <button className="button" onClick={() => game.set({ boomOver: null })}>
          Look round
        </button>
        <button className="button" onClick={home}>
          Back to my map
        </button>
      </div>
    </Dialog>
  );
}

export const bestBoom = (day = ""): number => record(day ? `boom ${day}` : "boom");
