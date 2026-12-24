/** Towns with a problem, a budget, and three stars to win. */
import { Draw, millbrook } from "./presets";
import type { Pt } from "./geometry";
import type { MapDoc } from "./types";

export interface Challenge {
  id: string;
  name: string;
  brief: string;
  hint: string;
  /** Thousands of pounds. */
  money: number;
  /** Average flow needed for one, two and three stars. */
  stars: [number, number, number];
  make: () => MapDoc;
}

/** Everyone faces the same traffic, so scores can be compared. */
export const TRIAL = { seed: 11, warm: 60, length: 300 };

const P = (x: number, y: number): Pt => ({ x, y });

function fourWays(): MapDoc {
  const d = new Draw("Four ways");
  d.road("avenue", P(-260, 0), P(0, 0), P(260, 0)).road("avenue", P(0, -220), P(0, 0), P(0, 220));
  for (const [p, name] of [[P(-260, 0), "West"], [P(260, 0), "East"], [P(0, -220), "North"], [P(0, 220), "South"]] as const) d.at(p, { name, inflow: 14 });
  return d.map;
}

function levelBest(): MapDoc {
  const d = new Draw("Level best");
  d.road("avenue", P(-420, 0), P(420, 0));
  d.road("rail", P(-120, -300), P(-60, 300)).road("rail", P(60, -300), P(120, 300));
  d.at(P(-420, 0), { name: "Old Town", inflow: 24 }).at(P(420, 0), { name: "New Town", inflow: 24 });
  for (const p of [P(-120, -300), P(-60, 300), P(60, -300), P(120, 300)]) d.at(p, { trains: 80 });
  return d.map;
}

function squeeze(): MapDoc {
  const d = new Draw("The big squeeze");
  d.road("carriageway", P(-560, 0), P(-60, 0)).road("oneway", P(-60, 0), P(480, 0));
  d.curve("slip", P(-420, -220), P(-220, -30), P(-60, 0));
  d.at(P(-560, 0), { name: "Motorway", inflow: 56 }).at(P(480, 0), { name: "City", inflow: 0 }).at(P(-420, -220), { name: "Slip road", inflow: 13 });
  return d.map;
}

function oneBridge(): MapDoc {
  const d = new Draw("One bridge");
  d.map.rivers = [{ width: 46, pts: [P(20, -900), P(-15, -300), P(15, 0), P(-15, 300), P(20, 900)] }];
  d.road("street", P(-160, 0), P(160, 0));
  d.road("avenue", P(-160, -260), P(-160, 0), P(-160, 260)).road("avenue", P(160, -260), P(160, 0), P(160, 260));
  d.road("street", P(-380, 0), P(-160, 0)).road("street", P(160, 0), P(380, 0));
  d.at(P(-160, 0), { control: "signals" }).at(P(160, 0), { control: "signals" });
  d.at(P(-160, -260), { name: "Westbank north", inflow: 9 }).at(P(-160, 260), { name: "Westbank south", inflow: 9 });
  d.at(P(160, -260), { name: "Eastbank north", inflow: 9 }).at(P(160, 260), { name: "Eastbank south", inflow: 9 });
  d.at(P(-380, 0), { name: "Abbey", inflow: 5 }).at(P(380, 0), { name: "Quayside", inflow: 5 });
  return d.map;
}

function schoolRun(): MapDoc {
  const d = new Draw("The school run");
  d.road("street", P(-380, 0), P(-130, 0), P(130, 0), P(380, 0));
  d.road("street", P(-130, -210), P(-130, 0)).road("street", P(130, 0), P(130, 210));
  d.at(P(-60, 0), { crossing: true }).at(P(60, 0), { crossing: true });
  d.at(P(-380, 0), { name: "Brook Lane", inflow: 13 }).at(P(380, 0), { name: "Mill Road", inflow: 13 });
  d.at(P(-130, -210), { name: "The Avenue", inflow: 6 }).at(P(130, 210), { name: "Church Street", inflow: 6 });
  return d.map;
}

function flyover(): MapDoc {
  const d = new Draw("Stop on the motorway");
  d.road("motorway", P(-520, 0), P(0, 0), P(520, 0)).road("dual", P(0, -340), P(0, 0), P(0, 340));
  d.at(P(0, 0), { control: "signals", green: 18 });
  d.at(P(-520, 0), { name: "M6 north", inflow: 32 }).at(P(520, 0), { name: "M6 south", inflow: 32 });
  d.at(P(0, -340), { name: "Kendal", inflow: 9 }).at(P(0, 340), { name: "Lancaster", inflow: 9 });
  return d.map;
}

function backToWork(): MapDoc {
  const map = millbrook();
  map.name = "Monday morning";
  for (const n of map.nodes) if (n.inflow) n.inflow = Math.round(n.inflow * (n.place === "homes" ? 2.6 : 0.8));
  for (const n of map.nodes) if (n.place === "work") n.pull = 2.5;
  return map;
}

function matchDay(): MapDoc {
  const d = new Draw("Match day");
  d.road("avenue", P(-420, 0), P(-150, 0), P(150, 0), P(420, 0));
  d.road("street", P(-150, -240), P(-150, 0), P(-150, 240)).road("street", P(150, -240), P(150, 0), P(150, 240));
  d.road("street", P(0, 0), P(0, 170));
  d.at(P(-150, 0), { control: "signals" }).at(P(150, 0), { control: "signals" });
  for (const [p, name] of [[P(-420, 0), "Ring Road west"], [P(420, 0), "Ring Road east"], [P(-150, -240), "Park Road"], [P(-150, 240), "Canal Street"], [P(150, -240), "Hill Street"], [P(150, 240), "Bridge Street"]] as const)
    d.at(p, { name, inflow: Math.abs(p.x) > 300 ? 13 : 8 });
  d.at(P(0, 170), { name: "Stadium", inflow: 2, pull: 5 });
  return d.map;
}

export const CHALLENGES: Challenge[] = [
  { id: "four", name: "Four ways", money: 120, stars: [38, 44, 49], make: fourWays, brief: "Everyone has to give way here and nobody can get out. Sort out the crossroads.", hint: "Click the junction in the middle and try the other ways of running it." },
  { id: "squeeze", name: "The big squeeze", money: 2000, stars: [45, 50, 55], make: squeeze, brief: "Four lanes of traffic, two lanes of road. The queue goes back for miles.", hint: "More lanes after the join would give everybody somewhere to go. Drawing over a road replaces it." },
  { id: "school", name: "The school run", money: 700, stars: [48, 56, 63], make: schoolRun, brief: "Children need to cross, and through traffic needs to be somewhere else. You cannot remove the crossings.", hint: "Most of these cars are only passing through. Give them a way round." },
  { id: "level", name: "Level best", money: 1300, stars: [82, 85, 94], make: levelBest, brief: "Two railway lines cut the town in half, and there is nearly always a train coming.", hint: "Turn on Bridge, then draw along the top of the road that crosses the railways." },
  { id: "bridge", name: "One bridge", money: 2400, stars: [50, 57, 63], make: oneBridge, brief: "Two towns share one narrow bridge. It is not enough.", hint: "Any road you draw over the river becomes a bridge. Where do most people want to cross?" },
  { id: "match", name: "Match day", money: 900, stars: [44, 48, 53], make: matchDay, brief: "Everyone is going to the stadium, down one little street.", hint: "One way in is never enough. Bring them in from more than one side." },
  { id: "monday", name: "Monday morning", money: 2500, stars: [47, 50, 53], make: backToWork, brief: "All of Millbrook lives on one side of the river and works on the other.", hint: "Turn on the slow traffic view to see what gives in first." },
  { id: "flyover", name: "Stop on the motorway", money: 4500, stars: [38, 46, 53], make: flyover, brief: "Somebody has put traffic lights on a motorway. Make them unnecessary.", hint: "Lift one road over the other on a bridge, then join them with slip roads." },
];
