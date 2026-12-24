/** What lasts from one Boom Town to the next: goals earn points, and points open up new towns and head starts. */
export type TownKind = "market" | "river" | "winter" | "commuter";
export type HeadStart = "" | "savings" | "perk" | "patience";

export interface Unlock<T> {
  id: T;
  name: string;
  about: string;
  /** Points needed. */
  at: number;
}

export const TOWNS: Unlock<TownKind>[] = [
  { id: "market", name: "Market town", about: "A bit of everything.", at: 0 },
  { id: "river", name: "Two rivers", about: "Bridges everywhere. You start with £300k more to build them.", at: 3 },
  { id: "winter", name: "Winter town", about: "Snow most weeks, so everyone crawls. Trips earn a third more.", at: 9 },
  { id: "commuter", name: "Commuter belt", about: "Fewer places, but each one gets busy fast.", at: 16 },
];

export const STARTS: Unlock<HeadStart>[] = [
  { id: "", name: "No help", about: "Just you and £500k.", at: 0 },
  { id: "savings", name: "Savings", about: "£200k more to start with.", at: 1 },
  { id: "perk", name: "A friend on the council", about: "Pick a perk before the first week.", at: 6 },
  { id: "patience", name: "Patient people", about: "Everyone waits a quarter longer.", at: 12 },
];

/** What has just been opened up by going from one number of points to another. */
export const opened = (before: number, now: number): string[] => [...TOWNS, ...STARTS].filter((u) => u.at > before && u.at <= now).map((u) => u.name);
/** The next thing to work towards, if there is any left. */
export const upNext = (points: number): Unlock<string> | null => [...TOWNS, ...STARTS].filter((u) => u.at > points).sort((a, b) => a.at - b.at)[0] ?? null;

export const has = (list: Unlock<string>[], id: string, points: number): boolean => list.some((u) => u.id === id && u.at <= points);

export interface Goal {
  id: string;
  text: string;
  /** 1 to 3. This is also how many points it earns. */
  worth: number;
}

/** Every town asks for one of each worth. */
export const GOALS: Goal[] = [
  { id: "trips100", text: "Get 100 people where they want to go", worth: 1 },
  { id: "week6", text: "Reach week 6", worth: 1 },
  { id: "rounds2", text: "Have two roundabouts", worth: 1 },
  { id: "bus20", text: "Get 20 people there by bus or tram", worth: 1 },
  { id: "trips300", text: "Get 300 people where they want to go", worth: 2 },
  { id: "calm4", text: "Keep everyone calm for four weeks running", worth: 2 },
  { id: "nolights", text: "Reach week 8 without any traffic lights", worth: 2 },
  { id: "rich", text: "Have £1.5m to spend", worth: 2 },
  { id: "week12", text: "Reach week 12", worth: 3 },
  { id: "trips600", text: "Get 600 people where they want to go", worth: 3 },
  { id: "bus80", text: "Get 80 people there by bus or tram", worth: 3 },
  { id: "small", text: "Reach week 10 with less than 2.5 km of road", worth: 3 },
];
