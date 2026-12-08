import type { PoolClient } from "pg";
import { runInTenant, withTenant } from "./db";
import type { PhotoRecord } from "./photo-input";
import { ORDER_PHOTO_BUCKET, PHOTO_URL_SECONDS } from "./photo-limits";
import { supabaseUrl } from "./supabase/env";
import { createSupabaseServerClient } from "./supabase/server";

/**
 * The order photo data access (S4, R4/R5/R10/R11).
 *
 * A photo is a row on the order plus an object in the private bucket; the row is
 * what the application lists, and the object is what it shows through a short-lived
 * signed URL. A photo has exactly one scope: the order line it was taken for, or —
 * with no line — the delivery as a whole. That is what the receiving form groups by
 * and what the receipt prints under.
 *
 * Only *pending* photos are listed here: those no receipt cites yet. A cited photo
 * belongs to the receipt that holds it, so the receiving form starts empty and
 * uploads the next delivery's evidence; a photo that was added but never received
 * stays pending and comes back with the form, so nothing is stranded.
 *
 * Removal deletes the row first — the evidence foreign keys refuse it while a
 * receipt cites the photo — and the object follows the row, so no object can
 * outlive a deleted row in a way a screen would show.
 */

export type OrderPhoto = {
  id: string;
  /** The line this photo was taken for; null means the delivery as a whole. */
  lineId: string | null;
  caption: string | null;
  width: number;
  height: number;
  createdAt: string;
  createdBy: string | null;
  /** A short-lived signed read URL, or null when storage could not sign it. */
  url: string | null;
};

/** The row as stored, with the object path kept server-side. */
export type StoredOrderPhoto = Omit<OrderPhoto, "url"> & {
  storagePath: string;
};

type PhotoRow = {
  id: string;
  purchase_order_line_id: string | null;
  storage_path: string;
  caption: string | null;
  width: number;
  height: number;
  created_at: Date;
  created_by: string | null;
};

function toStoredPhoto(row: PhotoRow): StoredOrderPhoto {
  return {
    id: row.id,
    lineId: row.purchase_order_line_id,
    storagePath: row.storage_path,
    caption: row.caption,
    width: row.width,
    height: row.height,
    createdAt: row.created_at.toISOString(),
    createdBy: row.created_by,
  };
}

function withUrl(photo: StoredOrderPhoto, url: string | null): OrderPhoto {
  return {
    id: photo.id,
    lineId: photo.lineId,
    caption: photo.caption,
    width: photo.width,
    height: photo.height,
    createdAt: photo.createdAt,
    createdBy: photo.createdBy,
    url,
  };
}

/** The photos no receipt cites: the ones the next delivery can still use. */
export async function listOrderPhotos(
  userId: string,
  businessId: string,
  orderId: string,
  client?: PoolClient,
): Promise<StoredOrderPhoto[]> {
  return runInTenant(userId, client, async (client) => {
    const result = await client.query<PhotoRow>(
      `select a.id, a.purchase_order_line_id, a.storage_path, a.caption,
              a.width, a.height, a.created_at, a.created_by
         from purchase_order_attachments a
        where a.business_id = $1
          and a.purchase_order_id = $2
          and not exists (
            select 1 from purchase_receipt_line_evidence e
             where e.business_id = a.business_id and e.attachment_id = a.id
          )
          and not exists (
            select 1 from purchase_receipt_photos p
             where p.business_id = a.business_id and p.attachment_id = a.id
          )
        order by a.created_at, a.id`,
      [businessId, orderId],
    );
    return result.rows.map(toStoredPhoto);
  });
}

/**
 * How many pending photos the delivery (or one line of it) already carries. A cited
 * photo is not counted: it belongs to the receipt that holds it, not to this one.
 */
export async function countPendingPhotos(
  userId: string,
  businessId: string,
  orderId: string,
  lineId: string | null,
): Promise<number> {
  return withTenant(userId, async (client) => {
    const result = await client.query<{ n: number }>(
      `select count(*)::int as n
         from purchase_order_attachments a
        where a.business_id = $1
          and a.purchase_order_id = $2
          and a.purchase_order_line_id is not distinct from $3::uuid
          and not exists (
            select 1 from purchase_receipt_line_evidence e
             where e.business_id = a.business_id and e.attachment_id = a.id
          )
          and not exists (
            select 1 from purchase_receipt_photos p
             where p.business_id = a.business_id and p.attachment_id = a.id
          )`,
      [businessId, orderId, lineId],
    );
    return result.rows[0]?.n ?? 0;
  });
}

/**
 * Whether this order exists in the business the session selected.
 *
 * A photo path names its business and order, so a request that skips this check
 * would still be refused by the table's checks — this turns that refusal into a
 * sentence before a URL is signed.
 */
export async function orderAcceptsPhotos(
  userId: string,
  businessId: string,
  orderId: string,
): Promise<boolean> {
  return withTenant(userId, async (client) => {
    const result = await client.query(
      `select 1 from purchase_orders where business_id = $1 and id = $2`,
      [businessId, orderId],
    );
    return result.rowCount === 1;
  });
}

/** Whether the line a photo is being taken for is on this order. */
export async function orderLineAcceptsPhotos(
  userId: string,
  businessId: string,
  orderId: string,
  lineId: string,
): Promise<boolean> {
  return withTenant(userId, async (client) => {
    const result = await client.query(
      `select 1
         from purchase_order_lines l
        where l.business_id = $1 and l.purchase_order_id = $2 and l.id = $3`,
      [businessId, orderId, lineId],
    );
    return result.rowCount === 1;
  });
}

/**
 * One photo's object path, when the photo belongs to this business.
 *
 * A link to a photo has to outlive the short-lived URL it was rendered with, so the
 * link names the photo row and the route signs the object when it is clicked.
 * `null` covers both a photo in another business and an id that no longer exists:
 * the tenant policy is what hides the first, and the caller answers them alike.
 */
export async function findOrderPhotoPath(
  userId: string,
  businessId: string,
  photoId: string,
): Promise<string | null> {
  return withTenant(userId, async (client) => {
    const result = await client.query<{ storage_path: string }>(
      `select storage_path
         from purchase_order_attachments
        where business_id = $1 and id = $2`,
      [businessId, photoId],
    );
    return result.rows[0]?.storage_path ?? null;
  });
}

function writeError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  if (code === "23505") return "That photo is already on this order.";
  if (code === "23503") return "That photo is not on this order.";
  if (code === "23514") return "That photo does not fit the order's limits.";
  if (code === "42501") {
    return "Only owners and staff can change an order's photos.";
  }
  return "That photo could not be saved. Try again.";
}

export async function addOrderPhoto(
  userId: string,
  businessId: string,
  orderId: string,
  input: PhotoRecord & { createdBy: string },
): Promise<
  { ok: true; photo: StoredOrderPhoto } | { ok: false; error: string }
> {
  try {
    const photo = await withTenant(userId, async (client) => {
      const result = await client.query<PhotoRow>(
        `insert into purchase_order_attachments
           (business_id, purchase_order_id, purchase_order_line_id, storage_path,
            mime_type, size_bytes, width, height, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         returning id, purchase_order_line_id, storage_path, caption, width,
                   height, created_at, created_by`,
        [
          businessId,
          orderId,
          input.lineId ?? null,
          input.storagePath,
          input.mimeType,
          input.sizeBytes,
          input.width,
          input.height,
          input.createdBy,
        ],
      );
      const row = result.rows[0];
      return row ? toStoredPhoto(row) : null;
    });

    if (!photo) return { ok: false, error: "That photo could not be saved." };
    return { ok: true, photo };
  } catch (error) {
    return { ok: false, error: writeError(error) };
  }
}

/**
 * Remove one photo from an order.
 *
 * The citation check gives the receiving form the receipt number to print, and the
 * evidence foreign keys are the backstop if a receipt is written between the check
 * and the delete: the row stays, so its object is never taken out from under a
 * receipt (R10). Both citations are checked — a line photo is cited by a receipt
 * line, a delivery photo by the receipt itself.
 */
export async function removeOrderPhoto(
  userId: string,
  businessId: string,
  orderId: string,
  photoId: string,
): Promise<{ ok: true; storagePath: string } | { ok: false; error: string }> {
  try {
    return await withTenant(userId, async (client) => {
      const cited = await client.query<{ receipt_number: string }>(
        `select distinct r.receipt_number
           from (
             select rl.business_id, e.attachment_id, rl.receipt_id
               from purchase_receipt_line_evidence e
               join purchase_receipt_lines rl
                 on rl.business_id = e.business_id
                and rl.id = e.receipt_line_id
             union
             select p.business_id, p.attachment_id, p.receipt_id
               from purchase_receipt_photos p
           ) c
           join purchase_receipts r
             on r.business_id = c.business_id and r.id = c.receipt_id
           join purchase_order_attachments a
             on a.business_id = c.business_id and a.id = c.attachment_id
          where a.business_id = $1
            and a.purchase_order_id = $2
            and a.id = $3
          order by r.receipt_number`,
        [businessId, orderId, photoId],
      );

      if (cited.rows.length > 0) {
        const numbers = cited.rows.map((row) => row.receipt_number).join(", ");
        return {
          ok: false as const,
          error: `Used by ${numbers}. A photo a receipt cites stays on the order.`,
        };
      }

      const deleted = await client.query<{ storage_path: string }>(
        `delete from purchase_order_attachments
          where business_id = $1 and purchase_order_id = $2 and id = $3
          returning storage_path`,
        [businessId, orderId, photoId],
      );
      const path = deleted.rows[0]?.storage_path;
      if (!path) {
        return {
          ok: false as const,
          error: "That photo is no longer on this order.",
        };
      }
      return { ok: true as const, storagePath: path };
    });
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === "23503") {
      return {
        ok: false,
        error: "Used by a receipt. A photo a receipt cites stays on the order.",
      };
    }
    if (code === "42501") {
      return {
        ok: false,
        error: "A staff member can remove only the photos they added.",
      };
    }
    return { ok: false, error: "That photo could not be removed. Try again." };
  }
}

/**
 * Confirm the object the browser says it uploaded is really there.
 *
 * The bucket enforces the byte and type limits; this reads back the stored size so
 * a row cannot claim a size the object does not have. A storage outage reads as a
 * failed upload rather than a silent empty photo.
 */
export async function verifyUploadedPhoto(
  storagePath: string,
  expectedBytes: number,
  /** What the caller calls the object, so a logo does not read as a photo. */
  label = "photo",
): Promise<string | null> {
  try {
    const supabase = await createSupabaseServerClient();
    const folder = storagePath.slice(0, storagePath.lastIndexOf("/"));
    const name = storagePath.slice(storagePath.lastIndexOf("/") + 1);

    const { data, error } = await supabase.storage
      .from(ORDER_PHOTO_BUCKET)
      .list(folder, { limit: 100, search: name });

    if (error) return `The ${label} did not finish uploading. Try again.`;

    const object = data?.find((entry) => entry.name === name);
    if (!object) return `The ${label} did not finish uploading. Try again.`;

    const size = (object.metadata as { size?: unknown } | null)?.size;
    if (typeof size === "number" && size !== expectedBytes) {
      return `The uploaded ${label} did not match what was prepared. Try again.`;
    }
    return null;
  } catch {
    return `The ${label} could not be checked. Try again.`;
  }
}

/** Best effort: a leftover object is private and unreferenced, never shown. */
export async function removeUploadedPhoto(storagePath: string): Promise<void> {
  try {
    const supabase = await createSupabaseServerClient();
    await supabase.storage.from(ORDER_PHOTO_BUCKET).remove([storagePath]);
  } catch {
    // The row is the record; an orphaned object cannot appear in a screen.
  }
}

/**
 * Sign a batch of object paths, as a map from path to URL.
 *
 * Signing is per request and never stored. A storage that cannot answer returns an
 * empty map, so the caller renders its captions without an image rather than
 * failing the whole screen.
 */
export async function signPhotoPaths(
  storagePaths: string[],
): Promise<Map<string, string>> {
  if (storagePaths.length === 0) return new Map();

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.storage
      .from(ORDER_PHOTO_BUCKET)
      .createSignedUrls(storagePaths, PHOTO_URL_SECONDS);

    if (error || !data) return new Map();

    const signed = new Map<string, string>();
    for (const item of data) {
      // A failed item in the batch comes back with a null URL rather than an error.
      if (item.path && typeof item.signedUrl === "string") {
        signed.set(item.path, item.signedUrl);
      }
    }
    return signed;
  } catch {
    return new Map();
  }
}

/** The same batch, attached to the order photos a screen or a sheet renders. */
export async function signOrderPhotoUrls(
  photos: StoredOrderPhoto[],
): Promise<OrderPhoto[]> {
  if (photos.length === 0) return [];

  const signed = await signPhotoPaths(photos.map((photo) => photo.storagePath));
  return photos.map((photo) =>
    withUrl(photo, signed.get(photo.storagePath) ?? null),
  );
}

/** The URL a signed upload is PUT to, built from the token the route returned. */
export function signedUploadUrl(storagePath: string, token: string): string {
  return `${supabaseUrl()}/storage/v1/object/upload/sign/${ORDER_PHOTO_BUCKET}/${storagePath}?token=${encodeURIComponent(token)}`;
}
