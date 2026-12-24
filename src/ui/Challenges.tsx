import { Lightbulb, LogOut, Play, RotateCcw, Star, X } from "lucide-react";
import { useMemo, useState } from "react";
import { CHALLENGES, type Challenge } from "../model/challenges";
import { pounds } from "../model/cost";
import { starsWon } from "../model/storage";
import { flowColour } from "../render/renderer";
import { Chart } from "./Chart";
import { Dialog, Thumb } from "./Dialogs";
import { useGame, useTicking } from "./useGame";

export function Stars({ n, big = false }: { n: number; big?: boolean }) {
  return (
    <span className={big ? "stars big" : "stars"} role="img" aria-label={`${n} of 3 stars`}>
      {[1, 2, 3].map((i) => (
        <Star key={i} size={big ? 46 : 16} data-won={i <= n} aria-hidden />
      ))}
    </span>
  );
}

export function ChallengeList({ onClose }: { onClose: () => void }) {
  const game = useGame();
  const won = starsWon();
  const list = useMemo(() => CHALLENGES.map((c) => ({ c, map: c.make() })), []);
  const total = CHALLENGES.reduce((n, c) => n + (won[c.id] ?? 0), 0);
  return (
    <Dialog title="Challenges" onClose={onClose}>
      <p>
        Each town has a problem and a budget. Fix the roads, then run the trial to see how many stars you get. You have {total} of {CHALLENGES.length * 3} stars. Your own map is kept safe while you play.
      </p>
      <ul className="maps">
        {list.map(({ c, map }) => (
          <li key={c.id}>
            <button
              onClick={() => {
                game.startChallenge(c);
                onClose();
              }}
            >
              <Thumb map={map} />
              <b>{c.name}</b>
              <Stars n={won[c.id] ?? 0} />
              <span>{c.brief}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/** Takes the place of the usual numbers while a challenge is being played. */
export function ChallengeCard({ c }: { c: Challenge }) {
  const game = useGame();
  useTicking();
  const [hint, setHint] = useState(false);
  const [sure, setSure] = useState(false);
  const { trial } = game;
  const s = game.sim.stats();
  const cost = game.rules!.cost(game.map);
  const left = c.money - cost;
  if (trial) {
    const done = 1 - trial.left / trial.total;
    const mean = trial.count ? Math.round(trial.sum / trial.count) : s.flow;
    return (
      <section className="card stats challenge trial" aria-label="Trial">
        <div className="flow">
          <b style={{ color: flowColour(mean / 100) }}>{mean}%</b>
          <span>Average flow</span>
          <i>
            <u style={{ width: `${done * 100}%`, background: "var(--ink)" }} />
          </i>
        </div>
        <p className="brief">Trial running: five minutes of traffic, sped up.</p>
        <button className="button" onClick={() => game.stopTrial()}>
          <X size={16} /> Stop
        </button>
      </section>
    );
  }
  return (
    <section className="card stats challenge" aria-label={c.name}>
      <p className="brief">{c.brief}</p>
      <div className="money" data-over={left < 0}>
        <span>{left < 0 ? "Over by" : "Left to spend"}</span>
        <b>{pounds(Math.abs(left))}</b>
        <i>
          <u style={{ width: `${Math.min(100, (cost / c.money) * 100)}%` }} />
        </i>
      </div>
      <div className="flow">
        <b style={{ color: flowColour(s.flow / 100) }}>{s.flow}%</b>
        <span>Flow now</span>
      </div>
      <dl className="extra targets">
        {c.stars.map((t, i) => (
          <div key={t}>
            <dt>
              <Stars n={i + 1} />
            </dt>
            <dd>{t}%</dd>
          </div>
        ))}
      </dl>
      <Chart />
      <button className="button main" onClick={() => game.startTrial()}>
        <Play size={16} /> Run the trial
      </button>
      {hint && <p className="hint">{c.hint}</p>}
      <div className="row">
        <button className="button" aria-pressed={hint} onClick={() => setHint(!hint)} aria-label="Hint" title="Hint">
          <Lightbulb size={16} /> <span>Hint</span>
        </button>
        <button
          className="button"
          onClick={() => {
            if (!sure) return setSure(true);
            setSure(false);
            game.startChallenge(c, true);
          }}
          onBlur={() => setSure(false)}
          aria-label="Reset" title="Put the roads back as they were"
        >
          <RotateCcw size={16} /> {sure ? "Sure?" : <span>Reset</span>}
        </button>
      </div>
      <button className="button leave" aria-label="Back to my map" onClick={() => game.leaveChallenge()}>
        <LogOut size={16} /> <span>Back to my map</span>
      </button>
    </section>
  );
}

export function Verdict({ onList }: { onList: () => void }) {
  const game = useGame();
  const v = game.verdict;
  const c = game.rules?.challenge;
  if (!v || !c) return null;
  const close = () => game.set({ verdict: null });
  const next = game.nextChallenge;
  return (
    <Dialog title={["Not there yet", "That works", "Nicely done", "Perfect roads"][v.stars]} onClose={close}>
      <div className="result">
        <Stars n={v.stars} big />
        <b>{v.flow}%</b>
        <span>average flow</span>
      </div>
      <p>{v.stars === 3 ? `You did it with ${pounds(c.money - game.rules!.cost(game.map))} to spare.` : `You need ${v.best}% for ${v.stars === 0 ? "your first star" : "another star"}. Look for the worst queue and fix that first.`}</p>
      <div className="row">
        <button className={v.stars === 3 ? "button" : "button main"} onClick={close}>
          Keep building
        </button>
        {v.stars > 0 &&
          (next ? (
            <button className={v.stars === 3 ? "button main" : "button"} onClick={() => game.startChallenge(next)}>
              Next: {next.name}
            </button>
          ) : (
            <button className="button" onClick={() => { close(); onList(); }}>
              All challenges
            </button>
          ))}
      </div>
    </Dialog>
  );
}
