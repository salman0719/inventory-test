import { z } from "zod";

/**
 * The role choices a form may post. `owner`, `staff` and `viewer` are the database
 * check values from decision 0018; a fourth role would be added here and in 0027.
 */
export const MEMBER_ROLES = ["owner", "staff", "viewer"] as const;

export type MemberRole = (typeof MEMBER_ROLES)[number];

export const memberRoleSchema = z.enum(MEMBER_ROLES);

// `guid`, not `uuid`: the demo seed's accounts (`aaaaaaaa-…`, `cccccccc-…`) are opaque
// database ids whose version and variant nibbles are not RFC 4122, and zod's `uuid()`
// refuses those — so removing or renaming a seeded member failed before reaching the
// function with "Reload the page and try again."
export const memberChangeSchema = z.object({
  userId: z.guid("Choose a member."),
  role: memberRoleSchema,
});

export const memberRefSchema = z.object({
  userId: z.guid("Choose a member."),
});

export const MEMBER_ROLE_LABELS: Record<MemberRole, string> = {
  owner: "Owner",
  staff: "Staff",
  viewer: "Viewer",
};
