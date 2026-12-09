import { describe, expect, it } from "vitest";
import {
  normalizeReceiptRange,
  parseReceiptDate,
  parseReceiptSupplier,
} from "@/lib/receipt-input";

/**
 * The receipts list reads its filters from the URL, so a hand-edited link is an
 * input like any other: a date the query cannot compare is dropped and a range
 * typed backwards is turned around, not passed to Postgres.
 */

describe("the receipts list filters", () => {
  it("keeps a real calendar date and drops anything else", () => {
    expect(parseReceiptDate("2026-11-02")).toBe("2026-11-02");
    expect(parseReceiptDate(" 2026-11-02 ")).toBe("2026-11-02");

    expect(parseReceiptDate("")).toBe("");
    expect(parseReceiptDate("02/11/2026")).toBe("");
    expect(parseReceiptDate("2026-11")).toBe("");
    // A date field cannot produce this; a typed URL can, and JavaScript would
    // silently read it as 3 March.
    expect(parseReceiptDate("2026-02-31")).toBe("");
    expect(parseReceiptDate("2026-13-01")).toBe("");
    expect(parseReceiptDate(undefined)).toBe("");
  });

  it("takes a supplier id only in the shape the query can bind", () => {
    expect(parseReceiptSupplier("3f2b6c1a-7d4e-4a51-9b0c-1d2e3f4a5b6c")).toBe(
      "3f2b6c1a-7d4e-4a51-9b0c-1d2e3f4a5b6c",
    );
    expect(parseReceiptSupplier("not-a-uuid")).toBe("");
    expect(parseReceiptSupplier("")).toBe("");
  });

  it("turns a backwards range around instead of emptying the list", () => {
    expect(normalizeReceiptRange("2026-11-02", "2026-11-20")).toEqual({
      from: "2026-11-02",
      to: "2026-11-20",
    });
    expect(normalizeReceiptRange("2026-11-20", "2026-11-02")).toEqual({
      from: "2026-11-02",
      to: "2026-11-20",
    });
    // One open end is a bound, not a range to swap.
    expect(normalizeReceiptRange("2026-11-20", "")).toEqual({
      from: "2026-11-20",
      to: "",
    });
    expect(normalizeReceiptRange("", "")).toEqual({ from: "", to: "" });
  });
});
