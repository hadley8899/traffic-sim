import { Eraser, Gauge, X } from "lucide-react";
import { bestScore } from "../model/storage";
import { flowColour } from "../render/renderer";
import { useGame, useTicking } from "./useGame";
import { Slider } from "./bits";
import { BoomCard } from "./BoomTown";
import { ChallengeCard } from "./Challenges";
import { Chart } from "./Chart";

const clock = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);

export function Stats() {
  const game = useGame();
  useTicking();
  const s = game.sim.stats();
  const best = bestScore(game.map.name);
  if (game.ride) return null;
  if (game.boom) return <BoomCard />;
  if (game.rules) return <ChallengeCard key={game.rules.challenge.id} c={game.rules.challenge} />;
  const empty = game.map.roads.length === 0;
  if (empty) return null;
  return (
    <section className="card stats" aria-label="How the traffic is doing">
      <div className="flow" title="How fast traffic is moving, against how fast it would like to">
        <b style={{ color: flowColour(s.flow / 100) }}>{s.flow}%</b>
        <span>Flow</span>
        <i>
          <u style={{ width: `${s.flow}%`, background: flowColour(s.flow / 100) }} />
        </i>
      </div>
      <dl>
        <div>
          <dt>Cars</dt>
          <dd>{s.cars}</dd>
        </div>
        <div>
          <dt>Trips a minute</dt>
          <dd>{s.perMinute}</dd>
        </div>
        <div className="extra">
          <dt>Average delay</dt>
          <dd>{clock(s.delay)}</dd>
        </div>
      </dl>
      <Chart />
      {game.test ? (
        <div className="testing">
          <p>
            Rush hour test: traffic at <b>{Math.round(game.test.level * 100)}%</b>, best so far <b>{game.test.best}</b> trips a minute
          </p>
          <button className="button" onClick={() => game.stopTest(false)}>
            <X size={16} /> Stop test
          </button>
        </div>
      ) : (
        <>
          <Slider label="Traffic" value={Math.round(game.sim.demand * 100)} min={0} max={300} step={10} show={`${Math.round(game.sim.demand * 100)}%`} onChange={(v) => { game.sim.demand = v / 100; game.changed(); }} />
          <button className="button" onClick={() => game.startTest()} title="Turns the traffic up bit by bit until your roads cannot cope">
            <Gauge size={16} /> Rush hour test
          </button>
          {s.flow < 40 && s.cars > 60 && (
            <button className="button" onClick={() => game.clearCars()} title="Takes every car off the map and starts again">
              <Eraser size={16} /> Clear the roads
            </button>
          )}
          {best > 0 && <small className="best">Your best here: {best} trips a minute</small>}
        </>
      )}
    </section>
  );
}
