/** Dates and waits as the Challenge words them. */

/** "Sunday 6 December" for a YYYY-MM-DD day (the Daily Challenge's date, Albanian time). */
export function formatDay(day: string, withWeekday = true): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    weekday: withWeekday ? "long" : undefined,
    day: "numeric",
    month: "long",
  });
}

/** "6 Dec 2026" for a moment, in the visitor's own time zone. */
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** How long until something: "5 h 12 min", "12 min", "under a minute". */
export function formatWait(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes <= 1) return "under a minute";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
