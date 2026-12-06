import { describe, expect, it } from "vitest";
import { isLogoPath, logoFileId, logoStoragePath } from "@/lib/branding-limits";

/**
 * The logo path is the tenant boundary as well as a file name: the table's check, the
 * storage policy and the route all read it, and a path built for another business or
 * with a foreign extension must not be accepted as an upload result.
 */

const business = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const logo = "33333333-3333-4333-8333-333333333333";

describe("logo storage paths", () => {
  it("builds the documented branding prefix with the type's extension", () => {
    expect(logoStoragePath(business, logo, "image/png")).toBe(
      `${business}/branding/logo-${logo}.png`,
    );
    expect(logoStoragePath(business, logo, "image/webp")).toBe(
      `${business}/branding/logo-${logo}.webp`,
    );
  });

  it("reads back its own path", () => {
    const path = logoStoragePath(business, logo, "image/webp");

    expect(logoFileId(path, business)).toBe(logo);
    expect(isLogoPath(path, business)).toBe(true);
  });

  it("refuses another business's logo, a foreign folder and a traversal", () => {
    const path = logoStoragePath(business, logo, "image/png");

    expect(logoFileId(path, other)).toBeNull();
    expect(
      logoFileId(
        `${business}/purchase-orders/${logo}/logo-${logo}.png`,
        business,
      ),
    ).toBeNull();
    expect(
      logoFileId(`${business}/branding/../logo-${logo}.png`, business),
    ).toBeNull();
    expect(isLogoPath(path, other)).toBe(false);
  });

  it("refuses a JPEG and an uppercase extension the policy would not serve", () => {
    expect(
      logoFileId(`${business}/branding/logo-${logo}.jpg`, business),
    ).toBeNull();
    expect(
      logoFileId(`${business}/branding/logo-${logo}.PNG`, business),
    ).toBeNull();
  });
});
