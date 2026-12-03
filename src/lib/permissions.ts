/**
 * Tenant roles, and the one place that decides what each may do.
 *
 * The role comes from `business_members` through the active business; it is never
 * read from a form or a cookie. Money is owner-only (decision 0018), so a screen or
 * a server action asks these predicates instead of spelling `role !== "viewer"` by
 * hand — a rule repeated in every screen drifts.
 */
export type Role = "owner" | "staff" | "viewer";

/** Prices, costs, stock value, order totals and the valuation report. */
export function canSeePrices(role: Role): boolean {
  return role === "owner";
}

/** Stock in/out, wastage, adjustments, receiving a delivery, counting a stocktake. */
export function canWriteStock(role: Role): boolean {
  return role !== "viewer";
}

/** Products, suppliers and categories. Staff edit these without any price field. */
export function canEditCatalogue(role: Role): boolean {
  return role !== "viewer";
}

/** Create, edit, send, cancel or close a purchase order; create a reorder draft. */
export function canManageOrders(role: Role): boolean {
  return role === "owner";
}

/** Change a member's role or remove them from the business. */
export function canManageTeam(role: Role): boolean {
  return role === "owner";
}

/** Imports carry prices, so they stay with the owner. */
export function canImport(role: Role): boolean {
  return role === "owner";
}

/** A viewer reads quantities on screen; no report leaves the app for them. */
export function canExportReports(role: Role): boolean {
  return role !== "viewer";
}
