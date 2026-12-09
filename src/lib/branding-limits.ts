/**
 * What the business logo is allowed to be (R6, D8), in one place so the browser, the
 * server action, the storage bucket and the tests agree.
 *
 * No zod here: the uploader imports this module into the client bundle, and the
 * schemas that validate a request live on the server side of the boundary
 * (`./branding-input`).
 *
 * The logo is the business mark and carries to emails and shared pages later, so it
 * is not a receipt-only asset. A PNG or WebP at a 640 px longest edge covers the
 * roughly 480 × 160 target at 2× without storing a screenshot of a screenshot. SVG is
 * refused on purpose: it can carry script and would be served from the app origin.
 */

import { ORDER_PHOTO_BUCKET } from "./photo-limits";

/** The private bucket both the migration and the routes name. */
export const BRANDING_BUCKET = ORDER_PHOTO_BUCKET;

/** PNG and WebP only (D8); the table's check allows the same two. */
export const LOGO_MIME_TYPES = ["image/png", "image/webp"] as const;

export type LogoMimeType = (typeof LOGO_MIME_TYPES)[number];

/** The bucket's own cap, so a logo can never be a document-sized file. */
export const LOGO_MAX_BYTES = 307_200;

/** The longest edge after downscaling; enough for the 2× target of 480 × 160. */
export const LOGO_MAX_EDGE = 640;

/** The guard against picking the wrong file, not a quality bar. */
export const LOGO_MAX_SOURCE_BYTES = 2 * 1024 * 1024;

/** Edges tried in order until the encoded logo fits under the bucket's cap. */
export const LOGO_SCALE_STEPS = [1, 0.8, 0.6, 0.45] as const;

/** The extension the path and the stored MIME type must agree on. */
export function logoExtension(mimeType: LogoMimeType): "png" | "webp" {
  return mimeType === "image/webp" ? "webp" : "png";
}

/**
 * `{business_id}/branding/logo-{uuid}.{ext}` — the shape the table's check and the
 * storage policy require, built here so a caller never types it.
 *
 * The uuid is per upload rather than a fixed `logo.png`: a replaced logo is a new
 * object, so a signed URL cannot serve the old picture from a cache that keyed on
 * the path.
 */
export function logoStoragePath(
  businessId: string,
  logoId: string,
  mimeType: LogoMimeType,
): string {
  return `${businessId}/branding/logo-${logoId}.${logoExtension(mimeType)}`;
}

/**
 * The logo id when `path` is a logo of this business, otherwise null.
 *
 * Prefix comparison rather than a built regex, so a business id can never be read as
 * a pattern. The file name keeps the policy's strict shape, which is what stops
 * `../` and a foreign extension from being accepted as an upload result.
 */
export function logoFileId(path: string, businessId: string): string | null {
  const prefix = `${businessId}/branding/`;
  if (!path.startsWith(prefix)) return null;

  const match =
    /^logo-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(png|webp)$/.exec(
      path.slice(prefix.length),
    );
  return match?.[1] ?? null;
}

export function isLogoPath(path: string, businessId: string): boolean {
  return logoFileId(path, businessId) !== null;
}
