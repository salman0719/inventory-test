import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  INVITE_TTL_DAYS,
  hashInviteToken,
  inviteCreateSchema,
  inviteExpiry,
  invitePath,
  inviteTokenSchema,
  newInviteToken,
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

describe("inviteCreateSchema", () => {
  it("accepts staff and viewer", () => {
    expect(inviteCreateSchema.safeParse({ role: "staff" }).success).toBe(true);
    expect(inviteCreateSchema.safeParse({ role: "viewer" }).success).toBe(true);
  });

  it("refuses owner: an invite never carries ownership", () => {
    expect(inviteCreateSchema.safeParse({ role: "owner" }).success).toBe(false);
  });
});
