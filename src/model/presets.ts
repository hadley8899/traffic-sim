/** Ready-made maps. Each is drawn with the same tools the player has. */
import { addRoad, nodeAt } from "./edit";
import type { Pt } from "./geometry";
import { emptyMap, type MapDoc, type NodeDoc, type RoadTypeId } from "./types";

export interface Preset {
  id: string;
  name: string;
  about: string;
  make: () => MapDoc;
}

const P = (x: number, y: number): Pt => ({ x, y });

class Draw {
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
  d.at(P(-420, 0), { name: "West Road", inflow: 11 }).at(P(420, 0), { name: "East Road", inflow: 11 });
  d.at(P(0, -330), { name: "North Hill", inflow: 9 }).at(P(0, 330), { name: "Station", inflow: 9 });
  d.at(P(-400, -260), { name: "Mill Lane", inflow: 4 }).at(P(400, 260), { name: "Retail park", inflow: 4 });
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

function blank(): MapDoc {
  return emptyMap("My map");
}

export const PRESETS: Preset[] = [
  { id: "town", name: "Riverside", about: "A small town with a busy middle. A good place to start.", make: town },
  { id: "crossroads", name: "Crossroads", about: "One junction. Try lights, a roundabout or giving way.", make: crossroads },
  { id: "interchange", name: "Motorway junction", about: "Slip roads, a bridge and two roundabouts.", make: interchange },
  { id: "magic", name: "The Magic Roundabout", about: "Swindon's famous five roundabouts in one.", make: magic },
  { id: "merge", name: "Rush hour merge", about: "Three lanes and a slip road squeeze into two. Can you fix it?", make: roadworks },
  { id: "blank", name: "Empty field", about: "Nothing here. Draw whatever you like.", make: blank },
];
