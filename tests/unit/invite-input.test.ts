import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  INVITE_TTL_DAYS,
  hashInviteToken,
  inviteCreateSchema,
  inviteEmailSchema,
  inviteExpiry,
  inviteFailurePath,
  inviteFailureReason,
  inviteFailureReasonSchema,
  invitePath,
  inviteTokenSchema,
  joinPath,
  maskInviteEmail,
  newInviteToken,
  sameInviteEmail,
} from "../../src/lib/invite-input";

describe("invite tokens", () => {
  it("makes a 43-character base64url token every time", () => {
    const tokens = new Set(Array.from({ length: 50 }, () => newInviteToken()));
    expect(tokens.size).toBe(50);
    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    }
  });

  it("stores a SHA-256 hash, never the token", () => {
    const token = newInviteToken();
    const hash = hashInviteToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(hash).not.toBe(token);
    expect(hashInviteToken(token)).toBe(hash);
    expect(hashInviteToken(newInviteToken())).not.toBe(hash);
  });

  it("expires seven days after minting", () => {
    const now = new Date("2026-12-03T00:00:00.000Z");
    expect(inviteExpiry(now).toISOString()).toBe("2026-12-10T00:00:00.000Z");
    expect(INVITE_TTL_DAYS).toBe(7);
  });

  it("builds the path the owner copies", () => {
    expect(invitePath("abc")).toBe("/invite/abc");
  });

  it("builds the joiner's own route, encoded", () => {
    expect(joinPath("abc")).toBe("/join/abc");
    // A mistyped link has to reach the page's "not valid" state, not a 404.
    expect(joinPath("a/b")).toBe("/join/a%2Fb");
  });
});

describe("inviteTokenSchema", () => {
  it("accepts a minted token", () => {
    expect(inviteTokenSchema.safeParse(newInviteToken()).success).toBe(true);
  });

  it("refuses a truncated or padded token", () => {
    for (const value of ["", "abc", `${newInviteToken()}=`, "a".repeat(64)]) {
      expect(inviteTokenSchema.safeParse(value).success).toBe(false);
    }
  });
});

describe("inviteEmailSchema", () => {
  it("trims and lowercases the address the link is for", () => {
    const parsed = inviteEmailSchema.safeParse("  Dana@Example.COM ");
    expect(parsed.success).toBe(true);
    expect(parsed.data).toBe("dana@example.com");
  });

  it("refuses something that is not an address", () => {
    for (const value of ["", "   ", "dana", "dana@", "dana@example"]) {
      expect(inviteEmailSchema.safeParse(value).success).toBe(false);
    }
  });
});

describe("sameInviteEmail", () => {
  it("compares addresses without caring about case or padding", () => {
    expect(sameInviteEmail("dana@example.com", "DANA@example.com ")).toBe(true);
    expect(sameInviteEmail("dana@example.com", "sam@example.com")).toBe(false);
  });
});

describe("maskInviteEmail", () => {
  it("keeps the ends of the local part and the whole domain", () => {
    expect(maskInviteEmail("codemen.salman+staff2@gmail.com")).toBe(
      "cod•••ff2@gmail.com",
    );
    expect(maskInviteEmail("s.malik@company.com.au")).toBe(
      "s.m•••lik@company.com.au",
    );
    expect(maskInviteEmail("dana@example.com")).toBe("d•••a@example.com");
    expect(maskInviteEmail("sam@x.io")).toBe("s•••m@x.io");
    expect(maskInviteEmail("a@x.io")).toBe("a•••@x.io");
  });

  it("is recognisable to the person it names", () => {
    // Two accounts of one person that differ only in their suffix must not look the
    // same, or the hint cannot tell them which one the link is for.
    expect(maskInviteEmail("codemen.salman+staff1@gmail.com")).not.toBe(
      maskInviteEmail("codemen.salman+staff2@gmail.com"),
    );
    expect(maskInviteEmail("dana.work@acme.test")).not.toBe(
      maskInviteEmail("dana.home@acme.test"),
    );
  });

  it("never returns the whole local part", () => {
    for (const address of [
      "codemen.salman+staff2@gmail.com",
      "dana@example.com",
      "sam@x.io",
    ]) {
      const local = address.slice(0, address.lastIndexOf("@"));
      expect(maskInviteEmail(address)).not.toContain(local);
    }
  });
});

describe("inviteFailureReason", () => {
  it("gives the wrong address its own page", () => {
    expect(inviteFailureReason("wrong-email", false)).toBe("email");
  });

  it("splits the one 23505 into the two conflicts behind it", () => {
    // The claim refuses a registration under review before it looks at memberships,
    // so the caller's pending row is what stopped a link with an existing account.
    expect(inviteFailureReason("already-member", true)).toBe("pending");
    expect(inviteFailureReason("already-member", false)).toBe("member");
  });

  it("gives an expired link and a used one the same page", () => {
    // Both are 22023 and neither is fixed by anything on the link.
    expect(inviteFailureReason("used", false)).toBe("expired");
    expect(inviteFailureReason("expired", false)).toBe("expired");
  });

  it("falls back to the generic invalid link when there is nothing to explain", () => {
    expect(inviteFailureReason("invalid", false)).toBe("invalid");
    expect(inviteFailureReason("forbidden", false)).toBe("invalid");
  });
});

describe("inviteFailurePath", () => {
  it("names the reason, except the generic case", () => {
    expect(inviteFailurePath("member")).toBe("/invite/failed?reason=member");
    expect(inviteFailurePath("pending")).toBe("/invite/failed?reason=pending");
    expect(inviteFailurePath("invalid")).toBe("/invite/failed");
  });

  it("parses only the reasons the page has copy for", () => {
    expect(inviteFailureReasonSchema.safeParse("pending").success).toBe(true);
    for (const value of [undefined, "", "PENDING", "already-member", "other"]) {
      expect(inviteFailureReasonSchema.safeParse(value).success).toBe(false);
    }
  });
});

describe("inviteCreateSchema", () => {
  it("accepts staff and viewer with an address", () => {
    expect(
      inviteCreateSchema.safeParse({ role: "staff", email: "dana@example.com" })
        .success,
    ).toBe(true);
    expect(
      inviteCreateSchema.safeParse({ role: "viewer", email: "sam@example.com" })
        .success,
    ).toBe(true);
  });

  it("refuses owner: an invite never carries ownership", () => {
    expect(
      inviteCreateSchema.safeParse({ role: "owner", email: "dana@example.com" })
        .success,
    ).toBe(false);
  });

  it("refuses a link with no address", () => {
    expect(inviteCreateSchema.safeParse({ role: "staff" }).success).toBe(false);
    expect(
      inviteCreateSchema.safeParse({ role: "staff", email: "" }).success,
    ).toBe(false);
  });
});
