"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  confirmPhotoUpload,
  removePhoto,
  requestPhotoUpload,
} from "@/app/(app)/purchase-orders/photo-actions";
import type { OrderPhoto } from "@/lib/order-photos";
import { downscalePhoto } from "@/lib/photo-downscale";
import { MAX_ORDER_PHOTOS } from "@/lib/photo-limits";

/**
 * The photos of what arrived (R4, R10, R11).
 *
 * A picked file is downscaled before it leaves the device, PUT to a short-lived
 * signed upload URL, then confirmed so a row exists only for an object that does.
 * A cited photo says which receipt uses it and offers no remove control; the
 * server refuses the same removal, so the message is the same either way.
 */
export function OrderPhotoGallery({
  orderId,
  photos: initialPhotos,
  canEdit,
}: {
  orderId: string;
  photos: OrderPhoto[];
  /** Owners and staff add and remove; a viewer reads the gallery. */
  canEdit: boolean;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<OrderPhoto[]>(initialPhotos);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState("");

  async function uploadOne(
    file: File,
  ): Promise<{ ok: true; photo: OrderPhoto } | { ok: false; error: string }> {
    try {
      const prepared = await downscalePhoto(file);

      const target = await requestPhotoUpload({
        orderId,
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
          error:
            "The upload did not finish. Check the connection and try again.",
        };
      }

      const saved = await confirmPhotoUpload({
        orderId,
        storagePath: target.storagePath,
        mimeType: "image/jpeg",
        sizeBytes: prepared.blob.size,
        width: prepared.width,
        height: prepared.height,
      });
      if (!saved.ok) return saved;
      if (!saved.photo) {
        return {
          ok: false,
          error: "That photo could not be saved. Try again.",
        };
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

  async function addFiles(files: FileList | null) {
    const chosen = Array.from(files ?? []);
    if (chosen.length === 0) return;

    setBusy(true);
    setError("");

    let list = photos;
    for (const file of chosen) {
      if (list.length >= MAX_ORDER_PHOTOS) {
        setError(
          `An order carries ${MAX_ORDER_PHOTOS} photos. Remove one before adding another.`,
        );
        break;
      }
      const saved = await uploadOne(file);
      if (!saved.ok) {
        setError(saved.error);
        break;
      }
      list = [...list, saved.photo];
      setPhotos(list);
    }

    setBusy(false);
    if (inputRef.current) inputRef.current.value = "";
    router.refresh();
  }

  async function handleRemove(photo: OrderPhoto) {
    if (confirming !== photo.id) {
      setConfirming(photo.id);
      return;
    }

    setBusy(true);
    setError("");

    const result = await removePhoto({ orderId, photoId: photo.id });

    setBusy(false);
    setConfirming("");

    if (!result.ok) {
      setError(result.error);
      return;
    }

    setPhotos((list) => list.filter((item) => item.id !== photo.id));
    router.refresh();
  }

  return (
    <div className="border-t border-line px-3 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-section uppercase tracking-[0.07em] text-ink-muted">
          Photos
        </h3>
        <span className="text-[10.5px] text-ink-faint">
          {photos.length} of {MAX_ORDER_PHOTOS}
        </span>
      </div>

      {photos.length === 0 ? (
        <p className="mt-1 text-[12px] text-ink-muted">
          {canEdit
            ? "No photos yet. Add what arrived, up to six."
            : "No photos on this order."}
        </p>
      ) : (
        <ul className="mt-1.5 grid grid-cols-3 gap-2">
          {photos.map((photo) => {
            const cited = photo.citedBy.length > 0;
            return (
              <li key={photo.id} className="min-w-0">
                {photo.url ? (
                  <a
                    href={photo.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block overflow-hidden rounded border border-line"
                  >
                    {/* The private bucket's signed URL, rendered plainly: these
                        photos never go through an image optimiser (R4), so the
                        Next image component is deliberately not used here. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photo.url}
                      width={photo.width}
                      height={photo.height}
                      alt={photo.caption ?? "Photo of what arrived"}
                      loading="lazy"
                      decoding="async"
                      className="h-16 w-full object-cover"
                    />
                  </a>
                ) : (
                  <div className="flex h-16 items-center justify-center rounded border border-line px-1 text-center text-[10px] text-ink-faint">
                    Preview unavailable
                  </div>
                )}
                <p className="mt-0.5 text-[10px] leading-snug text-ink-faint">
                  {cited
                    ? `Used by ${photo.citedBy.join(", ")}`
                    : "Not used on a receipt"}
                </p>
                {canEdit && !cited ? (
                  <button
                    type="button"
                    onClick={() => void handleRemove(photo)}
                    disabled={busy}
                    className="mt-0.5 text-[10.5px] text-ink-muted underline-offset-2 hover:text-danger hover:underline disabled:opacity-50"
                  >
                    {confirming === photo.id ? "Remove photo?" : "Remove"}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {canEdit && photos.length < MAX_ORDER_PHOTOS ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label
            className={`inline-flex cursor-pointer items-center rounded border border-line px-2 py-1 text-[11.5px] hover:border-accent hover:text-accent ${
              busy ? "pointer-events-none opacity-50" : ""
            }`}
          >
            {busy ? "Adding…" : "Add photo"}
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
              multiple
              disabled={busy}
              className="sr-only"
              onChange={(event) => void addFiles(event.target.files)}
            />
          </label>
          <span className="text-[10.5px] text-ink-faint">
            Reduced to 1600 px and 300 KB before upload.
          </span>
        </div>
      ) : null}

      {error !== "" ? (
        <p role="alert" className="mt-1.5 text-[11px] text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
