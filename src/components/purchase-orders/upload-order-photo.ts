"use client";

import {
  confirmPhotoUpload,
  requestPhotoUpload,
} from "@/app/(app)/purchase-orders/photo-actions";
import type { OrderPhoto } from "@/lib/order-photos";
import { downscalePhoto } from "@/lib/photo-downscale";

/**
 * One photo, from the picker to a row on the order (R11).
 *
 * The picker says whose photo it is: an order line's, or the delivery's. Both go
 * downscale in the browser, PUT to a short-lived signed upload URL, then confirm so
 * the row exists only for an object that does. The returned photo carries its scope
 * back, so the strip that added it can show it without re-reading the order.
 */
export async function uploadOrderPhoto(
  orderId: string,
  file: File,
  /** The line this photo was taken for; absent means the delivery as a whole. */
  lineId?: string,
): Promise<{ ok: true; photo: OrderPhoto } | { ok: false; error: string }> {
  try {
    const prepared = await downscalePhoto(file);

    const target = await requestPhotoUpload({
      orderId,
      lineId,
      mimeType: "image/jpeg",
      sizeBytes: prepared.blob.size,
      width: prepared.width,
      height: prepared.height,
    });
    if (!target.ok) return target;

    const response = await fetch(target.uploadUrl, {
      method: "PUT",
      headers: { "content-type": "image/jpeg" },
      body: prepared.blob,
    });
    if (!response.ok) {
      return {
        ok: false,
        error: "The upload did not finish. Check the connection and try again.",
      };
    }

    const saved = await confirmPhotoUpload({
      orderId,
      lineId,
      storagePath: target.storagePath,
      mimeType: "image/jpeg",
      sizeBytes: prepared.blob.size,
      width: prepared.width,
      height: prepared.height,
    });
    if (!saved.ok) return saved;
    if (!saved.photo) {
      return { ok: false, error: "That photo could not be saved. Try again." };
    }
    return { ok: true, photo: saved.photo };
  } catch (failure) {
    return {
      ok: false,
      error:
        failure instanceof Error
          ? failure.message
          : "That photo could not be added.",
    };
  }
}
