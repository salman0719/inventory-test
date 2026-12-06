import { describe, expect, it } from "vitest";
import {
  documentBrandingSchema,
  logoPathMatchesMime,
  logoRecordSchema,
  logoRequestSchema,
  receiptOptionsSchema,
} from "@/lib/branding-input";

/**
 * The settings screen posts text and a small logo, and neither is trusted.
 *
 * These are the rules the table also enforces — an eleven-digit ABN, a lowercase
 * email, a bounded address and footer, PNG or WebP under the bucket's cap — checked
 * here so a refused save is a sentence rather than a constraint violation.
 */

function issue(result: {
  success: boolean;
  error?: { issues: { message: string }[] };
}) {
  return result.error?.issues[0]?.message ?? "";
}

describe("document branding", () => {
  it("treats blank fields as not set, after trimming", () => {
    const parsed = documentBrandingSchema.safeParse({
      address: "   ",
      abn: "",
      email: "  ",
    });

    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual({ address: null, abn: null, email: null });
  });

  it("keeps the address as typed, including its line breaks", () => {
    const parsed = documentBrandingSchema.parse({
      address: "  12 Test Street\nSuburb NSW 2000  ",
      abn: "",
      email: "",
    });

    expect(parsed.address).toBe("12 Test Street\nSuburb NSW 2000");
  });

  it("accepts an ABN printed with spaces and stores the eleven digits", () => {
    const parsed = documentBrandingSchema.parse({
      address: "",
      abn: " 51 824 753 556 ",
      email: "",
    });

    expect(parsed.abn).toBe("51824753556");
  });

  it("refuses an ABN that is not eleven digits", () => {
    const short = documentBrandingSchema.safeParse({
      address: "",
      abn: "51 824 753",
      email: "",
    });
    const letters = documentBrandingSchema.safeParse({
      address: "",
      abn: "5182475355a",
      email: "",
    });

    expect(short.success).toBe(false);
    expect(issue(short)).toContain("11-digit ABN");
    expect(letters.success).toBe(false);
  });

  it("lowercases the contact email, because the column compares it that way", () => {
    const parsed = documentBrandingSchema.parse({
      address: "",
      abn: "",
      email: "  Orders@Example.Invalid ",
    });

    expect(parsed.email).toBe("orders@example.invalid");
  });

  it("refuses an address that is not an email", () => {
    const parsed = documentBrandingSchema.safeParse({
      address: "",
      abn: "",
      email: "orders at example",
    });

    expect(parsed.success).toBe(false);
    expect(issue(parsed)).toContain("orders@example.com");
  });

  it("refuses an address longer than the column allows", () => {
    const parsed = documentBrandingSchema.safeParse({
      address: "a".repeat(501),
      abn: "",
      email: "",
    });

    expect(parsed.success).toBe(false);
    expect(issue(parsed)).toContain("500");
  });
});

describe("receipt options", () => {
  it("stores a blank footer as not set and keeps the three booleans", () => {
    const parsed = receiptOptionsSchema.parse({
      footer: "   ",
      showAmounts: false,
      showEvidence: false,
      showSignatures: true,
    });

    expect(parsed).toEqual({
      footer: null,
      showAmounts: false,
      showEvidence: false,
      showSignatures: true,
    });
  });

  it("refuses a footer longer than the column allows", () => {
    const parsed = receiptOptionsSchema.safeParse({
      footer: "a".repeat(401),
      showAmounts: true,
      showEvidence: true,
      showSignatures: true,
    });

    expect(parsed.success).toBe(false);
    expect(issue(parsed)).toContain("400");
  });
});

describe("logo upload contracts", () => {
  const record = {
    mimeType: "image/png",
    sizeBytes: 2048,
    width: 640,
    height: 160,
    storagePath: "00000000-0000-4000-8000-000000000001/branding/logo-abc.png",
  };

  it("accepts a request inside the bucket's limits", () => {
    expect(logoRequestSchema.safeParse(record).success).toBe(true);
    expect(logoRecordSchema.safeParse(record).success).toBe(true);
  });

  it("refuses JPEG, because the table allows PNG and WebP only", () => {
    const parsed = logoRequestSchema.safeParse({
      ...record,
      mimeType: "image/jpeg",
    });

    expect(parsed.success).toBe(false);
  });

  it("refuses a logo over 300 KB and one wider than the 640 px edge", () => {
    expect(
      logoRequestSchema.safeParse({ ...record, sizeBytes: 307_201 }).success,
    ).toBe(false);
    expect(logoRequestSchema.safeParse({ ...record, width: 641 }).success).toBe(
      false,
    );
  });

  it("requires the stored extension to match the reported type", () => {
    expect(logoPathMatchesMime(record.storagePath, "image/png")).toBe(true);
    expect(logoPathMatchesMime(record.storagePath, "image/webp")).toBe(false);
  });
});
