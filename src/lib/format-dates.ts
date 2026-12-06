/**
 * The two date shapes the app prints, in one place.
 *
 * The order panel and the receipt document describe the same delivery, so they read
 * the same date the same way; when the two had their own copies the wording drifted.
 */

/** A timestamp as "2 Dec 2026, 9:41 am" — a moment, for a receipt or an order. */
export function formatMoment(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-AU", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

/** A timestamp as "2 Nov": the row has room for the day, not the minute. */
export function formatShortDay(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "short",
  }).format(date);
}

/** A date column (`YYYY-MM-DD`) as "2 Dec 2026", without a time. */
export function formatDay(value: string | null): string {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-AU", { dateStyle: "medium" }).format(date);
}
