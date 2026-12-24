/** How traffic changes through the day. A day lasts 24 minutes at normal speed. */
export const DAY = 24 * 60;

type Curve = [hour: number, amount: number][];

const read = (curve: Curve, hour: number): number => {
  for (let i = 1; i < curve.length; i++) {
    const [h1, v1] = curve[i];
    if (hour > h1) continue;
    const [h0, v0] = curve[i - 1];
    return v0 + ((v1 - v0) * (hour - h0)) / (h1 - h0);
  }
  return curve[curve.length - 1][1];
};

/** Quiet at night, with a peak each side of the working day. */
const ALL: Curve = [[0, 0.15], [5, 0.15], [6.5, 0.8], [8, 1.7], [9.5, 1], [12, 0.9], [15, 1.05], [17, 1.8], [19, 0.9], [22, 0.4], [24, 0.15]];
const MORNING: Curve = [[0, 0], [5, 0], [7, 1], [9, 1], [11, 0], [24, 0]];
const EVENING: Curve = [[0, 0], [15, 0], [16.5, 1], [18.5, 1], [21, 0], [24, 0]];

export const busyAt = (hour: number): number => read(ALL, hour);

/** People leave home in the morning and work in the evening. */
export function outFrom(place: "homes" | "work" | undefined, hour: number): number {
  if (!place) return 1;
  const [out, home] = place === "homes" ? [read(MORNING, hour), read(EVENING, hour)] : [read(EVENING, hour), read(MORNING, hour)];
  return 1 + out * 0.8 - home * 0.65;
}
export const pullOf = (place: "homes" | "work" | undefined, hour: number): number => outFrom(place === "homes" ? "work" : place === "work" ? "homes" : undefined, hour) ** 1.5;

/** 0 in daylight, 1 at night. */
export function darkness(hour: number): number {
  if (hour < 5 || hour > 21.5) return 1;
  if (hour < 7) return (7 - hour) / 2;
  if (hour > 19) return (hour - 19) / 2.5;
  return 0;
}
