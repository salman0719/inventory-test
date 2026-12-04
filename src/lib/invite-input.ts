import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

/**
 * Invite-by-link input rules, with no database access so they are unit-testable.
 *
 * The link is a credential for one address (decision 0020, amending 0019): whoever
 * opens it, signed in as that address, joins the business. Only its SHA-256 is
 * stored, so a database read cannot mint a working link, and the raw token exists
 * solely in the page that shows it to the owner.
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

/**
 * Why the database refused a claim, as `claim_business_invite` reports it.
 *
 * Declared here rather than beside the claim so the failure page's mapping can be a
 * pure function of it, with no database import; `src/lib/invites.ts` types its own
 * result with this union.
 */
export const INVITE_CLAIM_REFUSALS = [
  "expired",
  "used",
  "invalid",
  "already-member",
  "wrong-email",
  "forbidden",
] as const;

export type InviteClaimRefusal = (typeof INVITE_CLAIM_REFUSALS)[number];

/**
 * What the failure page explains, one case per thing the person has to do about it.
 *
 * A closed set because `?reason=` arrives from the browser: the page parses it against
 * this list and falls back to `invalid` instead of rendering a value it was handed.
 */
export const INVITE_FAILURE_REASONS = [
  "email",
  "member",
  "pending",
  "expired",
  "invalid",
] as const;

export type InviteFailureReason = (typeof INVITE_FAILURE_REASONS)[number];

export const inviteFailureReasonSchema = z.enum(INVITE_FAILURE_REASONS);

/**
 * The claim's own refusal, as the failure page names it.
 *
 * `22023` covers an expired link and one already used, and neither has a fix on the
 * link, so they share a page. `23505` covers the two account conflicts, which the
 * claim tells apart only by which check it reached: a registration under review is
 * checked before a second employment, so `hasPendingRegistration` — the caller's own
 * request row — decides which one stopped it. A refusal with no explanation of its
 * own (`forbidden`, a token that no longer exists) is the generic invalid link.
 */
export function inviteFailureReason(
  refusal: InviteClaimRefusal,
  hasPendingRegistration: boolean,
): InviteFailureReason {
  switch (refusal) {
    case "wrong-email":
      return "email";
    case "already-member":
      return hasPendingRegistration ? "pending" : "member";
    case "used":
    case "expired":
      return "expired";
    default:
      return "invalid";
  }
}

/** The failure page for a reason; the generic case is the bare path. */
export function inviteFailurePath(reason: InviteFailureReason): string {
  return reason === "invalid"
    ? "/invite/failed"
    : `/invite/failed?reason=${reason}`;
}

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

/**
 * Where a signed-out holder creates the account for a link.
 *
 * Separate from `/register` on purpose: that page files a business registration, and
 * someone joining a team must never be on it. The token is encoded so a mistyped link
 * reaches the page's own "not valid" state instead of a 404.
 */
export function joinPath(token: string): string {
  return `/join/${encodeURIComponent(token)}`;
}

export function inviteExpiry(now: Date = new Date()): Date {
  return new Date(now.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * The address a link is for, normalised to the rule the database stores: trimmed and
 * lowercased, so `Dana@Example.com` and `dana@example.com` are one invite.
 */
export const inviteEmailSchema = z
  .string()
  .trim()
  .max(254, "Keep the address to 254 characters or fewer.")
  .transform((value) => value.toLowerCase())
  .pipe(z.email("Enter the email address the link is for."));

export const inviteCreateSchema = z.object({
  role: inviteRoleSchema,
  email: inviteEmailSchema,
});

export const inviteRefSchema = z.object({
  inviteId: z.guid("Reload the page and try again."),
});

/** The account's address against the link's, both normalised. */
export function sameInviteEmail(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * The address as a holder of the link may see it: the first and last characters of
 * the local part, with the domain intact.
 *
 * It has to be recognisable or it cannot do its job. `codemen.salman+staff2@gmail.com`
 * reads `cod•••ff2@gmail.com`, which tells the person it names that the link is for
 * them and tells someone on another account that it is not. One leading character
 * (`c•••@gmail.com`) fails both: the part that distinguishes a person's own accounts
 * is usually at the end, and `gmail.com` identifies nobody.
 *
 * It stays partial because the token travels — a forwarded link should not publish a
 * full address — so the middle of the local part is dropped and the ends are kept.
 */
export function maskInviteEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "•••";

  const local = email.slice(0, at);
  const domain = email.slice(at);
  if (local.length <= 2) return `${local.slice(0, 1)}•••${domain}`;
  if (local.length <= 5) {
    return `${local.slice(0, 1)}•••${local.slice(-1)}${domain}`;
  }
  return `${local.slice(0, 3)}•••${local.slice(-3)}${domain}`;
}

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
