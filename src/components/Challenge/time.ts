/** Dates as the Challenge words them. */

/** "6 Dec 2026" for a moment, in the visitor's own time zone. */
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
