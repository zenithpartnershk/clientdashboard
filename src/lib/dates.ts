// Calendar-day helpers. Days are YYYY-MM-DD strings in the report timezone.
export const ymd = (d: Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
export const addDays = (day: string, n: number) => new Date(Date.parse(day + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
export const diffDays = (a: string, b: string) => Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86_400_000);
/** Monday of the week that holds `day`. */
export const mondayOf = (day: string) => addDays(day, -((new Date(day + "T00:00:00Z").getUTCDay() + 6) % 7));
/** UTC instant of 00:00 on a calendar day in a timezone. */
export function dayStart(day: string, tz: string): Date {
  const guess = new Date(day + "T00:00:00Z");
  const shown = new Date(new Intl.DateTimeFormat("sv-SE", { timeZone: tz, dateStyle: "short", timeStyle: "medium" }).format(guess).replace(" ", "T") + "Z");
  return new Date(guess.getTime() - (shown.getTime() - guess.getTime()));
}
