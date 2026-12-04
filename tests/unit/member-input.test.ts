import { describe, expect, it } from "vitest";
import {
  MEMBER_ROLES,
  MEMBER_ROLE_LABELS,
  memberChangeSchema,
  memberRefSchema,
} from "@/lib/member-input";

const USER = "11111111-1111-4111-8111-111111111111";

describe("member input", () => {
  it("accepts the three roles decision 0018 defines", () => {
    for (const role of MEMBER_ROLES) {
      expect(memberChangeSchema.safeParse({ userId: USER, role }).success).toBe(
        true,
      );
      expect(MEMBER_ROLE_LABELS[role]).toBeTruthy();
    }
    expect(MEMBER_ROLES).toEqual(["owner", "staff", "viewer"]);
  });

  it("refuses a role that is not in the matrix", () => {
    const parsed = memberChangeSchema.safeParse({
      userId: USER,
      role: "manager",
    });
    expect(parsed.success).toBe(false);
  });

  it("accepts a seeded account id that is not an RFC versioned uuid", () => {
    // The demo seed's ids carry no version or variant nibble. zod's `uuid()` refuses
    // them, which made removing or renaming a seeded member fail with "Reload the page
    // and try again." before the action ever reached the function.
    const seeded = "cccccccc-cccc-cccc-cccc-cccccccccccc";
    expect(memberRefSchema.safeParse({ userId: seeded }).success).toBe(true);
    expect(
      memberChangeSchema.safeParse({ userId: seeded, role: "staff" }).success,
    ).toBe(true);
  });

  it("refuses a member id that is not a uuid", () => {
    expect(memberRefSchema.safeParse({ userId: "not-a-uuid" }).success).toBe(
      false,
    );
    expect(memberRefSchema.safeParse({ userId: USER }).success).toBe(true);
  });
});
