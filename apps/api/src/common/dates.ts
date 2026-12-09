/** UTC calendar helpers – all "daily" logic uses UTC days. */
export const utcDay = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
export const dayKey = (d = new Date()) => utcDay(d).toISOString().slice(0, 10);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

export type Period = "all" | "daily" | "weekly" | "monthly";
export function periodStart(period: Period, now = new Date()): Date | null {
  const today = utcDay(now);
  if (period === "daily") return today;
  if (period === "weekly") {
    const dow = (today.getUTCDay() + 6) % 7; // Monday = 0
    return addDays(today, -dow);
  }
  if (period === "monthly") return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return null;
}
