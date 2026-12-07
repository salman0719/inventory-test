import type { PoolClient } from "pg";
import { runInTenant, withTenant } from "./db";
import type { PhotoRecord } from "./photo-input";
import { ORDER_PHOTO_BUCKET, PHOTO_URL_SECONDS } from "./photo-limits";
import { supabaseUrl } from "./supabase/env";
import { createSupabaseServerClient } from "./supabase/server";

/**
 * The order photo gallery's data access (S4, R4/R10/R11).
 *
 * A photo is a row on the order plus an object in the private bucket; the row is
 * what the application lists, and the object is what it shows through a short-lived
 * signed URL. Removal deletes the row first — the evidence foreign key refuses it
 * while a receipt cites the photo — and the object follows the row, so no object
 * can outlive a deleted row in a way the gallery would show.
 *
 * The order's own photos are read inside the caller's transaction where there is
 * one, so the panel pays for a single connection.
 */

export type OrderPhoto = {
  id: string;
  caption: string | null;
  width: number;
  height: number;
  createdAt: string;
  createdBy: string | null;
  /** Receipt numbers that cite this photo; any entry refuses removal (R10). */
  citedBy: string[];
  /** A short-lived signed read URL, or null when storage could not sign it. */
  url: string | null;
};

/** The row as stored, with the object path kept server-side. */
export type StoredOrderPhoto = Omit<OrderPhoto, "url"> & {
  storagePath: string;
};

type PhotoRow = {
  id: string;
  storage_path: string;
  caption: string | null;
  width: number;
  height: number;
  created_at: Date;
  created_by: string | null;
  cited_by: string[];
};

function toStoredPhoto(row: PhotoRow): StoredOrderPhoto {
  return {
    id: row.id,
    storagePath: row.storage_path,
    caption: row.caption,
    width: row.width,
    height: row.height,
    createdAt: row.created_at.toISOString(),
    createdBy: row.created_by,
    citedBy: [...row.cited_by].sort(),
  };
}

function withUrl(photo: StoredOrderPhoto, url: string | null): OrderPhoto {
  return {
    id: photo.id,
    caption: photo.caption,
    width: photo.width,
    height: photo.height,
    createdAt: photo.createdAt,
    createdBy: photo.createdBy,
    citedBy: photo.citedBy,
    url,
  };
}

export async function listOrderPhotos(
  userId: string,
  businessId: string,
  orderId: string,
  client?: PoolClient,
): Promise<StoredOrderPhoto[]> {
  return runInTenant(userId, client, async (client) => {
    const result = await client.query<PhotoRow>(
      `select a.id, a.storage_path, a.caption, a.width, a.height,
              a.created_at, a.created_by,
              coalesce(
                array_agg(distinct r.receipt_number)
                  filter (where r.receipt_number is not null),
                '{}'
              ) as cited_by
         from purchase_order_attachments a
         left join purchase_receipt_line_evidence e
           on e.business_id = a.business_id and e.attachment_id = a.id
         left join purchase_receipt_lines rl
           on rl.business_id = e.business_id and rl.id = e.receipt_line_id
         left join purchase_receipts r
           on r.business_id = rl.business_id and r.id = rl.receipt_id
        where a.business_id = $1 and a.purchase_order_id = $2
        group by a.id
        order by a.created_at, a.id`,
      [businessId, orderId],
    );
    return result.rows.map(toStoredPhoto);
  });
}

export async function countOrderPhotos(
  userId: string,
  businessId: string,
  orderId: string,
): Promise<number> {
  return withTenant(userId, async (client) => {
    const result = await client.query<{ n: number }>(
      `select count(*)::int as n
         from purchase_order_attachments
        where business_id = $1 and purchase_order_id = $2`,
      [businessId, orderId],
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

/**
 * One photo's object path, when the photo belongs to this business.
 *
 * A gallery link has to outlive the short-lived URL it was rendered with, so the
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
           (business_id, purchase_order_id, storage_path, mime_type,
            size_bytes, width, height, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8)
         returning id, storage_path, caption, width, height, created_at,
                   created_by`,
        [
          businessId,
          orderId,
          input.storagePath,
          input.mimeType,
          input.sizeBytes,
          input.width,
          input.height,
          input.createdBy,
        ],
      );
      const row = result.rows[0];
      return row ? toStoredPhoto({ ...row, cited_by: [] }) : null;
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
 * The citation check gives the gallery the receipt number to print, and the
 * evidence foreign key is the backstop if a receipt is written between the check
 * and the delete: the row stays, so its object is never taken out from under a
 * receipt (R10).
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
           from purchase_order_attachments a
           join purchase_receipt_line_evidence e
             on e.business_id = a.business_id and e.attachment_id = a.id
           join purchase_receipt_lines rl
             on rl.business_id = e.business_id and rl.id = e.receipt_line_id
           join purchase_receipts r
             on r.business_id = rl.business_id and r.id = rl.receipt_id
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
    // The row is the record; an orphaned object cannot appear in the gallery.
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

/** The same batch, attached to the order photos a panel or a sheet renders. */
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
