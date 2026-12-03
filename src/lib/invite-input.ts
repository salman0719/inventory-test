import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

/**
 * Invite-by-link input rules, with no database access so they are unit-testable.
 *
 * The link is a bearer credential: whoever opens it first, signed in, joins the
 * business. Only its SHA-256 is stored, so a database read cannot mint a working
 * link, and the raw token exists solely in the page that shows it to the owner.
 * Decision 0019 records why that trade is accepted.
 */
export const INVITE_ROLES = ["staff", "viewer"] as const;

export type InviteRole = (typeof INVITE_ROLES)[number];

export const INVITE_ROLE_LABELS: Record<InviteRole, string> = {
  staff: "Staff",
  viewer: "Viewer",
};

export const inviteRoleSchema = z.enum(INVITE_ROLES, "Choose staff or viewer.");

/** 32 random bytes in base64url: 43 characters, no padding. */
export const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const inviteTokenSchema = z
  .string()
  .trim()
  .regex(INVITE_TOKEN_PATTERN, "That invitation link is not valid.");

/** The stored form. Matches `business_invites_token_hash_check` in migration 0029. */
export const INVITE_TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;

export const INVITE_TOKEN_HASH_REGEX = "^(?:[0-9a-f]{64})$";

/** Days a link stays usable. The database refuses anything over 30. */
export const INVITE_TTL_DAYS = 7;

/** How many unused, unexpired links one business may hold at once. */
export const INVITE_MAX_ACTIVE = 10;

export function newInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Path on this app; the owner copies an absolute URL built from it. */
export function invitePath(token: string): string {
  return `/invite/${token}`;
}

export function inviteExpiry(now: Date = new Date()): Date {
  return new Date(now.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
}

export const inviteCreateSchema = z.object({
  role: inviteRoleSchema,
});

export const inviteRefSchema = z.object({
  inviteId: z.guid("Reload the page and try again."),
});

/** What the invite link's registration form posts: no business name, by design. */
export const inviteRegisterSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Enter your full name.")
    .max(80, "Keep your name to 80 characters or fewer."),
  email: z.email("Enter a valid email address."),
  password: z
    .string()
    .min(8, "Use at least 8 characters.")
    .max(72, "Use 72 characters or fewer."),
  inviteToken: inviteTokenSchema,
});
