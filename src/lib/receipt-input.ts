/**
 * The receipts list's filters (R3, D7): a search term, one supplier and a date
 * range, each optional.
 *
 * The URL is the state, so anything here can arrive from a hand-edited link, not
 * just from the form. Each value is therefore parsed back to what the query can
 * take — a real calendar date, a uuid — and a value that cannot be read is dropped
 * rather than passed on as a string that would make Postgres raise.
 */

const UUID_SHAPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` for a date the query can compare, or "" for no bound. */
export function parseReceiptDate(value: string | undefined | null): string {
  const text = (value ?? "").trim();
  if (!DATE_SHAPE.test(text)) return "";
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "";
  // A date field cannot produce 31 February, but a typed URL can, and JavaScript
  // rolls it to March. Only a date that survives the round trip is kept.
  return date.toISOString().slice(0, 10) === text ? text : "";
}

/** A supplier id from the URL, or "" — the filter is optional. */
export function parseReceiptSupplier(value: string | undefined | null): string {
  const text = (value ?? "").trim();
  return UUID_SHAPE.test(text) ? text : "";
}

/**
 * A range that starts after it ends is a typo, not an empty list: the two bounds
 * swap so the operator sees the range they meant instead of "no receipts".
 */
export function normalizeReceiptRange(
  from: string,
  to: string,
): { from: string; to: string } {
  if (from !== "" && to !== "" && from > to) return { from: to, to: from };
  return { from, to };
}
