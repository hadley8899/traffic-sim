import { Share2, Trophy } from "lucide-react";
import { useEffect, useState } from "react";
import { loadBoard, player, sendScore, shareText, type Board } from "../app/scores";
import { useGame } from "./useGame";

/** The best scores of a day. Shows nothing if there are none, or no scoreboard. */
export function Scores({ day, board }: { day: string; board?: Board | null }) {
  const [found, setFound] = useState<Board | null>(null);
  useEffect(() => {
    if (board !== undefined) return;
    let gone = false;
    void loadBoard(day).then((b) => !gone && setFound(b));
    return () => void (gone = true);
  }, [day, board]);
  const b = board ?? found;
  if (!b?.scores.length) return null;
  const listed = b.scores.some((s) => s.you);
  return (
    <section className="board" aria-label="Today's best">
      <h3>
        <Trophy size={17} aria-hidden /> Today's best <small>{b.players === 1 ? "1 player" : `${b.players} players`}</small>
      </h3>
      <ol>
        {b.scores.map((s, i) => (
          <li key={i} data-you={s.you}>
            <span>{s.name}</span>
            <small>week {s.week}</small>
            <b>{s.trips}</b>
          </li>
        ))}
        {!listed && b.rank && (
          <li data-you value={b.rank}>
            <span>You</span>
            <small />
            <b>{b.best}</b>
          </li>
        )}
      </ol>
    </section>
  );
}

/** After the town of the day: put a name on the board, and tell a friend. */
export function DailyResult({ over }: { over: { daily: string; trips: number; week: number; moods: number[]; place: string } }) {
  const game = useGame();
  const [name, setName] = useState(() => player().name);
  const [state, setState] = useState<"new" | "sending" | "sent">("new");
  const [wrong, setWrong] = useState("");
  const [board, setBoard] = useState<Board | null>(null);
  const send = async (as: string) => {
    setState("sending");
    setWrong("");
    const got = await sendScore({ day: over.daily, trips: over.trips, week: over.week }, as);
    if (typeof got === "string") {
      setWrong(got);
      return setState("new");
    }
    setBoard(got);
    setState("sent");
  };
  useEffect(() => {
    // Someone already on the board does not have to ask again.
    if (name) void send(name);
    else void loadBoard(over.daily).then(setBoard);
    // Once, when the result opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const share = async () => {
    const text = shareText(over);
    const url = `${location.origin}${location.pathname}#daily`;
    try {
      if (matchMedia("(pointer: coarse)").matches && navigator.share) await navigator.share({ text, url });
      else {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        game.say("Result copied. Paste it to a friend.");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") window.prompt("Copy your result:", `${text.replaceAll("\n", " ")} ${url}`);
    }
  };
  return (
    <div className="daily">
      {state === "sent" ? (
        <p role="status">{board?.rank === 1 ? "You are top of the board." : `You are number ${board?.rank} of ${board?.players} today.`}</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) void send(name);
          }}
        >
          <label className="field">
            Your name, for everyone to see
            <input type="text" value={name} maxLength={20} autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="button main" disabled={state === "sending" || !name.trim()}>
            {state === "sending" ? "Sending" : "Put me on the board"}
          </button>
          {wrong && <p className="warn" role="alert">{wrong}</p>}
        </form>
      )}
      <Scores day={over.daily} board={board} />
      <button className="button" onClick={() => void share()}>
        <Share2 size={16} /> Share your result
      </button>
    </div>
  );
}
