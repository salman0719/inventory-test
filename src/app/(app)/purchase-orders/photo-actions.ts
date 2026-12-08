"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getActiveBusiness } from "@/lib/businesses";
import {
  addOrderPhoto,
  countPendingPhotos,
  orderAcceptsPhotos,
  orderLineAcceptsPhotos,
  removeOrderPhoto,
  removeUploadedPhoto,
  signOrderPhotoUrls,
  signedUploadUrl,
  verifyUploadedPhoto,
} from "@/lib/order-photos";
import {
  photoPathMatchesMime,
  photoRecordSchema,
  photoRemoveSchema,
  photoUploadRequestSchema,
  type PhotoActionResult,
  type PhotoUploadTarget,
} from "@/lib/photo-input";
import {
  isOrderPhotoPath,
  MAX_DELIVERY_PHOTOS,
  MAX_LINE_PHOTOS,
  ORDER_PHOTO_BUCKET,
  photoStoragePath,
} from "@/lib/photo-limits";
import { canWriteStock } from "@/lib/permissions";
import { getSessionUser } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * The receiving form's photo writes (S4, R4/R5/R10/R11).
 *
 * Uploading is three steps so the browser never holds a privileged key: ask for a
 * path and a short-lived signed upload URL, PUT the downscaled bytes there, then
 * report the result. The report is verified against the object before a row exists,
 * and the business always comes from the session, never from the request.
 *
 * A photo is taken for one line or for the delivery as a whole, so the request says
 * which. The cap follows the scope — two per line, three per delivery — and counts
 * only photos no receipt cites yet, because a cited photo belongs to the receipt
 * that holds it and this form is collecting the next delivery.
 *
 * Removing deletes the row first: the evidence foreign keys are what refuse a cited
 * photo, and the object is removed only after the row is gone.
 */

type Session = { userId: string; businessId: string };

async function readSession(): Promise<
  { ok: true; session: Session } | { ok: false; error: string }
> {
  const user = await getSessionUser();
  if (!user)
    return { ok: false, error: "Sign in to change an order's photos." };

  const { active } = await getActiveBusiness(user.id);
  if (!active) return { ok: false, error: "No business is selected." };
  if (!canWriteStock(active.role)) {
    return { ok: false, error: "Only owners and staff can change photos." };
  }

  return { ok: true, session: { userId: user.id, businessId: active.id } };
}

/** The sentence a full scope gives: which limit was reached and what to do. */
function fullScopeError(lineId: string | undefined): string {
  return lineId
    ? `This line already has ${MAX_LINE_PHOTOS} photos. Remove one first.`
    : `This delivery already has ${MAX_DELIVERY_PHOTOS} photos. Remove one first.`;
}

export async function requestPhotoUpload(
  input: unknown,
): Promise<PhotoUploadTarget> {
  const auth = await readSession();
  if (!auth.ok) return auth;

  const parsed = photoUploadRequestSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "That photo could not be added.",
    };
  }

  const { userId, businessId } = auth.session;
  const { orderId, lineId, mimeType } = parsed.data;

  if (!(await orderAcceptsPhotos(userId, businessId, orderId))) {
    return { ok: false, error: "That order is not in this business." };
  }
  if (
    lineId &&
    !(await orderLineAcceptsPhotos(userId, businessId, orderId, lineId))
  ) {
    return { ok: false, error: "That line is not on this order." };
  }

  const count = await countPendingPhotos(
    userId,
    businessId,
    orderId,
    lineId ?? null,
  );
  const cap = lineId ? MAX_LINE_PHOTOS : MAX_DELIVERY_PHOTOS;
  if (count >= cap) return { ok: false, error: fullScopeError(lineId) };

  const storagePath = photoStoragePath(
    businessId,
    orderId,
    randomUUID(),
    mimeType,
  );

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.storage
      .from(ORDER_PHOTO_BUCKET)
      .createSignedUploadUrl(storagePath);

    if (error || !data?.token) {
      return {
        ok: false,
        error: "The photo could not be prepared for upload. Try again.",
      };
    }

    return {
      ok: true,
      storagePath,
      uploadUrl: signedUploadUrl(storagePath, data.token),
    };
  } catch {
    return {
      ok: false,
      error: "The photo could not be prepared for upload. Try again.",
    };
  }
}

export async function confirmPhotoUpload(
  input: unknown,
): Promise<PhotoActionResult> {
  const auth = await readSession();
  if (!auth.ok) return auth;

  const parsed = photoRecordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "That photo could not be saved.",
    };
  }

  const { userId, businessId } = auth.session;
  const { orderId, lineId, storagePath, mimeType, sizeBytes, width, height } =
    parsed.data;

  // The path is the upload's own name. A path built for another business or order
  // is refused before its row could even be attempted.
  if (
    !isOrderPhotoPath(storagePath, businessId, orderId) ||
    !photoPathMatchesMime(storagePath, mimeType)
  ) {
    return { ok: false, error: "That photo does not belong to this order." };
  }

  if (!(await orderAcceptsPhotos(userId, businessId, orderId))) {
    await removeUploadedPhoto(storagePath);
    return { ok: false, error: "That order is not in this business." };
  }
  if (
    lineId &&
    !(await orderLineAcceptsPhotos(userId, businessId, orderId, lineId))
  ) {
    await removeUploadedPhoto(storagePath);
    return { ok: false, error: "That line is not on this order." };
  }

  const count = await countPendingPhotos(
    userId,
    businessId,
    orderId,
    lineId ?? null,
  );
  const cap = lineId ? MAX_LINE_PHOTOS : MAX_DELIVERY_PHOTOS;
  if (count >= cap) {
    await removeUploadedPhoto(storagePath);
    return { ok: false, error: fullScopeError(lineId) };
  }

  const problem = await verifyUploadedPhoto(storagePath, sizeBytes);
  if (problem) return { ok: false, error: problem };

  const saved = await addOrderPhoto(userId, businessId, orderId, {
    orderId,
    lineId,
    storagePath,
    mimeType,
    sizeBytes,
    width,
    height,
    createdBy: userId,
  });

  if (!saved.ok) {
    // No row, so the object would never be shown: remove it rather than keep an
    // orphan no screen can reach.
    await removeUploadedPhoto(storagePath);
    return { ok: false, error: saved.error };
  }

  revalidatePath("/purchase-orders");
  const [photo] = await signOrderPhotoUrls([saved.photo]);
  return { ok: true, photo };
}

export async function removePhoto(
  input: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await readSession();
  if (!auth.ok) return auth;

  const parsed = photoRemoveSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Unknown photo." };
  }

  const { userId, businessId } = auth.session;
  const removed = await removeOrderPhoto(
    userId,
    businessId,
    parsed.data.orderId,
    parsed.data.photoId,
  );
  if (!removed.ok) return removed;

  await removeUploadedPhoto(removed.storagePath);
  revalidatePath("/purchase-orders");
  return { ok: true };
}
