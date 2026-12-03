import { describe, expect, it } from "vitest";
import {
  canEditCatalogue,
  canExportReports,
  canImport,
  canManageOrders,
  canManageTeam,
  canSeePrices,
  canWriteStock,
} from "@/lib/permissions";

/**
 * Decision 0018: money is owner-only; staff operates the stock and edits the
 * catalogue without prices; a viewer only reads.
 */
describe("tenant role predicates", () => {
  it("gives money to the owner only", () => {
    expect(canSeePrices("owner")).toBe(true);
    expect(canSeePrices("staff")).toBe(false);
    expect(canSeePrices("viewer")).toBe(false);
  });

  it("lets owners and staff write stock, but not viewers", () => {
    expect(canWriteStock("owner")).toBe(true);
    expect(canWriteStock("staff")).toBe(true);
    expect(canWriteStock("viewer")).toBe(false);
  });

  it("lets owners and staff edit the catalogue", () => {
    expect(canEditCatalogue("owner")).toBe(true);
    expect(canEditCatalogue("staff")).toBe(true);
    expect(canEditCatalogue("viewer")).toBe(false);
  });

  it("keeps orders and team changes with the owner", () => {
    for (const role of ["owner", "staff", "viewer"] as const) {
      expect(canManageOrders(role)).toBe(role === "owner");
      expect(canManageTeam(role)).toBe(role === "owner");
      expect(canImport(role)).toBe(role === "owner");
    }
  });

  it("lets staff export quantity reports and refuses viewers", () => {
    expect(canExportReports("owner")).toBe(true);
    expect(canExportReports("staff")).toBe(true);
    expect(canExportReports("viewer")).toBe(false);
  });
});
