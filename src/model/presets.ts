/** Ready-made maps. Each is drawn with the same tools the player has. */
import { addRoad, nodeAt } from "./edit";
import { makeRandom, type Pt } from "./geometry";
import { placeStamp, STAMPS } from "./stamps";
import { emptyMap, type MapDoc, type NodeDoc, type RoadTypeId } from "./types";

export interface Preset {
  id: string;
  name: string;
  about: string;
  make: () => MapDoc;
}

const P = (x: number, y: number): Pt => ({ x, y });

export class Draw {
  readonly map: MapDoc;
  constructor(name: string) {
    this.map = emptyMap(name);
  }
  road(type: RoadTypeId, ...pts: Pt[]): this {
    for (let i = 1; i < pts.length; i++) addRoad(this.map, { from: pts[i - 1], to: pts[i], type });
    return this;
  }
  curve(type: RoadTypeId, from: Pt, c: Pt, to: Pt): this {
    addRoad(this.map, { from, to, c, type });
    return this;
  }
  bridge(type: RoadTypeId, from: Pt, to: Pt): this {
    addRoad(this.map, { from, to, type, bridge: true });
    return this;
  }
  /** Changes the junction or road end nearest to a point. */
  at(p: Pt, change: Partial<NodeDoc>): this {
    Object.assign(nodeAt(this.map, p, 12), change);
    return this;
  }
}

function town(): MapDoc {
  const d = new Draw("Riverside");
  // A ring of avenues with streets inside and roads in from every side.
  d.road("avenue", P(-420, 0), P(-170, 0), P(170, 0), P(420, 0));
  d.road("avenue", P(0, -330), P(0, -140), P(0, 140), P(0, 330));
  d.curve("street", P(-170, 0), P(-170, -140), P(0, -140));
  d.curve("street", P(0, -140), P(170, -140), P(170, 0));
  d.curve("street", P(170, 0), P(170, 140), P(0, 140));
  d.curve("street", P(0, 140), P(-170, 140), P(-170, 0));
  d.road("street", P(-85, 0), P(-85, 128));
  d.road("street", P(85, 0), P(85, -128));
  d.road("street", P(-300, 0), P(-300, -200), P(-400, -260));
  d.road("street", P(300, 0), P(300, 200), P(400, 260));
  d.at(P(0, 0), { control: "roundabout", radius: 26 });
  d.at(P(-170, 0), { control: "signals" }).at(P(170, 0), { control: "signals" });
  d.at(P(0, -140), { control: "signals" }).at(P(0, 140), { control: "signals" });
  d.at(P(-420, 0), { name: "West Road", inflow: 11 }).at(P(420, 0), { name: "East Road", mark: "stadium", inflow: 11 });
  d.at(P(0, -330), { name: "North Hill", mark: "castle", inflow: 9 }).at(P(0, 330), { name: "Station", inflow: 9 });
  d.at(P(-400, -260), { name: "Mill Lane", mark: "farm", inflow: 4 }).at(P(400, 260), { name: "Retail park", mark: "offices", inflow: 4 });
  return d.map;
}

function crossroads(): MapDoc {
  const d = new Draw("Crossroads");
  d.road("avenue", P(-260, 0), P(0, 0), P(260, 0)).road("avenue", P(0, -220), P(0, 0), P(0, 220));
  d.at(P(0, 0), { control: "signals", green: 14 });
  for (const [p, name] of [[P(-260, 0), "West"], [P(260, 0), "East"], [P(0, -220), "North"], [P(0, 220), "South"]] as const) d.at(p, { name, inflow: 10 });
  return d.map;
}

function interchange(): MapDoc {
  const d = new Draw("Motorway junction");
  d.road("motorway", P(-620, 0), P(-300, 0), P(300, 0), P(620, 0));
  d.road("dual", P(0, -330), P(0, -105)).road("dual", P(0, 105), P(0, 330));
  d.bridge("dual", P(0, -105), P(0, 105));
  // Traffic keeps left, so eastbound cars leave and join on the north side.
  d.curve("slip", P(-300, 0), P(-130, -22), P(0, -105));
  d.curve("slip", P(0, -105), P(130, -22), P(300, 0));
  d.curve("slip", P(300, 0), P(130, 22), P(0, 105));
  d.curve("slip", P(0, 105), P(-130, 22), P(-300, 0));
  d.at(P(0, -105), { control: "roundabout", radius: 30 }).at(P(0, 105), { control: "roundabout", radius: 30 });
  d.at(P(-620, 0), { name: "M4 west", inflow: 28 }).at(P(620, 0), { name: "M4 east", inflow: 28 });
  d.at(P(0, -330), { name: "Northgate", inflow: 10 }).at(P(0, 330), { name: "Southgate", inflow: 10 });
  return d.map;
}

function magic(): MapDoc {
  const d = new Draw("The Magic Roundabout");
  const names = ["County Road", "Shrivenham Road", "Queens Drive", "Fleming Way", "Drove Road"];
  const at = (i: number, r: number) => P(Math.cos((i * 2 * Math.PI) / 5 - Math.PI / 2) * r, Math.sin((i * 2 * Math.PI) / 5 - Math.PI / 2) * r);
  for (let i = 0; i < 5; i++) d.road("avenue", at(i, 88), at(i + 1, 88));
  for (let i = 0; i < 5; i++) d.road("avenue", at(i, 88), at(i, 310));
  for (let i = 0; i < 5; i++) d.at(at(i, 88), { control: "roundabout", radius: 17 }).at(at(i, 310), { name: names[i], inflow: 9 });
  return d.map;
}

function roadworks(): MapDoc {
  const d = new Draw("Rush hour merge");
  d.road("carriageway", P(-560, 0), P(-60, 0)).road("oneway", P(-60, 0), P(520, 0));
  d.curve("slip", P(-420, -220), P(-220, -30), P(-60, 0));
  d.at(P(-560, 0), { name: "Motorway", inflow: 34 }).at(P(520, 0), { name: "City", inflow: 0 }).at(P(-420, -220), { name: "Slip road", inflow: 9 });
  return d.map;
}

function cloverleaf(): MapDoc {
  const d = new Draw("Cloverleaf");
  placeStamp(d.map, STAMPS.find((s) => s.id === "cloverleaf")!, P(0, 0));
  for (const [p, name] of [[P(-460, 0), "Liverpool"], [P(460, 0), "Leeds"], [P(0, -460), "Preston"], [P(0, 460), "Birmingham"]] as const) d.at(p, { name, inflow: 28 });
  return d.map;
}

/** A town with a bit of everything: a river, a railway, and people who live on one side and work on the other. */
export function millbrook(): MapDoc {
  const d = new Draw("Millbrook");
  d.map.rivers = [{ width: 38, pts: [P(-60, -900), P(-20, -420), P(-70, -220), P(-30, 0), P(-60, 220), P(10, 440), P(-20, 900)] }];
  d.road("avenue", P(-470, -20), P(-190, -20), P(110, -20), P(300, -20), P(500, -20));
  d.road("street", P(-190, -250), P(-190, -20), P(-190, 170), P(-190, 330));
  d.road("street", P(-190, 170), P(110, 170), P(300, 170));
  d.road("avenue", P(110, -330), P(110, -20), P(110, 170), P(110, 340));
  d.road("street", P(300, -170), P(300, -20), P(300, 170));
  d.road("street", P(110, -170), P(300, -170), P(440, -250));
  d.curve("street", P(-190, -160), P(-330, -170), P(-340, -20));
  d.curve("street", P(-340, -20), P(-330, 160), P(-190, 170));
  d.road("rail", P(-560, 262), P(-190, 250), P(110, 262), P(620, 230));
  d.at(P(-190, -20), { control: "roundabout", radius: 22 }).at(P(110, -20), { control: "signals" }).at(P(110, 170), { control: "signals" });
  d.at(P(-190, 60), { crossing: true }).at(P(205, -20), { crossing: true });
  d.at(P(-470, -20), { name: "West End", mark: "homes", inflow: 10, place: "homes" }).at(P(500, -20), { name: "Business park", mark: "offices", inflow: 10, place: "work" });
  d.at(P(-190, -250), { name: "Hilltop", mark: "castle", inflow: 5, place: "homes" }).at(P(-190, 330), { name: "Meadow Lane", mark: "farm", inflow: 5, place: "homes" });
  d.at(P(110, -330), { name: "City centre", mark: "stadium", inflow: 10, place: "work" }).at(P(110, 340), { name: "Docks", mark: "factory", inflow: 8, place: "work" });
  d.at(P(440, -250), { name: "Hospital", mark: "hospital", inflow: 4 });
  d.at(P(-560, 262), { trains: 30 });
  return d.map;
}

function grid(): MapDoc {
  const d = new Draw("City blocks");
  for (let i = 0; i < 4; i++) {
    const at = (i - 1.5) * 130;
    const type = i % 2 ? "avenue" : "street";
    d.road(type, P(-340, at), P(340, at)).road(type, P(at, -340), P(at, 340));
  }
  for (const n of d.map.nodes) {
    const middle = Math.abs(n.x) < 300 && Math.abs(n.y) < 300;
    if (middle) n.control = "signals";
    else n.inflow = 5;
  }
  return d.map;
}

const PLACES = ["Ashby", "Brookfield", "Castle Hill", "Dunmore", "Eastgate", "Fairview", "Greenacre", "Highfield", "Kingsway", "Langley", "Moorside", "Newbridge", "Oakwood", "Parkside", "Queensbury", "Redhill", "Southport Road", "Thornton", "Upton", "Westbrook"];

/** A made-up town, different every time. */
export function surprise(seed: number): MapDoc {
  const r = makeRandom(seed);
  const pick = <T>(list: T[]): T => list.splice(Math.floor(r() * list.length), 1)[0];
  const names = [...PLACES];
  const d = new Draw(`${pick(names)} ${["Town", "Cross", "Green", "Vale"][Math.floor(r() * 4)]}`);
  const cols = 3 + Math.floor(r() * 2);
  const rows = 2 + Math.floor(r() * 2);
  const gap = 150 + r() * 30;
  const spot: Pt[][] = Array.from({ length: cols }, (_, i) => Array.from({ length: rows }, (_, j) => P((i - (cols - 1) / 2) * gap + (r() - 0.5) * 50, (j - (rows - 1) / 2) * gap + (r() - 0.5) * 50)));
  if (r() < 0.5) {
    const x = (Math.floor(r() * (cols - 1)) - (cols - 2) / 2) * gap;
    d.map.rivers = [{ width: 26 + r() * 16, pts: [-900, -450, -150, 150, 450, 900].map((y) => P(x + (r() - 0.5) * 36, y)) }];
  }
  const big = { col: Math.floor(r() * cols), row: Math.floor(r() * rows) };
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const link = (to: Pt | undefined, main: boolean) => {
        if (!to || (!main && r() < 0.14)) return;
        const from = spot[i][j];
        const type = main ? "avenue" : "street";
        if (r() < 0.3) d.curve(type, from, P((from.x + to.x) / 2 + (r() - 0.5) * 60, (from.y + to.y) / 2 + (r() - 0.5) * 60), to);
        else d.road(type, from, to);
      };
      link(spot[i + 1]?.[j], j === big.row);
      link(spot[i][j + 1], i === big.col);
    }
  }
  const out = (p: Pt, dx: number, dy: number, main: boolean) => {
    const end = P(p.x + dx * (170 + r() * 60) + dy * (r() - 0.5) * 60, p.y + dy * (170 + r() * 60) + dx * (r() - 0.5) * 60);
    d.road(main ? "avenue" : "street", p, end);
    const homes = r();
    d.at(end, { name: pick(names), inflow: Math.round(main ? 9 + r() * 3 : 3 + r() * 3), ...(homes < 0.35 ? { place: "homes" as const } : homes < 0.65 ? { place: "work" as const } : {}) });
  };
  for (let j = 0; j < rows; j++) for (const i of [0, cols - 1]) if (j === big.row || r() < 0.5) out(spot[i][j], i ? 1 : -1, 0, j === big.row);
  for (let i = 0; i < cols; i++) for (const j of [0, rows - 1]) if (i === big.col || r() < 0.4) out(spot[i][j], 0, j ? 1 : -1, i === big.col);
  if (r() < 0.45) d.road("rail", P(-700, ((rows - 1) / 2) * gap + 85), P(700, ((rows - 1) / 2) * gap + 60 + r() * 50));
  for (const n of d.map.nodes) {
    const at = d.map.roads.filter((o) => o.type !== "rail" && (o.a === n.id || o.b === n.id));
    const main = at.filter((o) => o.type === "avenue").length;
    if (at.length > 3 || (at.length === 3 && main > 1)) n.control = r() < 0.4 ? "roundabout" : "signals";
  }
  return d.map;
}

function blank(): MapDoc {
  return emptyMap("My map");
}

export const PRESETS: Preset[] = [
  { id: "town", name: "Riverside", about: "A small town with a busy middle. A good place to start.", make: town },
  { id: "millbrook", name: "Millbrook", about: "A river, a railway, and everyone going to work at once.", make: millbrook },
  { id: "crossroads", name: "Crossroads", about: "One junction. Try lights, a roundabout or giving way.", make: crossroads },
  { id: "interchange", name: "Motorway junction", about: "Slip roads, a bridge and two roundabouts.", make: interchange },
  { id: "magic", name: "The Magic Roundabout", about: "Swindon's famous five roundabouts in one.", make: magic },
  { id: "cloverleaf", name: "Cloverleaf", about: "Two motorways cross, with a loop in every corner.", make: cloverleaf },
  { id: "grid", name: "City blocks", about: "Sixteen sets of lights. Can you get a green wave going?", make: grid },
  { id: "merge", name: "Rush hour merge", about: "Three lanes and a slip road squeeze into two. Can you fix it?", make: roadworks },
  { id: "blank", name: "Empty field", about: "Nothing here. Draw whatever you like.", make: blank },
];
