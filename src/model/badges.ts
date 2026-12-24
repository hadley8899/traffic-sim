/** Little prizes for trying things. */
export interface Badge {
  id: string;
  name: string;
  about: string;
}

export const BADGES: Badge[] = [
  { id: "boom5", name: "Town planner", about: "Reach week 5 in Boom Town" },
  { id: "boom10", name: "Mayor", about: "Reach week 10 in Boom Town" },
  { id: "boom15", name: "Legend of the ring road", about: "Reach week 15 in Boom Town" },
  { id: "goals", name: "Hat-trick", about: "Meet all three goals in one Boom Town" },
  { id: "tram", name: "Clang clang", about: "Open a tram line" },
  { id: "daily", name: "Daily commuter", about: "Play today's town" },
  { id: "fare", name: "Where to?", about: "Drop off a taxi passenger" },
  { id: "cabbie", name: "The Knowledge", about: "Earn £100 in one taxi shift" },
  { id: "clean", name: "Clean licence", about: "Drive a kilometre with no points" },
  { id: "banned", name: "Take the bus", about: "Lose your licence" },
  { id: "cows", name: "Moo", about: "Hold up traffic with cows" },
  { id: "ufo", name: "Close encounter", about: "Have a car abducted, and brought back" },
  { id: "storm", name: "Flying lessons", about: "Get five cars in the air at once" },
  { id: "chaos", name: "Agent of chaos", about: "Unleash every kind of trouble" },
  { id: "star", name: "Problem solved", about: "Win three stars in a challenge" },
  { id: "busy", name: "Rush hour hero", about: "Get 100 trips a minute through your roads" },
];
